'use strict';
const {createHash,timingSafeEqual}=require('node:crypto');
const PREFIXES=new Set(['/auth','/users','/jobs','/chats','/ai-chat','/admin','/settings','/places','/categories','/reports','/notifications','/ads','/cities','/businesses','/offers','/offer-templates','/stickers','/services','/ui','/hyperlocal','/dashboard','/transactions','/wallet-transactions','/payouts','/pricing','/']);
const SOCKET_EVENTS=new Set(['connect','disconnect','auth','join_thread','send_message','mark_read','location_join','location_update','location_stop','adapter_publish','adapter_receive']);
const OPERATIONS=new Set(['find','aggregate','count','insert','update','delete','getMore','ping','findAndModify','distinct']);
const noop=()=>{};
function createObservability({client,enabled=false,token,service='backend',providers={},slowQueryMs=500}={}){
 if(!enabled)return {enabled:false,middleware:(_q,_s,next)=>next(),handler:(_q,s)=>s.status(404).end(),instrumentMongo:noop,socketEvent:noop,socketConnected:noop,socketDisconnected:noop,close:noop};
 if(typeof token!=='string'||token.length<32)throw Error('Enabled monitoring requires a dedicated token of at least 32 characters');
 if(!['mobile-backend','website-backend','test-backend'].includes(service))throw Error('Invalid monitoring service');
 const registry=new client.Registry();registry.setDefaultLabels({service});
 client.collectDefaultMetrics({register:registry,prefix:'inquiry_',eventLoopMonitoringPrecision:20,eventLoopUtilizationTimeout:1000});
 const counter=(name,help,labels=[])=>new client.Counter({name:'inquiry_'+name,help,labelNames:labels,registers:[registry]});
 const gauge=(name,help,labels=[])=>new client.Gauge({name:'inquiry_'+name,help,labelNames:labels,registers:[registry]});
 const histogram=(name,help,labels,buckets)=>new client.Histogram({name:'inquiry_'+name,help,labelNames:labels,buckets,registers:[registry]});
 const requests=counter('http_requests_total','Completed HTTP responses, including explicit errors',['method','route','status']);
 const failures=counter('http_failures_total','HTTP responses with status >=400',['class']);
 const active=gauge('http_active_requests','In-flight HTTP requests');
 const duration=histogram('http_duration_seconds','HTTP response duration; aggregate histogram_quantile for p50/p95/p99',['method','route'],[.001,.005,.01,.025,.05,.1,.25,.5,1,2,5,15,30]);
 const queries=histogram('mongo_command_duration_seconds','MongoDB driver command time; never records statements or parameters',['operation','outcome'],[.001,.005,.01,.025,.05,.1,.25,.5,1,2,5,15]);
 const slow=counter('mongo_slow_commands_total','MongoDB commands exceeding configured slow threshold',['operation']);
 const sockets=gauge('socket_connections','Current authenticated Socket.IO connections');
 const socketEvents=counter('socket_events_total','Bounded Socket.IO event outcomes; publish is not a delivery acknowledgement',['event','outcome']);
 const routeKeys=new Set(),series=new Set(),attachedClients=new WeakSet();
 const health=gauge('backend_ready','Database available and startup/shutdown readiness allows traffic');
 const dbGauges=Object.fromEntries(['available','pool_max','pool_open','pool_checked_out','pool_waiters','checkout_wait_max_seconds'].map(n=>[n,gauge('mongo_'+n,'MongoDB '+n)]));
 const dbTotals=Object.fromEntries(['checkouts','checkout_failures','wait_timeouts','operation_timeouts','checkout_wait_seconds'].map(n=>[n,counter('mongo_'+n+'_total','Cumulative MongoDB '+n)]));
 const cacheValues=Object.fromEntries(['hits','misses','errors','connectionErrors','corrupt','oversize','fallbacks','fills','invalidations','invalidationFailures','coalesced','lockContended','backpressure','readMs','writeMs','readCalls','writeCalls'].map(n=>[n,counter('cache_'+n.replace(/[A-Z]/g,c=>'_'+c.toLowerCase())+'_total','Cumulative cache '+n)]));
 const redisAvailable=gauge('redis_available','Redis client availability',['role']);
 const redisEnabled=gauge('redis_enabled','Whether a Redis role is enabled',['role']);
 const cacheMemory=gauge('redis_cache_memory_bytes','Sampled cache Redis used memory; exporter supplies instance-level data');
 const limiter=counter('rate_limit_decisions_total','Distributed limiter decisions',['policy','outcome']);
 const adapter=gauge('socket_adapter_available','Both Socket.IO Redis pub/sub clients are ready');
 const reconnects=counter('socket_adapter_reconnects_total','Redis pub/sub client reconnect events; not mobile device reconnections');
 const numeric=v=>Number.isFinite(Number(v))?Math.max(0,Number(v)):0;
 const snapshotCounter=(metric,value,labels)=>{metric.reset();metric.inc(labels||{},numeric(value));};
 const safeProvider=name=>{try{return providers[name]?.()||{};}catch{return {};}};
 const collector=gauge('telemetry_snapshot_ready','Latest synchronous provider collection completed');
 const refresh=()=>{
  const d=safeProvider('database'),p=d.pool||{},c=safeProvider('cache'),r=safeProvider('rateLimiter'),a=safeProvider('socketAdapter');
  health.set(d.available&&safeProvider('readiness').ready?1:0);
  for(const [k,v]of Object.entries({available:d.available?1:0,pool_max:p.maxPoolSize,pool_open:p.activeConnections,pool_checked_out:p.checkedOutConnections,pool_waiters:p.waitQueueDepth,checkout_wait_max_seconds:numeric(p.maxCheckoutWaitMs)/1000}))dbGauges[k].set(numeric(v));
  for(const [k,v]of Object.entries({checkouts:p.checkoutsTotal,checkout_failures:p.checkoutFailuresTotal,wait_timeouts:p.waitQueueTimeoutsTotal,operation_timeouts:p.operationTimeoutsTotal,checkout_wait_seconds:numeric(p.checkoutWaitMsTotal)/1000}))snapshotCounter(dbTotals[k],v);
  for(const [k,m]of Object.entries(cacheValues))snapshotCounter(m,c[k]);
  for(const [role,s]of [['cache',c],['ratelimit',r],['socket',a]]){redisAvailable.set({role},s.available?1:0);redisEnabled.set({role},s.enabled?1:0);}
  cacheMemory.set(numeric(c.server?.usedMemoryBytes));adapter.set(a.available?1:0);
  snapshotCounter(reconnects,a.reconnects);
  limiter.reset();for(const [policy,values]of Object.entries(r.policies||{}).slice(0,64)){
   if(!/^(?:mobile|admin|socket)[a-z0-9:_-]{0,60}$/.test(policy))continue;
   for(const outcome of ['allowed','blocked429','failClosed503','fallbackAllowed','fallbackBlocked'])limiter.inc({policy,outcome},numeric(values[outcome]));
  }
  collector.set(1);
 };
 function route(req){
  const raw=req.route?.path;
  if(typeof raw!=='string'||raw.length>100||!/^\/[a-zA-Z0-9_/:.*?()-]*$/.test(raw))return 'unmatched';
  const base=PREFIXES.has(req.baseUrl)?req.baseUrl:'';
  if(req.baseUrl&&!base)return 'other';
  const value=(base==='/'?'':base)+raw;
  if(!routeKeys.has(value)&&routeKeys.size>=128)return 'other';routeKeys.add(value);return value;
 }
 function middleware(req,res,next){
  if(req.path?.startsWith('/internal/'))return next();
  const started=process.hrtime.bigint();active.inc();let finished=false;
  const done=()=>{if(finished)return;finished=true;active.dec();
   const method=['GET','POST','PUT','PATCH','DELETE','OPTIONS','HEAD'].includes(req.method)?req.method:'OTHER';
   let template=route(req);const status=String(res.writableFinished?res.statusCode:499);
   const key=method+' '+template+' '+status;if(!series.has(key)&&series.size>=2048)template='other';else series.add(key);
   requests.inc({method,route:template,status});duration.observe({method,route:template},Number(process.hrtime.bigint()-started)/1e9);
   if(Number(status)>=400)failures.inc({class:status[0]+'xx'});
  };res.once('finish',done);res.once('close',done);next();
 }
 const expected=createHash('sha256').update('Bearer '+token).digest();
 let scrape=null;
 async function handler(req,res){
  const supplied=createHash('sha256').update(typeof req.headers.authorization==='string'?req.headers.authorization:'').digest();
  res.setHeader('Cache-Control','no-store');
  if(!timingSafeEqual(expected,supplied))return res.status(404).end();
  try{refresh();if(!scrape)scrape=registry.metrics().finally(()=>{scrape=null;});const body=await scrape;res.setHeader('Content-Type',registry.contentType);res.end(body);}
  catch{res.status(503).end('Metrics temporarily unavailable');}
 }
 function instrumentMongo(mongoClient){
  if(!mongoClient?.on||attachedClients.has(mongoClient))return;attachedClients.add(mongoClient);
  const observe=(e,outcome)=>{const operation=OPERATIONS.has(e.commandName)?e.commandName:'other',seconds=numeric(e.duration)/1000;
   queries.observe({operation,outcome},seconds);if(seconds>=slowQueryMs/1000)slow.inc({operation});};
  mongoClient.on('commandSucceeded',e=>observe(e,'ok'));mongoClient.on('commandFailed',e=>observe(e,'error'));
 }
 function socketEvent(event,outcome='ok'){
  socketEvents.inc({event:SOCKET_EVENTS.has(event)?event:'other',outcome:['ok','error','rate_limited'].includes(outcome)?outcome:'error'});
 }
 return {enabled:true,registry,middleware,handler,instrumentMongo,socketEvent,
  socketConnected:()=>{sockets.inc();socketEvent('connect');},socketDisconnected:()=>{sockets.dec();socketEvent('disconnect');},close:()=>registry.clear()};
}
module.exports={createObservability};
