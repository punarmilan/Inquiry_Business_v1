// Private exporter. No Docker socket, privileged mode, customer records or request data.
const fs=require('node:fs'),os=require('node:os'),http=require('node:http'),crypto=require('node:crypto');
const {createClient}=require('/app/node_modules/redis');
const token=fs.readFileSync(process.env.METRICS_TOKEN_FILE||'/run/secrets/metrics-token','utf8').trim();
if(token.length<32)throw Error('Collector monitoring token missing');
const expected=crypto.createHash('sha256').update('Bearer '+token).digest();
const pollMs=Math.min(120000,Math.max(5000,Number(process.env.COLLECTOR_POLL_MS||10000)||10000));
const healthTargets=(()=>{try{const raw=process.env.HEALTH_TARGETS_JSON;if(!raw)return [];const parsed=JSON.parse(raw);return Array.isArray(parsed)?parsed.filter(t=>t&&/^[a-z0-9-]+$/.test(String(t.service||''))&&/^[a-z0-9-]+$/.test(String(t.replica||''))&&/^http:\/\/[a-z0-9.-]+:\d+\/[a-z0-9_/-]*$/.test(String(t.url||''))).slice(0,24):[];}catch{return [];}})();
const expectedReplicas=[['mobile-backend',process.env.EXPECTED_MOBILE_REPLICAS],['website-backend',process.env.EXPECTED_WEB_REPLICAS]].filter(([,v])=>v!==undefined&&/^\d{1,2}$/.test(String(v)));
const hasProcStat=process.platform==='linux'&&fs.existsSync('/proc/stat');
const hasProcMem=process.platform==='linux'&&fs.existsSync('/proc/meminfo');
let vmPrior=readCpu(),vmCpu=0,vmIoWait=0,lastPollOk=0,redisText='',nginxText='inquiry_nginx_available 0\n',healthText='',stopping=false;
function readCpu(){
 if(hasProcStat){
  try{
   const line=fs.readFileSync('/proc/stat','utf8').split('\n')[0]||'';
   const nums=line.trim().split(/\s+/).slice(1).map(Number);
   if(nums.length>=5&&nums.every(Number.isFinite)){
    const idle=nums[3]+nums[4],iowait=nums[4],total=nums.reduce((a,b)=>a+b,0);
    return {idle,iowait,total};
   }
  }catch{}
 }
 return os.cpus().reduce((a,c)=>{a.idle+=c.times.idle;a.total+=Object.values(c.times).reduce((x,y)=>x+y,0);return a;},{idle:0,iowait:0,total:0});
}
function readMem(){
 if(hasProcMem){
  try{
   const txt=fs.readFileSync('/proc/meminfo','utf8');
   const val=key=>{const m=txt.match(new RegExp('^'+key+':\\s+(\\d+)\\s+kB','m'));return m?Number(m[1])*1024:null;};
   const total=val('MemTotal'),avail=val('MemAvailable'),free=val('MemFree');
   if(total&&avail!==null){return {total,free:free??avail,available:avail,used:Math.max(0,total-avail)};}
  }catch{}
 }
 const total=os.totalmem(),free=os.freemem();
 return {total,free,available:free,used:Math.max(0,total-free)};
}
function readLoadAndPressure(){
 let out='';
 if(process.platform==='linux'){
  try{const p=fs.readFileSync('/proc/loadavg','utf8').trim().split(/\s+/);if(p.length>=3&&p.slice(0,3).every(n=>Number.isFinite(Number(n))))out+=`inquiry_docker_vm_load1 ${Number(p[0])}\ninquiry_docker_vm_load5 ${Number(p[1])}\ninquiry_docker_vm_load15 ${Number(p[2])}\n`;}catch{}
  try{const psi=fs.readFileSync('/proc/pressure/memory','utf8');const s=psi.match(/^some\s+avg10=([0-9.]+)/m),f=psi.match(/^full\s+avg10=([0-9.]+)/m);if(s)out+=`inquiry_docker_vm_memory_pressure_some_avg10 ${Number(s[1])}\n`;if(f)out+=`inquiry_docker_vm_memory_pressure_full_avg10 ${Number(f[1])}\n`;}catch{}
 }
 return out;
}
const labels=role=>`{role="${role}"}`;
const clients=new Map();
async function pollRedis(role,host,port){
 let client=clients.get(role);const secretFile=role==='ratelimit'?(process.env.RATE_LIMIT_REDIS_PASSWORD_FILE||'/run/secrets/redis-password'):(process.env.REDIS_PASSWORD_FILE||'/run/secrets/redis-password');
 const svc=role==='ratelimit'?'redis-ratelimit':'redis',rep=svc+'-1';
 const healthLine=ok=>healthTargets.length?`inquiry_container_running{service="${svc}",replica="${rep}"} ${ok}\ninquiry_container_healthy{service="${svc}",replica="${rep}"} ${ok}\n`:'';
 if(!fs.existsSync(secretFile))return `inquiry_redis_instance_available${labels(role)} 0\n`+healthLine(0);
 try{
  if(!client){client=createClient({socket:{host,port,connectTimeout:500,reconnectStrategy:false},password:fs.readFileSync(secretFile,'utf8').trim(),disableOfflineQueue:true,commandsQueueMaxLength:4,commandOptions:{timeout:500,rejectInFlight:true}});client.on('error',()=>{});clients.set(role,client);await client.connect();}
  const start=performance.now(),text=await client.info(),latency=(performance.now()-start)/1000;
  const values=Object.fromEntries(text.split('\r\n').filter(l=>/^[a-z_]+:\d+$/.test(l)).map(l=>l.split(':')));
  return `inquiry_redis_instance_available${labels(role)} 1\ninquiry_redis_probe_duration_seconds${labels(role)} ${latency}\n`+Object.entries({memory_used_bytes:values.used_memory,memory_limit_bytes:values.maxmemory,evicted_keys_total:values.evicted_keys,expired_keys_total:values.expired_keys,connections:values.connected_clients,rejected_connections_total:values.rejected_connections}).map(([k,v])=>`inquiry_redis_instance_${k}${labels(role)} ${Number(v)||0}\n`).join('')+healthLine(1);
 }catch{try{client?.destroy();}catch{}clients.delete(role);return `inquiry_redis_instance_available${labels(role)} 0\n`+healthLine(0);}
}
async function pollHealthTargets(){
 if(!healthTargets.length)return '';
 const lines=await Promise.all(healthTargets.map(async t=>{
  let ok=0;try{const r=await fetch(t.url,{signal:AbortSignal.timeout(1500)});ok=r.ok?1:0;}catch{}
  return `inquiry_container_running{service="${t.service}",replica="${t.replica}"} ${ok}\ninquiry_container_healthy{service="${t.service}",replica="${t.replica}"} ${ok}\n`;
 }));
 return lines.join('');
}
async function poll(){
 const current=readCpu(),total=current.total-vmPrior.total;
 if(total>0){vmCpu=Math.max(0,Math.min(1,1-(current.idle-vmPrior.idle)/total));vmIoWait=Math.max(0,Math.min(1,(current.iowait-vmPrior.iowait)/total));}
 vmPrior=current;
 const [redisOut,targetOut]=await Promise.all([
  Promise.all([pollRedis('cache',process.env.REDIS_HOST||'redis',Number(process.env.REDIS_PORT||6379)),pollRedis('ratelimit',process.env.RATE_LIMIT_REDIS_HOST||'redis-ratelimit',Number(process.env.RATE_LIMIT_REDIS_PORT||6379))]),
  pollHealthTargets(),
 ]);
 redisText=redisOut.join('');healthText=targetOut;
 try{
  const r=await fetch('http://gateway:8082/nginx_status',{signal:AbortSignal.timeout(1500)}),body=await r.text();
  if(!r.ok)throw Error();const active=Number(body.match(/Active connections:\s*(\d+)/)?.[1]||0),counts=body.match(/\n\s*(\d+)\s+(\d+)\s+(\d+)\s*\n/);
  nginxText=`inquiry_nginx_available 1\ninquiry_nginx_active_connections ${active}\ninquiry_nginx_requests_total ${Number(counts?.[3]||0)}\n`;
 }catch{nginxText='inquiry_nginx_available 0\n';}
 lastPollOk=Date.now()/1000;
}
let polling=false;async function tick(){if(polling||stopping)return;polling=true;try{await poll();}finally{polling=false;}}
const timer=setInterval(()=>void tick(),pollMs);timer.unref();void tick();
const server=http.createServer((req,res)=>{
 if(req.url==='/health'){res.writeHead(200);res.end('ok');return;}
 const supplied=crypto.createHash('sha256').update(typeof req.headers.authorization==='string'?req.headers.authorization:'').digest();
 res.setHeader('Cache-Control','no-store');if(req.url!=='/metrics'||!crypto.timingSafeEqual(expected,supplied)){res.writeHead(404);res.end();return;}
 let files='';for(const name of ['windows.prom','containers.prom','database.prom','historical.prom','load.prom']){try{const body=fs.readFileSync('/textfile/'+name,'utf8');if(Buffer.byteLength(body)<1048576)files+=body+'\n';}catch{}}
 const mem=readMem();
 let disk='';try{const s=fs.statfsSync('/');disk=`inquiry_docker_vm_filesystem_size_bytes ${s.blocks*s.bsize}\ninquiry_docker_vm_filesystem_available_bytes ${s.bavail*s.bsize}\n`;}catch{}
 const expectedText=expectedReplicas.map(([svc,n])=>`inquiry_expected_replicas{service="${svc}"} ${Math.min(32,Math.max(0,Number(n)||0))}\n`).join('');
 const ts=lastPollOk?`inquiry_docker_vm_collector_last_success_unixtime ${lastPollOk}\n`:'';
 res.setHeader('Content-Type','text/plain; version=0.0.4; charset=utf-8');
 res.end(`inquiry_docker_vm_cpu_ratio ${vmCpu}\ninquiry_docker_vm_cpu_iowait_ratio ${vmIoWait}\ninquiry_docker_vm_memory_total_bytes ${mem.total}\ninquiry_docker_vm_memory_free_bytes ${mem.free}\ninquiry_docker_vm_memory_available_bytes ${mem.available}\ninquiry_docker_vm_memory_used_bytes ${mem.used}\n${readLoadAndPressure()}${disk}${ts}${expectedText}${redisText}${nginxText}${healthText}${files}`);
});server.requestTimeout=5000;server.headersTimeout=5000;server.listen(9400,'0.0.0.0');
async function close(){if(stopping)return;stopping=true;clearInterval(timer);for(const c of clients.values())try{c.destroy();}catch{}server.close();server.closeAllConnections();}
process.once('SIGTERM',close);process.once('SIGINT',close);
