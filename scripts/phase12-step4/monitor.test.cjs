const {test}=require('node:test');const assert=require('node:assert/strict');const http=require('node:http');
const {localUrl,step4Uri}=require('./guards.cjs');const {createMonitor,normalize}=require('./monitor.cjs');
test('targets fail closed for remote, authenticated, SRV and non-Step4 database URLs',()=>{
 for(const url of ['https://example.com','http://localhost:5140','http://127.0.0.1:5000','http://user@127.0.0.1:5140'])assert.throws(()=>localUrl(url));
 assert.equal(localUrl('http://127.0.0.1:5140'),'http://127.0.0.1:5140');
 for(const uri of ['mongodb+srv://example.com/test','mongodb://127.0.0.1:27039/production','mongodb://127.0.0.1:27038/inquiryexperts_phase12_step4_test'])assert.throws(()=>step4Uri(uri));
});
test('normalization removes query strings and IDs and bounds unknown labels',()=>{
 assert.equal(normalize('/businesses/6b1f90fb88cabde54c017c24?token=secret'),'/businesses/:id');
 assert.equal(normalize('/untrusted/arbitrary'),'other');assert.equal(normalize('/users/'+ 'x'.repeat(200)),'other');
});
test('metrics deny missing/wrong auth; track status, abort, bounded routes and exclude scrapes',async()=>{
 const mon=createMonitor({getMetrics:()=>({pool:{maxPoolSize:30}})},'test-key',()=>2);
 const server=http.createServer((req,res)=>mon.middleware(req,res,()=>{res.statusCode=201;res.end('ok');}));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 try{
  assert.equal((await fetch(base+'/__internal/metrics')).status,404);
  assert.equal((await fetch(base+'/__internal/metrics',{headers:{authorization:'Bearer wrong'}})).status,404);
  await fetch(base+'/offers/mine?secret=should-not-appear');
  const res=await fetch(base+'/__internal/metrics',{headers:{authorization:'Bearer test-key'}});assert.equal(res.status,200);
  const b=await res.json();assert.equal(b.http.total,1);assert.equal(b.http.active,0);assert.equal(b.sockets,2);assert.equal(b.http.routes['GET /offers/mine'].statuses[201],1);
  assert.equal(JSON.stringify(b).includes('should-not-appear'),false);assert.equal(res.headers.get('cache-control'),'no-store');
 }finally{mon.close();await new Promise(r=>server.close(r));}
});
