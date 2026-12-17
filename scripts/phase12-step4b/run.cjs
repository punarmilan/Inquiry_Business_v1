const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawn,execFile}=require('node:child_process');
const {promisify}=require('node:util');
const {localUrl,step4Uri}=require('../phase12-step4/guards.cjs');
const exec=promisify(execFile);
const root=path.resolve(__dirname,'../..');
async function main(){
 const [scenario='smoke',label='smoke',vus='5',duration='30s',ips='127.0.2.2-127.0.2.11']=process.argv.slice(2);
 if(!/^(smoke|normal|stress|spike|soak|heavy|authentication|mixed|arrival|mutations)$/.test(scenario)||!/^[a-zA-Z0-9_-]+$/.test(label))throw Error('Invalid scenario');
 if(!/^[0-9]+[smh]$/.test(duration)||Number(vus)<1||Number(vus)>1000||!/^127\.\d+\.\d+\.\d+(-127\.\d+\.\d+\.\d+)?$/.test(ips))throw Error('Unsafe load configuration');
 const targetVus=scenario==='arrival'?Number(process.env.MAX_VUS||50):['spike','stress'].includes(scenario)?Number(process.env.PEAK_VUS||(scenario==='spike'?25:50)):Number(vus);
 if(!Number.isInteger(targetVus)||targetVus<Number(vus)||targetVus>1000)throw Error('Unsafe peak VU limit');
 if(targetVus>25||scenario==='stress'){
  const prior=process.env.PRIOR_PASS_SUMMARY;
  if(!prior||!path.resolve(prior).startsWith(path.join(root,'tmp/phase12-step4b')+path.sep))throw Error('Escalation requires a prior local passing summary');
  const priorSummary=JSON.parse(fs.readFileSync(prior));
  if(Object.values(priorSummary.metrics).some(metric=>Object.values(metric.thresholds||{}).some(t=>!t.ok)))throw Error('Prior thresholds failed; escalation refused');
 }
 const f=JSON.parse(fs.readFileSync('tmp/phase12-step4/private/load.json'));step4Uri(f.uri);
 const executable=fs.readdirSync('tmp/phase12-step4/tools',{withFileTypes:true}).filter(d=>d.isDirectory()).map(d=>path.join(root,'tmp/phase12-step4/tools',d.name,'k6.exe')).find(p=>fs.existsSync(p));
 if(!executable)throw Error('Official k6 binary missing');
 const out='tmp/phase12-step4b/'+label;
 const log=fs.openSync(out+'.log','w');
 const sampleFile=fs.createWriteStream(out+'-monitor.ndjson');
 const m=require('../../mobile/backend/node_modules/mongoose');
 await m.connect(step4Uri(f.uri),{autoIndex:false,maxPoolSize:2,minPoolSize:0,serverSelectionTimeoutMS:3000});
 const mdb=m.connection.db;
 const cpu=()=>os.cpus().reduce((a,c)=>{a.idle+=c.times.idle;a.total+=Object.values(c.times).reduce((x,y)=>x+y,0);return a;},{idle:0,total:0});
 let prior=cpu(),child,stopped=false,maxRss=0,exitCode;
 async function sample(){
  const now=cpu(),hostCpuPercent=(1-(now.idle-prior.idle)/(now.total-prior.total))*100;prior=now;
  const backends={};for(const [name,port]of [['mobile',5140],['website',5141]]){
   try{const r=await fetch(localUrl('http://127.0.0.1:'+port)+'/__internal/metrics',{headers:{authorization:'Bearer '+f.metricsKey},signal:AbortSignal.timeout(5000)});if(!r.ok)throw Error();backends[name]=await r.json();}catch{backends[name]={unavailable:true};}
  }
  let mongo={};try{const s=await mdb.admin().serverStatus();mongo={connections:s.connections,mem:s.mem,opcounters:s.opcounters,wtCacheBytes:s.wiredTiger?.cache?.['bytes currently in the cache']};}catch{mongo={unavailable:true};}
  let generator={};if(child?.pid){try{const {stdout}=await exec('powershell',['-NoProfile','-Command',`Get-Process -Id ${child.pid} | Select-Object CPU,WorkingSet64,PrivateMemorySize64,Threads | ConvertTo-Json -Depth 1`],{windowsHide:true,maxBuffer:32768});const p=JSON.parse(stdout);generator={cpuSeconds:p.CPU,rssBytes:p.WorkingSet64,privateBytes:p.PrivateMemorySize64};maxRss=Math.max(maxRss,p.WorkingSet64||0);}catch{}}
  const value={at:new Date().toISOString(),host:{cpuPercent:hostCpuPercent,freeBytes:os.freemem(),totalBytes:os.totalmem()},backends,mongo,generator};sampleFile.write(JSON.stringify(value)+'\n');
  if(os.freemem()<512*1024**2){stopped=true;child?.kill('SIGTERM');console.error('Safety stop: less than 512 MiB free host RAM');}
  return value;
 }
 const initial=await sample();
 if(stopped||Object.entries(initial.backends).some(([name,b])=>b.unavailable||!b.db?.available||b.db.service!==(name==='mobile'?'mobile-backend':'website-backend')||b.db.pool.maxPoolSize!==(name==='mobile'?30:20))){
  sampleFile.end();fs.closeSync(log);await m.disconnect();throw Error('Protected Step4 backend/fixture readiness not verified; no load started');
 }
 const start=new Date();
 child=spawn(executable,['run','--address','127.0.0.1:6565','--local-ips',ips,'--no-color','--out','json='+out+'-samples.ndjson',path.join('scripts/phase12-step4',scenario+'.js')],{cwd:root,windowsHide:true,env:{...process.env,K6_NO_USAGE_REPORT:'true',TEST_KIND:scenario,VUS:vus,DURATION:duration,SUMMARY:out+'-summary.json'},stdio:['ignore',log,log]});
 let sampling=false;const timer=setInterval(async()=>{if(sampling)return;sampling=true;try{await sample();}finally{sampling=false;}},5000);
 exitCode=await new Promise((resolve,reject)=>{child.once('exit',resolve);child.once('error',reject);});clearInterval(timer);
 while(sampling)await new Promise(r=>setTimeout(r,50));await sample();sampleFile.end();fs.closeSync(log);
 await m.disconnect();
 const fixedPause=['authentication','mutations'].includes(scenario);
 const result={scenario,label,vus:Number(vus),duration,sourceIPs:ips,configuration:{targetVus,requestedArrivalRate:scenario==='arrival'?Number(process.env.RATE||5):null,thinkMinSeconds:fixedPause?5:Number(process.env.THINK_MIN??(scenario==='heavy'?1:3)),thinkSpreadSeconds:fixedPause||scenario==='heavy'?0:Number(process.env.THINK_SPREAD??4),heavyEndpoint:process.env.ENDPOINT||null},start:start.toISOString(),end:new Date().toISOString(),exitCode,safetyStopped:stopped,generatorPeakRssBytes:maxRss};
 fs.writeFileSync(out+'-execution.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
 if(exitCode)process.exitCode=exitCode;
}
main().catch(e=>{console.error(e.name+': local load runner failed');process.exitCode=1;});
