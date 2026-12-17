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
async function main(){
 const progressFile=path.join(out,'progression.json');
 const rows=fs.existsSync(progressFile)?JSON.parse(fs.readFileSync(progressFile)):[];
 let highestWarm=Math.max(0,...rows.filter(r=>r.label.startsWith(prefix+'warm-normal-')&&r.qualified).map(r=>r.vus));
 const save=row=>{rows.push(row);fs.writeFileSync(path.join(out,'progression.json'),JSON.stringify(rows,null,2));console.log(JSON.stringify(row));};
 // A recovery check and the real soak are executed after the four independent modes.
 for(const [modeIndex,mode]of ['disabled','cold','warm','outage'].entries()){
  if(!modes.includes(mode))continue;
  if(mode==='outage')redis('stop');
  const profileFile=path.join(out,'profile-'+prefix+mode+'.json');
  const profileComplete=fs.existsSync(profileFile)&&JSON.parse(fs.readFileSync(profileFile)).length===9;
  if(!profileComplete){
  await start(mode,prefix+mode+'-profile');
  execFileSync(process.execPath,['scripts/phase12-step4/prepare-auth.cjs'],{cwd:root,stdio:'inherit',windowsHide:true});
  if(mode==='warm')await warm();
  const profiler=spawn(process.execPath,['scripts/phase12-step5/profile.cjs',mode],{cwd:root,windowsHide:true,stdio:'inherit',env:{...process.env,STEP5_PROFILE_PREFIX:prefix}});
  const profileExit=await new Promise((r,j)=>{profiler.once('exit',r);profiler.once('error',j);});
  if(profileExit!==0)throw Error('Query profile failed');
  }
  let prior;
  for(const [i,vus]of [5,25,50,100,250,500].entries()){
   const label=prefix+mode+'-normal-'+vus;const completed=rows.find(r=>r.label===label);if(completed){if(!completed.qualified)break;prior=label;continue;}await start(mode,label);if(mode==='warm')await warm();
   const row=await run('normal',label,vus,`127.${prefix?'9':'5'}.${modeIndex*20+i}.2-127.${prefix?'9':'5'}.${modeIndex*20+i+2}.1`,prior?{PRIOR_PASS_SUMMARY:path.join(out,prior+'-summary.json')}:{ });save(row);
   if(!row.qualified)break;prior=label;if(mode==='warm')highestWarm=vus;
  }
  for(const [i,rate]of [8,15,25,50,100].entries()){
   const label=prefix+mode+'-arrival-'+rate;const completed=rows.find(r=>r.label===label);if(completed){if(!completed.qualified)break;continue;}await start(mode,label);if(mode==='warm')await warm();
   const row=await run('arrival',label,5,`127.${prefix?'10':'6'}.${modeIndex*20+i}.2-127.${prefix?'10':'6'}.${modeIndex*20+i}.101`,{RATE:String(rate),MAX_VUS:'25',THINK_MIN:'0',THINK_SPREAD:'0'});save(row);if(!row.qualified)break;
  }
  if(mode==='outage'){
   redis('start');await sleep(2000);await warm();
   const f=JSON.parse(fs.readFileSync('tmp/phase12-step4/private/load.json'));
   const recovery=await Promise.all([5140,5141].map(p=>fetch('http://127.0.0.1:'+p+'/internal/cache-metrics',{headers:{authorization:'Bearer '+f.metricsKey}}).then(r=>r.json())));
   fs.writeFileSync(path.join(out,'redis-recovery-'+(prefix||'initial')+'.json'),JSON.stringify(recovery,null,2));
   if(recovery.some(m=>!m.available))throw Error('Redis did not reconnect');
  }
 }
 if(highestWarm){
  const label=prefix+'warm-soak-'+highestWarm;if(rows.some(r=>r.label===label))return;await start('warm',label);execFileSync(process.execPath,['scripts/phase12-step4/prepare-auth.cjs'],{cwd:root,stdio:'inherit',windowsHide:true});await warm();
  // Real rate limits allow 100 requests/IP/15min. Step 4's 10–20s soak pacing stays
  // within that policy; short qualification stages retain Step 4B's 3–7s pacing.
  const row=await run('soak',label,highestWarm,'127.7.1.2-127.7.3.1',{PRIOR_PASS_SUMMARY:path.join(out,prefix+'warm-normal-'+highestWarm+'-summary.json'),THINK_MIN:'10',THINK_SPREAD:'10'});save(row);
 }
}
main().catch(e=>{console.error(e.name+': benchmark orchestration failed');process.exitCode=1;}).finally(async()=>{await stop();try{redis('start');}catch(_){}fs.writeFileSync(path.join(out,'benchmark-completion-'+(prefix||'initial')+'.json'),JSON.stringify({at:new Date().toISOString(),exitCode:process.exitCode||0},null,2));});
