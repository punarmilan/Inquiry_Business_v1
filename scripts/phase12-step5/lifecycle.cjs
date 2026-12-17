// Retains every result. Uses unchanged Step 4B workloads, limits and latency thresholds.
const fs=require('node:fs'),path=require('node:path'),{spawn,execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'../..'),out=path.join(root,'tmp/phase12-step5');
const prefix=process.env.STEP5_RUN_PREFIX||'';if(!/^[a-z0-9-]{0,32}$/.test(prefix))throw Error('Invalid run prefix');
const modes=(process.env.STEP5_MODES||'disabled,cold,warm,outage').split(',');if(modes.some(m=>!['disabled','cold','warm','outage'].includes(m)))throw Error('Invalid benchmark modes');
const docker='E:/Docker/resources/bin/docker.exe',container='inquiryexperts-phase12-step5-redis-1';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));let children=[];
function redis(action){
 const label=execFileSync(docker,['inspect','--format','{{ index .Config.Labels "inquiryexperts.fixture" }}',container],{encoding:'utf8',windowsHide:true}).trim();
 if(label!=='phase12-step5')throw Error('Owned Redis fixture label mismatch');
 execFileSync(docker,[action,container],{stdio:'ignore',windowsHide:true});
}
async function stop(){for(const c of children)c.kill('SIGTERM');await Promise.all(children.map(c=>new Promise(r=>{if(c.exitCode!==null)return r();c.once('exit',r);setTimeout(()=>{c.kill();r();},12000).unref();})));children=[];}
async function start(mode,label){
 await stop();
 for(const kind of ['mobile','website']){
  const log=fs.openSync(path.join(out,label+'-'+kind+'.log'),'a');
  const c=spawn(process.execPath,['scripts/phase12-step5/server.cjs',kind],{cwd:root,windowsHide:true,env:{...process.env,STEP5_MODE:mode,STEP5_RUN:label},stdio:['ignore',log,log]});fs.closeSync(log);children.push(c);
 }
 for(let i=0;i<80;i++){
  if(children.some(c=>c.exitCode!==null))throw Error('Local API startup failed');
  const ready=await Promise.all([5140,5141].map(p=>fetch('http://127.0.0.1:'+p+'/health/ready',{signal:AbortSignal.timeout(500)}).then(r=>r.ok).catch(()=>false)));
  if(ready.every(Boolean))return;await sleep(250);
 }throw Error('Local API readiness deadline');
}
async function warm(){
 for(const url of ['ui/runtime?campaignVersion=1','cities','categories','plans','ads']){
  const r=await fetch('http://127.0.0.1:5140/'+url,{signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('Warmup failed');await r.arrayBuffer();
 }
}
async function run(scenario,label,vus,ips,extra={}){
 const c=spawn(process.execPath,['scripts/phase12-step5/run.cjs',scenario,label,String(vus),scenario==='soak'?'30m':'60s',ips],{cwd:root,windowsHide:true,stdio:'inherit',env:{...process.env,...extra}});
 const exit=await new Promise((r,j)=>{c.once('exit',r);c.once('error',j);});
 const file=path.join(out,label+'-summary.json');const s=fs.existsSync(file)?JSON.parse(fs.readFileSync(file)):null;
 const monitor=fs.readFileSync(path.join(out,label+'-monitor.ndjson'),'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
 const hostMaxCpu=Math.max(...monitor.slice(1).map(m=>m.host.cpuPercent||0));
 const qualified=exit===0&&s&&!s.metrics.rate_limited?.values.count&&!s.metrics.dropped_iterations?.values.count&&hostMaxCpu<90;
 const row={scenario,label,vus,exit,qualified,hostMaxCpu};return row;
}

module.exports={start,stop,warm,run,redis};
