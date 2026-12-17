// Actual API connection loss/restart using only the labelled local cache container.
const fs=require('node:fs'),lifecycle=require('./lifecycle.cjs');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const fixture=JSON.parse(fs.readFileSync('tmp/phase12-step4/private/load.json'));
async function metrics(){return Promise.all([5140,5141].map(port=>fetch('http://127.0.0.1:'+port+'/internal/cache-metrics',{headers:{authorization:'Bearer '+fixture.metricsKey},signal:AbortSignal.timeout(2000)}).then(r=>r.json())));}
async function cities(){const r=await fetch('http://127.0.0.1:5140/cities',{signal:AbortSignal.timeout(5000)});if(r.status!==200)throw Error('Public catalog fallback failed');return r.json();}
async function main(){
 lifecycle.redis('start');await lifecycle.start('warm','final-recovery');await lifecycle.warm();
 const before=await metrics(),catalog=await cities();if(before.some(c=>!c.available))throw Error('Redis must initially be available');
 lifecycle.redis('stop');await sleep(150);
 const unavailable=await metrics(),fallback=await cities();
 require('node:assert/strict').deepEqual(fallback,catalog);
 if(unavailable.some(c=>c.available))throw Error('Client did not observe connection loss');
 const started=Date.now();lifecycle.redis('start');let recovered;
 for(let i=0;i<140;i++){recovered=await metrics();if(recovered.every(c=>c.available))break;await sleep(250);}
 if(recovered.some(c=>!c.available))throw Error('Redis recovery exceeded 35-second bounded reconnect contract');
 const recoveryMs=Date.now()-started;await lifecycle.warm();await lifecycle.warm();
 require('node:assert/strict').deepEqual(await cities(),catalog);
 fs.writeFileSync('tmp/phase12-step5/api-recovery-final.json',JSON.stringify({before,unavailable,recovered:await metrics(),recoveryMs,catalogParity:true},null,2));
 console.log('Actual API Redis connection loss, Mongo fallback, recovery and catalog parity passed');
}
main().catch(e=>{console.error(e.name+': Redis recovery validation failed');process.exitCode=1;}).finally(async()=>{try{lifecycle.redis('start');}catch(_){}await lifecycle.stop();});
