const {test}=require('node:test'),assert=require('node:assert/strict');
const {readDashboard,catalog}=require('../src/services/monitoringService');
test('seven fixed monitoring dashboards reject arbitrary queries without fetching',async()=>{
 assert.equal(catalog.length,7);let called=false;assert.equal(await readDashboard('__proto__',{config:()=>{called=true;}}),null);assert.equal(called,false);
});
test('monitoring response bounds series/points and never returns credentials or arbitrary labels',async()=>{
 const data=await readDashboard('system',{config:()=>({url:'http://localhost:9095',user:'operator',password:'private-password'}),fetcher:async url=>{assert.equal(url.pathname,'/api/v1/query_range');return new Response(JSON.stringify({status:'success',data:{resultType:'matrix',result:Array.from({length:30},()=>({metric:{service:'mobile-backend',secret:'private-value'},values:Array.from({length:40},(_,i)=>[i,'2'])}))}}));}});
 assert.equal(data.panels.length,5);assert.equal(data.panels[0].series.length,20);assert.equal(data.panels[0].series[0].points.length,31);assert.doesNotMatch(JSON.stringify(data),/private-password|private-value|authorization/);
 const dockerDash=await readDashboard('docker',{config:()=>({url:'http://localhost:9095',user:'operator',password:'private-password'}),fetcher:async()=>new Response(JSON.stringify({status:'success',data:{resultType:'matrix',result:[]}}))});
 assert.equal(dockerDash.panels.length,6);
});
test('monitoring returns MONITORING_DISABLED 503 with no-store when disabled',async()=>{
 const express=require('express'),{createMonitoringRouter}=require('../src/routes/monitoringRoutes');
 const app=express();
 const disabledErr=()=>{const e=Error('secret-disabled-detail');e.code='MONITORING_DISABLED';return e;};
 app.use('/off',createMonitoringRouter({auth:(_q,_s,next)=>next(),read:async()=>{throw disabledErr();},readOverview:async()=>{throw disabledErr();}}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base='http://127.0.0.1:'+server.address().port;
 try{
  for(const p of ['/off/overview','/off/system']){
   const r=await fetch(base+p);assert.equal(r.status,503);assert.equal(r.headers.get('cache-control'),'no-store');
   const body=await r.json();assert.equal(body.error.code,'MONITORING_DISABLED');assert.doesNotMatch(JSON.stringify(body),/secret-disabled-detail/);
  }
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
test('monitoring backend denies missing admin auth and redacts provider failures',async()=>{
 const express=require('express'),{createMonitoringRouter}=require('../src/routes/monitoringRoutes');
 const app=express();app.use('/private',createMonitoringRouter());app.use('/failure',createMonitoringRouter({auth:(_q,_s,next)=>next(),read:async()=>{throw Error('secret-password');}}));app.use((e,_q,s,_next)=>s.status(e.statusCode||500).json({error:'denied'}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base='http://127.0.0.1:'+server.address().port;
 try{assert.equal((await fetch(base+'/private/system')).status,401);const r=await fetch(base+'/failure/system');assert.equal(r.status,503);assert.equal(r.headers.get('cache-control'),'no-store');assert.doesNotMatch(await r.text(),/secret-password/);assert.equal((await fetch(base+'/failure/system?query=arbitrary')).status,400);assert.equal((await fetch(base+'/failure/system?range=99d')).status,400);}finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
test('monitoring router supports allowlisted time ranges and /overview redacts disabled vs healthy states',async()=>{
 const express=require('express'),{createMonitoringRouter}=require('../src/routes/monitoringRoutes');
 const app=express();let capturedRange='';
 app.use('/ok',createMonitoringRouter({
  auth:(_q,_s,next)=>next(),
  read:async(id,{range})=>{capturedRange=range;return {dashboard:id,range,updatedAt:new Date().toISOString(),panels:[]};},
  readOverview:async()=>({updatedAt:new Date().toISOString(),collectorAgeSeconds:5,statuses:{overall:'Warning',host:'Warning',backend:'Healthy',database:'Healthy',redis:'Disabled',socketAdapter:'Disabled'},metrics:{},alerts:{totalRules:22,firingCritical:0,firingWarning:1,alertmanagerConnected:true,active:[],rules:[]}}),
 }));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base='http://127.0.0.1:'+server.address().port;
 try{
  const dash=await fetch(base+'/ok/system?range=1h');assert.equal(dash.status,200);assert.equal(capturedRange,'1h');
  const ov=await fetch(base+'/ok/overview');assert.equal(ov.status,200);const body=await ov.json();
  assert.equal(body.statuses.redis,'Disabled');assert.equal(body.alerts.totalRules,22);
  assert.equal((await fetch(base+'/ok/overview?query=bad')).status,400);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
