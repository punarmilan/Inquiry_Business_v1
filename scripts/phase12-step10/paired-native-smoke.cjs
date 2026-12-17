// Limited native 5-client comparison, not full Docker/Redis capacity qualification.
const fs=require('node:fs'),path=require('node:path'),net=require('node:net'),{spawn}=require('node:child_process');
const root=path.resolve(__dirname,'../..'),out='C:/InquiryExperts-TestWorkspace/paired-smoke-'+Date.now(),G=1073741824;
fs.mkdirSync(out,{recursive:true});const fixture=JSON.parse(fs.readFileSync(path.join(root,'tmp/phase12-step4/private/fixture.json')));
require('../phase12-step4/guards.cjs').step4Uri(fixture.uri);
const jwt=require('../../mobile/backend/node_modules/jsonwebtoken'),token=fs.readFileSync(path.join(root,'tmp/phase12-step10/private/metrics-token'),'utf8').trim();
const rows=[],owned=[];let interrupted=false;const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function space(){return Object.fromEntries(['C:/','E:/'].map(p=>{const s=fs.statfsSync(p);return[p,s.bavail*s.bsize/G];}));}
function save(){fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({out,scope:'Native one mobile backend, Redis disabled, five clients, fixed finite read workload; not full load qualification',rows},null,2));}
async function stop(p){if(p&&p.exitCode===null){p.kill();await Promise.race([new Promise(r=>p.once('exit',r)),sleep(2000)]);}}
function start(exe,args,env,name){const fd=fs.openSync(path.join(out,name+'.log'),'w');const p=spawn(exe,args,{cwd:root,env,windowsHide:true,stdio:['ignore',fd,fd]});fs.closeSync(fd);owned.push(p);return p;}
async function main(){
 const open=await new Promise(r=>{const s=net.connect(27039,'127.0.0.1');s.on('connect',()=>{s.destroy();r(true)});s.on('error',()=>r(false));});if(open)throw Error('27039 already in use; refusing fixture collision');
 const before=space();if(before['C:/']<12||before['E:/']<2.5)throw Error('Storage gate');
 fs.cpSync(path.join(root,'tmp/phase12-step2-mongo'),path.join(out,'mongo'),{recursive:true,errorOnExist:true,force:false});
 const mongo=start('C:/Program Files/MongoDB/Server/8.3/bin/mongod.exe',['--bind_ip','127.0.0.1','--port','27039','--dbpath',path.join(out,'mongo'),'--wiredTigerCacheSizeGB','0.25','--logpath',path.join(out,'mongod.log')],process.env,'mongo-process');await sleep(3000);
 const guard=setInterval(()=>{const s=space();if(s['C:/']<8||s['E:/']<2){interrupted=true;for(const p of owned)if(p.exitCode===null)p.kill();}},2000);
 try{for(const enabled of [false,true]){
  const row={monitoring:enabled,before:space(),statuses:{},semanticFailures:0,durationsMs:[],samples:[]};rows.push(row);
  const p=start(process.execPath,['scripts/phase12-step9/worker.cjs','mobile','5142'],{...process.env,NODE_ENV:'test',REDIS_ENABLED:'false',RATE_LIMIT_REDIS_ENABLED:'false',SOCKET_REDIS_ENABLED:'false',MONITORING_ENABLED:String(enabled),MONITORING_METRICS_TOKEN:token,TEMP:out,TMP:out},'worker-'+enabled);
  let ready=false;for(let i=0;i<40;i++){if(p.exitCode!==null)break;try{ready=(await fetch('http://127.0.0.1:5142/health/ready',{signal:AbortSignal.timeout(500)})).ok;}catch{}if(ready)break;await sleep(250);}if(!ready)throw Error('Worker readiness failed');
  const startAt=performance.now();
  await Promise.all(Array.from({length:5},async(_,vu)=>{const auth=jwt.sign({sub:fixture.actors[vu].id,type:'access'},fixture.signingKey,{expiresIn:'10m'});for(let i=0;i<20;i++){
   if(interrupted)throw Error('Storage safety stop');const route=i%2?'/users/profile':'/ui/runtime?campaignVersion=1',started=performance.now();
   const r=await fetch('http://127.0.0.1:5142'+route,{headers:{authorization:'Bearer '+auth},signal:AbortSignal.timeout(5000)});const b=await r.json();row.durationsMs.push(performance.now()-started);row.statuses[r.status]=(row.statuses[r.status]||0)+1;
   if(r.status===200&&(!b.success||(i%2?String(b.user?._id)!==fixture.actors[vu].id:b.enabled!==true)))row.semanticFailures++;
   if(enabled&&vu===0&&i%5===0)await fetch('http://127.0.0.1:5142/internal/metrics',{headers:{authorization:'Bearer '+token},signal:AbortSignal.timeout(2000)});
   row.samples.push(space());await sleep(500);
  }}));
  row.seconds=(performance.now()-startAt)/1000;row.successfulRps=(row.statuses[200]||0)/row.seconds;row.durationsMs.sort((a,b)=>a-b);row.p95Ms=row.durationsMs[Math.ceil(row.durationsMs.length*.95)-1];row.after=space();save();await stop(p);console.log('Monitoring',enabled,'responses',JSON.stringify(row.statuses),'p95',row.p95Ms.toFixed(2));
  if(row.semanticFailures||Object.keys(row.statuses).some(s=>s!=='200')){row.notQualified=true;save();break;}
 }}finally{clearInterval(guard);await stop(mongo);save();}
 console.log('Evidence:',out);
}
main().catch(async e=>{console.error(e.message);for(const p of owned)await stop(p);save();process.exitCode=1;});
