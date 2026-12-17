const {test}=require('node:test'),assert=require('node:assert/strict'),http=require('node:http'),{EventEmitter}=require('node:events');
const client=require('../../mobile/backend/node_modules/@prometheus-io/client');
const {createObservability}=require('../../packages/cache-core/observability.cjs');
const token='synthetic-local-metrics-token-'.repeat(2);
async function fixture(fn,providers={}){
 const mon=createObservability({client,enabled:true,token,service:'test-backend',providers});
 const app=require('../../mobile/backend/node_modules/express')();app.use(mon.middleware);app.get('/internal/metrics',mon.handler);
 app.get('/offers/:id',(q,s)=>s.status(201).json({ok:true}));app.get('/limited',(_q,s)=>s.sendStatus(429));app.get('/busy',(_q,s)=>s.sendStatus(503));
 const server=http.createServer(app);await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port;
 const scrape=async()=>{const r=await fetch(base+'/internal/metrics',{headers:{authorization:'Bearer '+token}});assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');return r.text();};
 try{await fn({mon,base,scrape});}finally{mon.close();server.closeAllConnections();await new Promise(r=>server.close(r));}
}
test('disabled metrics and missing token fail closed',()=>{
 let status;createObservability().handler({}, {status(n){status=n;return this;},end(){}});assert.equal(status,404);
 assert.throws(()=>createObservability({client,enabled:true,token:'short',service:'test-backend'}),/dedicated token/);
});
test('private metrics deny unauthorized access and normalize customer routes',async()=>fixture(async({base,scrape})=>{
 for(const authorization of [undefined,'Bearer invalid'])assert.equal((await fetch(base+'/internal/metrics',{headers:authorization?{authorization}:{}})).status,404);
 for(const id of ['customer-secret-1','customer-secret-2'])await fetch(base+'/offers/'+id+'?token=do-not-export');
 await fetch(base+'/limited');await fetch(base+'/busy');const body=await scrape();
 assert.match(body,/inquiry_http_requests_total\{[^\n]*route="\/offers\/:id"[^\n]*status="201"[^\n]*\} 2/);
 assert.match(body,/status="429"/);assert.match(body,/status="503"/);
 for(const sensitive of ['customer-secret','do-not-export','Bearer invalid','/internal/metrics'])assert.equal(body.includes(sensitive),false,sensitive);
 assert.match(body,/inquiry_http_active_requests\{[^\n]*\} 0/);
}));
test('provider snapshots are available on the first scrape and redact internal configuration',async()=>fixture(async({scrape})=>{
 const body=await scrape();assert.match(body,/inquiry_backend_ready\{[^\n]*\} 1/);assert.match(body,/inquiry_mongo_pool_open\{[^\n]*\} 4/);
 assert.match(body,/inquiry_cache_hits_total\{[^\n]*\} 7/);assert.equal(body.includes('private-host'),false);assert.equal(body.includes('secret-error'),false);
},{database:()=>({available:true,pool:{maxPoolSize:30,activeConnections:4}}),readiness:()=>({ready:true}),cache:()=>({enabled:true,available:true,hits:7,host:'private-host',lastError:'secret-error'})}));
test('driver instrumentation is idempotent, bounded and excludes query contents',async()=>fixture(async({mon,scrape})=>{
 const driver=new EventEmitter();mon.instrumentMongo(driver);mon.instrumentMongo(driver);assert.equal(driver.listenerCount('commandSucceeded'),1);
 driver.emit('commandSucceeded',{commandName:'find',duration:600,command:{password:'private-query'}});
 driver.emit('commandFailed',{commandName:'unsafe-customer-collection',duration:10,failure:'private-query'});
 const body=await scrape();assert.match(body,/inquiry_mongo_slow_commands_total\{[^\n]*operation="find"[^\n]*\} 1/);
 assert.match(body,/operation="other",outcome="error"/);assert.equal(body.includes('private-query'),false);assert.equal(body.includes('unsafe-customer'),false);
}));
test('socket telemetry distinguishes active sockets, errors and bounded event labels',async()=>fixture(async({mon,scrape})=>{
 mon.socketConnected();mon.socketEvent('send_message','error');mon.socketEvent('customer-sensitive-event');mon.socketDisconnected();
 const body=await scrape();assert.match(body,/inquiry_socket_connections\{[^\n]*\} 0/);assert.match(body,/event="send_message",outcome="error"/);assert.equal(body.includes('customer-sensitive'),false);
}));
test('aborted requests decrement the active gauge exactly once',async()=>fixture(async({mon,scrape})=>{
 const res=new EventEmitter();res.writableFinished=false;res.statusCode=200;
 mon.middleware({method:'GET',path:'/offers/id',route:{path:'/offers/:id'},baseUrl:''},res,()=>{});res.emit('close');res.emit('finish');
 const body=await scrape();assert.match(body,/status="499"/);assert.match(body,/inquiry_http_active_requests\{[^\n]*\} 0/);
}));
test('route cardinality remains bounded under many route templates',async()=>fixture(async({mon,scrape})=>{
 for(let i=0;i<1000;i++){const res=new EventEmitter();res.writableFinished=true;res.statusCode=200;mon.middleware({method:'GET',path:'/x',route:{path:'/route'+i},baseUrl:''},res,()=>{});res.emit('finish');}
 const body=await scrape();assert.equal(body.includes('/route999'),false);assert.match(body,/route="other"/);
 const routes=new Set([...body.matchAll(/route="([^"]+)"/g)].map(m=>m[1]));assert.ok(routes.size<=129);
}));
