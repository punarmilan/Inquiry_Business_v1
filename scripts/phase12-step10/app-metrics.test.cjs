const {test}=require('node:test'),assert=require('node:assert/strict'),{fork}=require('node:child_process'),path=require('node:path');
for(const kind of ['mobile','website'])test(kind+' real app metrics preserve auth and correctly report unavailable MongoDB',{timeout:20000},async()=>{
 const child=fork(path.join(__dirname,'app-worker.cjs'),[kind],{windowsHide:true,stdio:['ignore','ignore','ignore','ipc']});
 try{
  const port=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('App worker startup deadline')),12000);child.once('message',m=>{clearTimeout(timer);console.log(kind+' fixture module startup '+Math.round(m.startupMs)+' ms');resolve(m.port);});child.once('exit',()=>{clearTimeout(timer);reject(Error('App worker exited'));});});
  const base='http://127.0.0.1:'+port;
  assert.equal((await fetch(base+'/internal/metrics')).status,404);
  assert.equal((await fetch(base+(kind==='mobile'?'/users/profile':'/auth/me'))).status,401);
  assert.equal((await fetch(base+'/health/ready')).status,503);
  const r=await fetch(base+'/internal/metrics',{headers:{authorization:'Bearer '+'local-smoke-only-monitoring-token-'.repeat(2)}});assert.equal(r.status,200);const body=await r.text();
  assert.match(body,/inquiry_backend_ready\{[^\n]*\} 0/);assert.match(body,/status="401"/);assert.match(body,/status="503"/);assert.match(body,/service="(?:mobile|website)-backend"/);
 }finally{
  if(child.exitCode===null){child.send('close');await Promise.race([new Promise(resolve=>child.once('exit',resolve)),new Promise(resolve=>setTimeout(resolve,1500))]);if(child.exitCode===null)child.kill();}
 }
});
