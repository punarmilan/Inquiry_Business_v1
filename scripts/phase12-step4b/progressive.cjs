const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process');
const rows=[],prefix=process.env.STEP4B_RUN_PREFIX||'after';
async function run(scenario,label,vus,ips,extra={}){
 const child=spawn(process.execPath,['scripts/phase12-step4b/run.cjs',scenario,label,String(vus),'60s',ips],{windowsHide:true,stdio:'inherit',env:{...process.env,...extra}});
 const exit=await new Promise((r,j)=>{child.once('exit',r);child.once('error',j);});
 const file='tmp/phase12-step4b/'+label+'-summary.json',s=fs.existsSync(file)?JSON.parse(fs.readFileSync(file)):null;
 const monitors=fs.readFileSync('tmp/phase12-step4b/'+label+'-monitor.ndjson','utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
 const maxHostCPU=Math.max(...monitors.slice(1).map(m=>m.host.cpuPercent||0));
 const qualified=exit===0&&s&&!(s.metrics.rate_limited?.values.count)&&!(s.metrics.dropped_iterations?.values.count)&&maxHostCPU<90;
 const row={label,exit,qualified,maxHostCPU};rows.push(row);fs.writeFileSync('tmp/phase12-step4b/progression.json',JSON.stringify(rows,null,2));console.log(JSON.stringify(row));return qualified;
}
async function main(){let prior;
 for(const [i,vus]of [5,10,25,50,100].entries()){
  const label=prefix+'-normal-'+vus;const okay=await run('normal',label,vus,`127.${prefix==='final'?1:0}.${70+i}.2-127.${prefix==='final'?1:0}.${70+i}.101`,prior?{PRIOR_PASS_SUMMARY:path.resolve('tmp/phase12-step4b/'+prior+'-summary.json')}:{ });
  if(!okay){console.log('VU escalation stopped after '+label);break;}prior=label;
 }
 for(const [i,rate]of [4,8,15,25].entries()){
  if(!await run('arrival',prefix+'-arrival-'+rate,5,`127.${prefix==='final'?1:0}.${80+i}.2-127.${prefix==='final'?1:0}.${80+i}.51`,{RATE:String(rate),MAX_VUS:'25',THINK_MIN:'0',THINK_SPREAD:'0'})){console.log('Arrival escalation stopped at '+rate);break;}
 }
}
main().catch(e=>{console.error(e.name+': progression failed');process.exitCode=1});
