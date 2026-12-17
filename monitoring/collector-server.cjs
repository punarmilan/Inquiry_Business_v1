// Private exporter. No Docker socket, privileged mode, customer records or request data.
const fs=require('node:fs'),os=require('node:os'),http=require('node:http'),crypto=require('node:crypto');
const {createClient}=require('/app/node_modules/redis');
const token=fs.readFileSync(process.env.METRICS_TOKEN_FILE||'/run/secrets/metrics-token','utf8').trim();
if(token.length<32)throw Error('Collector monitoring token missing');
const expected=crypto.createHash('sha256').update('Bearer '+token).digest();
let vmPrior=cpu(),vmCpu=0,redisText='',nginxText='inquiry_nginx_available 0\n',stopping=false;
function cpu(){return os.cpus().reduce((a,c)=>{a.idle+=c.times.idle;a.total+=Object.values(c.times).reduce((x,y)=>x+y,0);return a;},{idle:0,total:0});}
const labels=role=>`{role="${role}"}`;
const clients=new Map();
async function pollRedis(role,host,port){
 let client=clients.get(role);const secretFile='/run/secrets/redis-password';
 if(!fs.existsSync(secretFile))return `inquiry_redis_instance_available${labels(role)} 0\n`;
 try{
  if(!client){client=createClient({socket:{host,port,connectTimeout:500,reconnectStrategy:false},password:fs.readFileSync(secretFile,'utf8').trim(),disableOfflineQueue:true,commandsQueueMaxLength:4,commandOptions:{timeout:500,rejectInFlight:true}});client.on('error',()=>{});clients.set(role,client);await client.connect();}
  const start=performance.now(),text=await client.info(),latency=(performance.now()-start)/1000;
  const values=Object.fromEntries(text.split('\r\n').filter(l=>/^[a-z_]+:\d+$/.test(l)).map(l=>l.split(':')));
  return `inquiry_redis_instance_available${labels(role)} 1\ninquiry_redis_probe_duration_seconds${labels(role)} ${latency}\n`+Object.entries({memory_used_bytes:values.used_memory,memory_limit_bytes:values.maxmemory,evicted_keys_total:values.evicted_keys,expired_keys_total:values.expired_keys,connections:values.connected_clients,rejected_connections_total:values.rejected_connections}).map(([k,v])=>`inquiry_redis_instance_${k}${labels(role)} ${Number(v)||0}\n`).join('');
 }catch{try{client?.destroy();}catch{}clients.delete(role);return `inquiry_redis_instance_available${labels(role)} 0\n`;}
}
async function poll(){
 const current=cpu(),total=current.total-vmPrior.total;vmCpu=total?1-(current.idle-vmPrior.idle)/total:0;vmPrior=current;
 redisText=(await Promise.all([pollRedis('cache',process.env.REDIS_HOST||'redis',Number(process.env.REDIS_PORT||6379)),pollRedis('ratelimit',process.env.RATE_LIMIT_REDIS_HOST||'redis-ratelimit',Number(process.env.RATE_LIMIT_REDIS_PORT||6379))])).join('');
 try{
  const r=await fetch('http://gateway:8082/nginx_status',{signal:AbortSignal.timeout(1500)}),body=await r.text();
  if(!r.ok)throw Error();const active=Number(body.match(/Active connections:\s*(\d+)/)?.[1]||0),counts=body.match(/\n\s*(\d+)\s+(\d+)\s+(\d+)\s*\n/);
  nginxText=`inquiry_nginx_available 1\ninquiry_nginx_active_connections ${active}\ninquiry_nginx_requests_total ${Number(counts?.[3]||0)}\n`;
 }catch{nginxText='inquiry_nginx_available 0\n';}
}
let polling=false;async function tick(){if(polling||stopping)return;polling=true;try{await poll();}finally{polling=false;}}
const timer=setInterval(()=>void tick(),10000);timer.unref();void tick();
const server=http.createServer((req,res)=>{
 if(req.url==='/health'){res.writeHead(200);res.end('ok');return;}
 const supplied=crypto.createHash('sha256').update(typeof req.headers.authorization==='string'?req.headers.authorization:'').digest();
 res.setHeader('Cache-Control','no-store');if(req.url!=='/metrics'||!crypto.timingSafeEqual(expected,supplied)){res.writeHead(404);res.end();return;}
 let files='';for(const name of ['windows.prom','containers.prom','database.prom','historical.prom','load.prom']){try{const body=fs.readFileSync('/textfile/'+name,'utf8');if(Buffer.byteLength(body)<1048576)files+=body+'\n';}catch{}}
 let disk='';try{const s=fs.statfsSync('/');disk=`inquiry_docker_vm_filesystem_size_bytes ${s.blocks*s.bsize}\ninquiry_docker_vm_filesystem_available_bytes ${s.bavail*s.bsize}\n`;}catch{}
 res.setHeader('Content-Type','text/plain; version=0.0.4; charset=utf-8');res.end(`inquiry_docker_vm_cpu_ratio ${vmCpu}\ninquiry_docker_vm_memory_total_bytes ${os.totalmem()}\ninquiry_docker_vm_memory_free_bytes ${os.freemem()}\n${disk}${redisText}${nginxText}${files}`);
});server.requestTimeout=5000;server.headersTimeout=5000;server.listen(9400,'0.0.0.0');
async function close(){if(stopping)return;stopping=true;clearInterval(timer);for(const c of clients.values())try{c.destroy();}catch{}server.close();server.closeAllConnections();}
process.once('SIGTERM',close);process.once('SIGINT',close);
