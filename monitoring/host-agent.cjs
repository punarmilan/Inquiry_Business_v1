// Windows host telemetry and Docker file-SD. Only read-only Docker commands are used.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),http=require('node:http');
const root=path.resolve(__dirname,'..'),out=path.join(root,'tmp/phase12-step10/runtime');
const configuration=JSON.parse(fs.readFileSync(path.join(root,'tmp/phase12-step10/private/host-agent.json')));
if(!/^inquiryexperts[-a-z0-9]{0,48}$/.test(configuration.project))throw Error('Invalid local Compose project');
const {validateUri}=require('../scripts/phase12/migrate-indexes.cjs');validateUri(configuration.mongoUri);
const mongo=require('../mobile/backend/node_modules/mongoose');
const {discoverBackends,mergeLocalDevBackends}=require('./discovery.cjs');
const metricsTokenFile=path.join(root,'tmp/phase12-step10/private/metrics-token');
const readMetricsToken=()=>{try{const v=fs.readFileSync(metricsTokenFile,'utf8').trim();return v.length>=32?v:null;}catch{return null;}};
async function probeLocalDevServices(dockerTargets){
 const token=readMetricsToken();if(!token)return [];
 const dockerServices=new Set(dockerTargets.map(t=>t?.labels?.service).filter(Boolean));
 const checks=[{service:'mobile-backend',port:5000},{service:'website-backend',port:5001}].filter(s=>!dockerServices.has(s.service));
 const active=[];
 await Promise.all(checks.map(async({service,port})=>{
  try{
   const r=await fetch(`http://127.0.0.1:${port}/internal/metrics`,{method:'GET',headers:{authorization:'Bearer '+token},signal:AbortSignal.timeout(800)});
   if(r.ok)active.push({service,port});
  }catch{}
 }));
 return active;
}
let connection,stopping=false,prior=cpu(),cpuSampleAt=Date.now(),seen=new Set(),logCounters=new Map(),known=new Map(),previousStats=new Map();
function cpu(){return os.cpus().reduce((a,c)=>{a.idle+=c.times.idle;a.total+=Object.values(c.times).reduce((x,y)=>x+y,0);return a;},{idle:0,total:0});}
function atomic(relative,text){const p=path.join(out,relative),tmp=p+'.tmp';fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(tmp,text);fs.renameSync(tmp,p);}
const unit=raw=>{const match=String(raw).trim().match(/^([0-9.]+)\s*([A-Za-z]*)/);if(!match)return 0;return +match[1]*({B:1,kB:1000,KB:1000,KiB:1024,MB:1e6,MiB:1048576,GB:1e9,GiB:1073741824}[match[2]]||1);};
// Windows named-pipe access stays on the host. Only fixed read-only Engine API paths are allowed.
function engine(api){
 if(!/^\/containers\/(?:json\?|[a-f0-9]{12,64}\/(?:json|stats\?|logs\?))/.test(api))throw Error('Unsupported read-only Docker API');
 return new Promise((resolve,reject)=>{
  const request=http.get({socketPath:'//./pipe/dockerDesktopLinuxEngine',path:api,timeout:4000},response=>{
   const parts=[];let size=0;response.on('data',part=>{size+=part.length;if(size>4194304)request.destroy(Error('Docker telemetry response too large'));else parts.push(part);});
   response.on('error',reject);response.on('end',()=>response.statusCode===200?resolve(Buffer.concat(parts)):reject(Error('Docker telemetry unavailable')));
  });request.on('timeout',()=>request.destroy(Object.assign(Error('Docker telemetry timeout'),{code:'TIMEOUT'})));request.on('error',reject);
 });
}
async function command(args){
 if(args[0]==='ps')return JSON.parse(await engine('/containers/json?all=1&filters='+encodeURIComponent(JSON.stringify({label:['com.docker.compose.project='+configuration.project]})))).slice(0,32).map(r=>r.Id).join('\n');
 if(args[0]==='inspect'){
  const rows=[];for(const id of args.slice(1)){const r=JSON.parse(await engine('/containers/'+id+'/json'));rows.push({Id:r.Id,Config:{Labels:r.Config.Labels},MemoryLimitBytes:r.HostConfig.Memory,RestartCount:r.RestartCount,State:{Running:r.State.Running,Health:r.State.Health?{Status:r.State.Health.Status}:null},NetworkSettings:{Networks:r.NetworkSettings.Networks}});}return rows.map(r=>JSON.stringify(r)).join('\n');
 }
 if(args[0]==='stats'){
  const rows=[];for(const id of args.slice(1)){const r=JSON.parse(await engine('/containers/'+id+'/stats?stream=false&one-shot=true'));
   const c=r.cpu_stats||{},p=previousStats.get(id)||r.precpu_stats||{},delta=(c.cpu_usage?.total_usage||0)-(p.cpu_usage?.total_usage||0),system=(c.system_cpu_usage||0)-(p.system_cpu_usage||0),memory=r.memory_stats||{};
   previousStats.set(id,c);while(previousStats.size>32)previousStats.delete(previousStats.keys().next().value);
   rows.push({ID:id.slice(0,12),CPUPerc:system>0?Math.max(0,delta/system*(c.online_cpus||1)*100):0,MemUsage:Math.max(0,(memory.usage||0)-(memory.stats?.inactive_file||0))+'B'});
  }return rows.map(r=>JSON.stringify(r)).join('\n');
 }
 if(args[0]==='logs'){
  const body=await engine('/containers/'+args.at(-1)+'/logs?stdout=1&stderr=0&timestamps=1&tail=2000&since='+Math.floor(Date.now()/1000-10));
  let offset=0,text='';while(offset+8<=body.length){const size=body.readUInt32BE(offset+4);if(size>body.length-offset-8)break;text+=body.subarray(offset+8,offset+8+size).toString('utf8');offset+=8+size;}return text;
 }
 throw Error('Unsupported Docker telemetry operation');
}
async function collectDocker(){
 const ids=(await command(['ps','-a','--filter','label=com.docker.compose.project='+configuration.project,'--format','{{.ID}}'])).trim().split(/\r?\n/).filter(Boolean).slice(0,32);
 if(!ids.length){
  const localActive=await probeLocalDevServices([]);
  const targets=mergeLocalDevBackends([],localActive);
  const expected=Object.entries(configuration.expected||{}).filter(([service])=>['mobile-backend','website-backend'].includes(service)).map(([service,count])=>`inquiry_expected_replicas{service="${service}"} ${Math.min(32,Math.max(0,Number(count)||0))}`);
  atomic('targets/backends.json',JSON.stringify(targets));atomic('textfile/containers.prom',[...expected,'inquiry_discovery_targets '+targets.length,'inquiry_discovery_last_success_unixtime '+Date.now()/1000].join('\n')+'\n');return;
 }
 // Store only telemetry fields. Never persist or emit Docker environment values.
 const rows=(await command(['inspect',...ids])).trim().split(/\r?\n/).filter(Boolean).map(JSON.parse);
 const stats=(await command(['stats',...ids])).split(/\r?\n/).filter(Boolean).map(JSON.parse);
 const statMap=new Map(stats.map(s=>[s.ID,s])),dockerTargets=discoverBackends(rows,configuration.network,known),targets=mergeLocalDevBackends(dockerTargets,await probeLocalDevServices(dockerTargets)),metrics=[],upstreams=new Map();
 for(const row of rows){const service=row.Config?.Labels?.['com.docker.compose.service'],number=row.Config?.Labels?.['com.docker.compose.container-number'];if(!['mobile-backend','website-backend'].includes(service)||!/^\d{1,2}$/.test(number||'')||Number(number)>32)continue;for(const network of Object.values(row.NetworkSettings?.Networks||{}))if(network.IPAddress)upstreams.set(network.IPAddress,service+'-'+number);}
 for(const row of rows){
  const service=row.Config?.Labels?.['com.docker.compose.service'];if(!['mobile-backend','website-backend','gateway','mongo','redis','redis-ratelimit','prometheus','grafana','alertmanager','metrics-collector'].includes(service))continue;
  const number=row.Config.Labels['com.docker.compose.container-number']||'1';if(!/^\d{1,2}$/.test(number)||Number(number)>32)continue;
  const replica=service+'-'+number,label=`{service="${service}",replica="${replica}"}`;
  const stat=statMap.get(row.Id.slice(0,12))||{};
  metrics.push(`inquiry_container_running${label} ${row.State.Running?1:0}`,`inquiry_container_healthy${label} ${row.State.Health?Number(row.State.Health.Status==='healthy'):Number(row.State.Running)}`,`inquiry_container_cpu_percent${label} ${parseFloat(stat.CPUPerc)||0}`,`inquiry_container_memory_bytes${label} ${unit(stat.MemUsage)}`,`inquiry_container_restarts_total${label} ${row.RestartCount||0}`);
  metrics.push(`inquiry_container_memory_limit_bytes${label} ${Number(row.MemoryLimitBytes)||0}`);
  if(service==='gateway'){
   const logs=await command(['logs','--since','10s','--tail','2000','--timestamps',row.Id]);
   for(const line of logs.split(/\r?\n/)){
    const i=line.indexOf('{');if(i<0)continue;const hash=crypto.createHash('sha256').update(line).digest('hex');if(seen.has(hash))continue;
    try{const parsed=JSON.parse(line.slice(i));if(!Number.isInteger(parsed.status))continue;seen.add(hash);
     const addresses=String(parsed.upstream||'').split(',').map(s=>s.trim().split(':')[0]),statuses=String(parsed.upstream_status||'').split(',').map(s=>s.trim());
     addresses.forEach((address,index)=>{const status=/^[1-5]\d{2}$/.test(statuses[index])?statuses[index]:'unknown';let key=(upstreams.get(address)||'unknown')+'|'+status;if(!logCounters.has(key)&&logCounters.size>=2048)key='other|unknown';logCounters.set(key,(logCounters.get(key)||0)+1);});
    }catch{}
   }
  }
 }
 while(seen.size>8192)seen.delete(seen.values().next().value);
 for(const [key,count]of logCounters){const [replica,status]=key.split('|');metrics.push(`inquiry_nginx_upstream_responses_total{replica="${replica}",status="${status}"} ${count}`);}
 for(const [service,count]of Object.entries(configuration.expected||{}))if(['mobile-backend','website-backend'].includes(service))metrics.push(`inquiry_expected_replicas{service="${service}"} ${Math.min(32,Math.max(0,Number(count)||0))}`);
 metrics.push('inquiry_discovery_targets '+targets.length,'inquiry_discovery_last_success_unixtime '+Date.now()/1000);
 atomic('targets/backends.json',JSON.stringify(targets));atomic('textfile/containers.prom',metrics.join('\n')+'\n');
}
async function collectMongo(){
 try{
  if(!connection){connection=mongo.createConnection(configuration.mongoUri,{autoIndex:false,maxPoolSize:1,minPoolSize:0,serverSelectionTimeoutMS:1000,connectTimeoutMS:1000,socketTimeoutMS:2000});await connection.asPromise();}
  const [server,stats]=await Promise.all([connection.db.admin().command({serverStatus:1,maxTimeMS:1000}),connection.db.command({dbStats:1,scale:1,maxTimeMS:1000})]);
  atomic('textfile/database.prom',`inquiry_mongodb_available 1\ninquiry_mongodb_connections_current ${server.connections.current}\ninquiry_mongodb_resident_memory_bytes ${server.mem.resident*1048576}\n`+[['data',stats.dataSize],['storage',stats.storageSize],['indexes',stats.indexSize]].map(([kind,value])=>`inquiry_mongodb_storage_bytes{kind="${kind}"} ${Number(value)||0}`).join('\n')+'\n');
 }catch{atomic('textfile/database.prom','inquiry_mongodb_available 0\n');if(connection){await connection.close().catch(()=>{});connection=null;}}
}
async function poll(){
 const current=cpu(),elapsed=current.total-prior.total,window=Date.now()-cpuSampleAt;const ratio=elapsed?1-(current.idle-prior.idle)/elapsed:0;prior=current;cpuSampleAt=Date.now();
 const disk=fs.statfsSync(root);
 atomic('textfile/windows.prom',(window>=250&&elapsed>0?`inquiry_windows_host_cpu_ratio ${ratio}\n`:'')+`inquiry_windows_host_memory_total_bytes ${os.totalmem()}\ninquiry_windows_host_memory_used_bytes ${os.totalmem()-os.freemem()}\ninquiry_windows_filesystem_size_bytes ${disk.blocks*disk.bsize}\ninquiry_windows_filesystem_available_bytes ${disk.bavail*disk.bsize}\ninquiry_windows_collector_last_success_unixtime ${Date.now()/1000}\n`);
 const results=await Promise.allSettled([collectDocker(),collectMongo()]);
 results.forEach((r,i)=>{if(r.status==='rejected')console.error((i?'Mongo':'Docker')+' telemetry collection failed ('+(r.reason?.code||'unknown')+'); previous snapshot retained');});
 return results.map(r=>r.status);
}
async function main(){const seconds=Number(process.argv.find(a=>a.startsWith('--duration='))?.slice(11)||0);if(!Number.isFinite(seconds)||seconds<0||seconds>3600)throw Error('Invalid collection duration');const until=seconds?Date.now()+seconds*1000:Infinity;while(!stopping&&Date.now()<until){await poll();if(process.argv.includes('--once'))break;await new Promise(r=>setTimeout(r,configuration.pollMs||5000));}if(connection)await connection.close();}
process.on('SIGINT',()=>{stopping=true;});process.on('SIGTERM',()=>{stopping=true;});
if(require.main===module)main().catch(()=>{console.error('Host collector failed without exposing connection details');process.exitCode=1;});
module.exports={unit,collectDocker};
