// All writes target a new synthetic database and the dedicated authenticated Redis fixture.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const core = require('../../packages/cache-core/index.cjs');
const { createClient } = require('../../mobile/backend/node_modules/redis');
const mongoose = require('../../mobile/backend/node_modules/mongoose');
const password = fs.readFileSync('tmp/phase12-step5/private/redis-password','utf8');
const namespace = 'step5-test-' + Date.now();
const cfg = extra => core.config({ REDIS_ENABLED:'true', REDIS_HOST:'127.0.0.1', REDIS_PORT:'6395', REDIS_PASSWORD:password, CACHE_NAMESPACE:namespace, ...extra });
const caches = [];
const make = extra => { const c = core.createCache({ createClient, configuration:cfg(extra) }); caches.push(c); return c; };
const admin = createClient({ socket:{ host:'127.0.0.1',port:6395 },password,disableOfflineQueue:true }); admin.on('error',()=>{});
let db, writer, reader;
after(async()=>{await Promise.all(caches.map(c=>c.close())); if(admin.isOpen)admin.destroy(); await Promise.all([db?.close(),writer?.close(),reader?.close()]);});
test('configuration rejects invalid credentials, bounds and insecure remote production Redis',()=>{
  assert.throws(()=>cfg({ REDIS_PASSWORD:'' })); assert.throws(()=>cfg({ REDIS_PORT:'-1' }));
  assert.throws(()=>cfg({ CACHE_DB_QUEUE:'999999' })); assert.throws(()=>cfg({ NODE_ENV:'production',REDIS_HOST:'example.test' }));
  assert.equal(core.config({}).enabled,false);
});
test('keys are canonical, exact-location sensitive, private and bounded',()=>{
  const c=make(); assert.equal(c.key('nearby',{b:2,a:1}),c.key('nearby',{a:1,b:2}));
  assert.notEqual(c.key('nearby',{lat:18.00001}),c.key('nearby',{lat:18.00002}));
  assert(!c.key('cities',{name:'private@example.test'}).includes('private'));
  assert.throws(()=>c.key('cities',{x:Infinity})); assert.throws(()=>c.key('cities',{x:'x'.repeat(17000)}));
});
test('real Redis roundtrip, size limit, corruption and hard expiration',async()=>{
  const c=make({ CACHE_MAX_ENTRY_BYTES:'1024' }); assert(await c.start()); await admin.connect();
  const key=c.key('cities',{case:'roundtrip'}); assert(await c.set(key,{items:[1]},1000));
  assert.deepEqual((await c.get(key)).value,{items:[1]}); assert.equal(await c.set(key,{x:'x'.repeat(2000)},1000),false);
  await admin.set(key,'{broken'); assert.equal((await c.get(key)).hit,false); assert.equal(await admin.get(key),null);
  await c.set(key,1,30); await new Promise(r=>setTimeout(r,50)); assert.equal((await c.get(key)).hit,false);
  await c.poll(); assert(c.metrics().server.usedMemoryBytes>0); assert(c.metrics().corrupt>0);
});
test('popular immutable keys coalesce misses and release locks safely',async()=>{
  const c=make();await c.start();let reads=0;
  const options={scope:'ui-base',dimensions:{case:'herd'},ttlMs:5000,load:async()=>{reads++;await new Promise(r=>setTimeout(r,50));return {revision:1};}};
  const values=await Promise.all(Array.from({length:30},()=>c.remember(options)));
  assert.equal(reads,1);assert(values.every(v=>v.revision===1));assert(c.metrics().coalesced>=29);
  const key=c.key('ui-base',{dimensions:options.dimensions,epoch:'immutable'});
  assert.equal(await admin.get(key+':lock'),null);
});
test('two independent clients share bounded distributed fill ownership',async()=>{
  const a=make(),b=make();await Promise.all([a.start(),b.start()]);let reads=0;
  const options={scope:'categories',dimensions:{case:'distributed'},ttlMs:5000,load:async()=>{reads++;await new Promise(r=>setTimeout(r,20));return ['catalog'];}};
  assert.deepEqual(await Promise.all([a.remember(options),b.remember(options)]),[['catalog'],['catalog']]);assert.equal(reads,1);
});
test('command pause has bounded timeout and Mongo-style fallback, then recovers',async()=>{
  const c=make({REDIS_COMMAND_TIMEOUT_MS:'40'});await c.start();const key=c.key('cities',{case:'pause'});
  await c.set(key,1,5000);await admin.sendCommand(['CLIENT','PAUSE','250','ALL']);
  const start=performance.now();assert.equal((await c.get(key)).hit,false);assert(performance.now()-start<500);
  let reads=0;assert.equal(await c.remember({scope:'cities',dimensions:{pause:1},ttlMs:5000,load:async()=>++reads}),1);
  await new Promise(r=>setTimeout(r,1100));assert(await c.set(key,2,5000));assert.equal((await c.get(key)).value,2);
});
test('outage fallback limits concurrent DB loads and rejects overload',async()=>{
  const c=make({REDIS_PORT:'6396',REDIS_CONNECT_TIMEOUT_MS:'100',CACHE_DB_CONCURRENCY:'2',CACHE_DB_QUEUE:'1',CACHE_DB_WAIT_MS:'30'});
  assert.equal(await c.start(),false);let active=0,max=0;
  const values=await Promise.allSettled(Array.from({length:12},(_,i)=>c.remember({scope:'cities',dimensions:{i},ttlMs:1000,load:async()=>{active++;max=Math.max(active,max);await new Promise(r=>setTimeout(r,80));active--;return i;}})));
  assert(max<=2);assert(values.some(v=>v.status==='rejected'&&v.reason.statusCode===503));assert(c.metrics().backpressure>0);
});
test('durable cross-backend epochs prevent stale hits and racing fills',async()=>{
  const uri=process.env.STEP10_CACHE_TEST_URI||'mongodb://127.0.0.1:27039/inquiryexperts_phase12_step5_test_'+Date.now();
  require('../phase12/migrate-indexes.cjs').validateUri(uri);
  db=await mongoose.createConnection(uri,{autoIndex:false,maxPoolSize:2}).asPromise();
  writer=await mongoose.createConnection(uri,{autoIndex:false,maxPoolSize:2}).asPromise();
  const a=make(),b=make();await Promise.all([a.start(),b.start()]);
  const fa=core.createCatalogFence({connection:()=>db.db,cache:a}),fb=core.createCatalogFence({connection:()=>writer.db,cache:b});
  const schema=new mongoose.Schema({name:String},{collection:'categories'});schema.plugin(fa.plugin,'categories');
  const other=new mongoose.Schema({name:String},{collection:'categories'});other.plugin(fb.plugin,'categories');
  const A=db.model('Catalog',schema),B=writer.model('Catalog',other);const row=await B.create({name:'before'});
  const load=()=>A.find().lean();
  assert.equal((await fa.remember('categories',{},load))[0].name,'before');
  assert.equal((await fa.remember('categories',{},load))[0].name,'before');
  await B.updateOne({_id:row._id},{$set:{name:'after'}});
  assert.equal((await fa.remember('categories',{},load))[0].name,'after');
  let resume,loaded;const begun=new Promise(r=>loaded=r),hold=new Promise(r=>resume=r);
  const fill=fa.remember('categories',{race:1},async()=>{const rows=await load();loaded();await hold;return rows;});
  await begun;await B.findOneAndUpdate({_id:row._id},{$set:{name:'latest'}});resume();await fill;
  assert.equal((await fa.remember('categories',{race:1},load))[0].name,'latest');
  await B.deleteOne({_id:row._id});assert.deepEqual(await fa.remember('categories',{},load),[]);
  await B.insertMany([{name:'bulk'}]);assert.equal((await fa.remember('categories',{},load))[0].name,'bulk');
  await B.bulkWrite([{updateOne:{filter:{name:'bulk'},update:{$set:{name:'bulk-updated'}}}}]);
  assert.equal((await fa.remember('categories',{},load))[0].name,'bulk-updated');
  fs.writeFileSync(process.env.STEP10_CACHE_EVIDENCE||'tmp/phase12-step5/fence-test.json',JSON.stringify({database:db.name,metrics:a.metrics(),epoch:await fa.version('categories')},null,2));
});
test('persisted abandoned write fence forces uncached reads; Mongo failure never serves stale catalog',async()=>{
  const c=make();await c.start();const fence=core.createCatalogFence({connection:()=>db.db,cache:c});
  await db.db.collection('cache_epochs').updateOne({_id:'cache-schema1:categories'},{$inc:{pending:1},$set:{token:'abandoned'}},{upsert:true});
  let reads=0;const get=()=>fence.remember('categories',{},async()=>++reads);
  assert.equal(await get(),1);assert.equal(await get(),2);assert.equal(await fence.version('categories'),null);
  const unavailable=core.createCatalogFence({connection:()=>({collection:()=>({findOne:async()=>{throw Error('Mongo unavailable');}})}),cache:c});
  await assert.rejects(unavailable.remember('categories',{},async()=>99),/Mongo unavailable/);
});
test('Redis saturation and eviction remain cache failures, never stale authority',async()=>{
  const c=make();await c.start();const before=await admin.info('stats');
  try{
    await admin.configSet('maxmemory','4mb');
    for(let i=0;i<100;i++)await c.set(c.key('cities',{eviction:i}),{data:'x'.repeat(100000)},30000);
    await c.poll();assert(c.metrics().server.evictedKeys>Number(before.match(/evicted_keys:(\d+)/)?.[1]||0));
    await admin.configSet('maxmemory','1');
    assert.equal(await c.set(c.key('cities',{oom:1}),{ok:true},1000),false);
    assert.equal(await c.remember({scope:'cities',dimensions:{oom:2},ttlMs:1000,load:async()=>17}),17);
  }finally{await admin.configSet('maxmemory','128mb');}
});
test('the two installed Docker-context packages match the single authoritative implementation',()=>{
  const canonical=fs.readFileSync('packages/cache-core/index.cjs');
  for(const kind of ['mobile','website'])assert(canonical.equals(fs.readFileSync(kind+'/backend/node_modules/@inquiryexperts/cache-core/index.cjs')));
});
test('shutdown force-destroys a draining Redis socket after close changes isOpen',async()=>{
  const {EventEmitter}=require('node:events');const client=new EventEmitter();let destroyed=false;
  Object.assign(client,{isOpen:true,isReady:true,connect:async()=>true,close:()=>{client.isOpen=false;return new Promise(()=>{});},destroy:()=>{destroyed=true;}});
  const c=core.createCache({createClient:()=>client,configuration:cfg({REDIS_COMMAND_TIMEOUT_MS:'20'})});await c.start();
  const start=performance.now();await c.close();assert(destroyed);assert(performance.now()-start<500);
});
test('failed pre-write epoch prevents mutation; failed post-write closure preserves committed data and forces bypass',async()=>{
  const c=make();await c.start();
  const pre=core.createCatalogFence({connection:()=>({collection:()=>({updateOne:async()=>{throw Error('epoch unavailable');}})}),cache:c});
  const first=new mongoose.Schema({name:String},{collection:'pre_failure'});first.plugin(pre.plugin,'pre-failure');
  const A=db.model('PreFailure',first);await assert.rejects(A.create({name:'must not persist'}),/epoch unavailable/);
  assert.equal(await db.db.collection('pre_failure').countDocuments(),0);
  let writes=0;
  const post=core.createCatalogFence({connection:()=>({collection:name=>{
    const real=db.db.collection(name);return {findOne:real.findOne.bind(real),updateOne:async(...args)=>{if(++writes===2)throw Error('close unavailable');return real.updateOne(...args);}};
  }}),cache:c});
  const second=new mongoose.Schema({name:String},{collection:'post_failure'});second.plugin(post.plugin,'post-failure');
  await db.model('PostFailure',second).create({name:'committed'});
  assert.equal(await db.db.collection('post_failure').countDocuments(),1);assert.equal(await post.version('post-failure'),null);
  assert(c.metrics().invalidationFailures>=2);
});
test('real Redis connection loss falls back and automatically reconnects without a new per-request client',async()=>{
  let raw;
  const c=core.createCache({createClient:options=>(raw=createClient(options)),configuration:cfg()});caches.push(c);await c.start();
  const key=c.key('cities',{case:'disconnect'});await c.set(key,{ok:1},5000);
  const id=await raw.clientId(),errors=c.metrics().connectionErrors;
  await admin.sendCommand(['CLIENT','KILL','ID',String(id)]);
  for(let i=0;i<30&&c.metrics().connectionErrors===errors;i++)await new Promise(r=>setTimeout(r,10));
  assert(c.metrics().connectionErrors>errors);
  for(let i=0;i<100&&!c.metrics().available;i++)await new Promise(r=>setTimeout(r,30));
  assert(c.metrics().available);assert.deepEqual((await c.get(key)).value,{ok:1});
});
test('an actual unavailable local MongoDB connection during a cache miss rejects without caching stale data',async()=>{
  const net=require('node:net');
  const server=net.createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;await new Promise(r=>server.close(r));
  const connection=mongoose.createConnection('mongodb://127.0.0.1:'+port+'/inquiryexperts_phase12_step5_unavailable',{autoIndex:false,serverSelectionTimeoutMS:150,connectTimeoutMS:1000});
  const connecting=connection.asPromise();connecting.catch(()=>{});
  const c=make();await c.start();
  try{
    await assert.rejects(c.remember({scope:'cities',dimensions:{case:'mongo-unavailable'},ttlMs:5000,load:()=>connecting}),error=>error.name==='MongooseServerSelectionError');
    const key=c.key('cities',{dimensions:{case:'mongo-unavailable'},epoch:'immutable'});
    assert.equal((await c.get(key)).hit,false);assert.equal(c.metrics().activeLoads,0);assert.equal(c.metrics().flights,0);
  }finally{await connection.close().catch(()=>{});}
});
test('an expired lock owner cannot overwrite a new fill or release the new owner lease',async()=>{
  const a=make(),b=make();await Promise.all([a.start(),b.start()]);
  let releaseFirst,releaseSecond,firstStarted,secondStarted;
  const firstGate=new Promise(r=>releaseFirst=r),secondGate=new Promise(r=>releaseSecond=r);
  const firstReady=new Promise(r=>firstStarted=r),secondReady=new Promise(r=>secondStarted=r);
  const common={scope:'ui-base',dimensions:{case:'lease-expiry'},ttlMs:5000};
  const first=a.remember({...common,load:async()=>{firstStarted();await firstGate;return 1;}});let second;
  try{
    await firstReady;await new Promise(r=>setTimeout(r,2100));
    second=b.remember({...common,load:async()=>{secondStarted();await secondGate;return 2;}});await secondReady;
    releaseFirst();assert.equal(await first,1);
    const key=a.key('ui-base',{dimensions:common.dimensions,epoch:'immutable'});
    assert.notEqual(await admin.get(key+':lock'),null,'Old owner must leave the new owner lock intact');
    releaseSecond();assert.equal(await second,2);assert.equal((await a.get(key)).value,2);
  }finally{releaseFirst();releaseSecond();await Promise.allSettled([first,second]);}
});
