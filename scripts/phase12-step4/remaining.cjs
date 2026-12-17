// Execute only after the soak exits. Each benchmark is sequential on the shared host.
const fs=require('node:fs'),path=require('node:path');const {spawn}=require('node:child_process');
async function run(scenario,label,vus,duration,ips,extra={}){
 const child=spawn(process.execPath,['scripts/phase12-step4/run.cjs',scenario,label,String(vus),duration,ips],{windowsHide:true,stdio:'inherit',env:{...process.env,...extra}});
 const code=await new Promise((r,j)=>{child.on('exit',r);child.on('error',j);});
 const file=path.join('tmp/phase12-step4',label+'-summary.json');
 const summary=fs.existsSync(file)?JSON.parse(fs.readFileSync(file)):null;
 console.log(JSON.stringify({label,exitCode:code}));return {code,summary};
}
async function main(){
 for(const [index,rate]of [1,2,4,8,16].entries()){
  const result=await run('arrival','arrival-'+rate+'rps',5,'60s',`127.0.${30+index}.2-127.0.${30+index}.51`,{RATE:String(rate),MAX_VUS:'25',THINK_MIN:'0',THINK_SPREAD:'0'});
  if(result.code!==0||!result.summary||(result.summary.metrics.rate_limited?.values.count||0)>0||(result.summary.metrics.dropped_iterations?.values.count||0)>0){console.log('Arrival escalation stopped: thresholds, throttling or dropped iterations');break;}
 }
 for(const [index,endpoint]of ['nearby','business','dashboard'].entries())await run('heavy','heavy-'+endpoint,endpoint==='nearby'?2:5,'30s',`127.0.${40+index}.2-127.0.${40+index}.11`,{ENDPOINT:endpoint,THINK_MIN:'1',THINK_SPREAD:'0'});
 await run('authentication','authentication-5',5,'30s','127.0.43.2-127.0.43.6');
 await run('mutations','mutations-2',2,'30s','127.0.44.2-127.0.44.3');
}
main().catch(e=>{console.error(e.name+': sequential benchmarks failed');process.exitCode=1});
