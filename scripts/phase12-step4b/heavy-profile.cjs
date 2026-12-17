const fs=require('node:fs'),crypto=require('node:crypto');
const m=require('../../mobile/backend/node_modules/mongoose');const {step4Uri,localUrl}=require('../phase12-step4/guards.cjs');
const f=JSON.parse(fs.readFileSync('tmp/phase12-step4/private/load.json'));
const phase=process.env.STEP4B_PHASE||'before';
if(!['before','after'].includes(phase))throw Error('Explicit before/after phase required');
const http=require('node:http');
function hit(port,path,headers){return new Promise((resolve,reject)=>{
 const r=http.get({hostname:'127.0.0.1',localAddress:'127.0.10.2',port,path,headers},res=>{const chunks=[];res.on('data',x=>chunks.push(x));res.on('end',()=>resolve({status:res.statusCode,body:Buffer.concat(chunks).toString()}));});r.setTimeout(30000,()=>r.destroy(Error('Local profile timeout')));r.on('error',reject);
});}
const pct=(a,p)=>a.sort((x,y)=>x-y)[Math.max(0,Math.ceil(a.length*p)-1)];
async function main(){
 await m.connect(step4Uri(f.uri),{autoIndex:false,maxPoolSize:2});const db=m.connection.db;
 const previous=await db.command({profile:-1});
 const output='tmp/phase12-step4b/heavy-profile-'+phase+'.json';
 const samples=process.env.ENDPOINT&&fs.existsSync(output)?JSON.parse(fs.readFileSync(output)).filter(x=>x.name!==process.env.ENDPOINT):[];
 fs.writeFileSync('tmp/phase12-step4b/profile-prior.json',JSON.stringify(previous));
 try{
  await db.command({profile:2,slowms:0});
  for(const [name,port,path]of [['nearby',5140,'/offers/nearby?latitude=18&longitude=73&cityId='+f.city+'&paginationMode=cursor'],['business',5140,'/businesses/'+f.business],['dashboard',5141,'/dashboard/stats'],['runtime',5140,'/ui/runtime?campaignVersion=1'],['runtime304',5140,'/ui/runtime?campaignVersion=1']].filter(row=>process.env.ENDPOINT?row[0]===process.env.ENDPOINT:!row[0].startsWith('runtime'))){
   const rows=[];for(let i=0;i<25;i++){
    const tag='step4_'+name+'_'+crypto.randomBytes(8).toString('hex');
    localUrl('http://127.0.0.1:'+port);
    const before=await fetch(localUrl('http://127.0.0.1:'+port)+'/__internal/metrics',{headers:{authorization:'Bearer '+f.metricsKey}}).then(r=>r.json());
    const start=performance.now();const r=await hit(port,path,{authorization:'Bearer '+(port===5141?f.adminToken:f.tokens[1]),'x-step4-profile':tag,...(name==='runtime304'?{'If-None-Match':JSON.parse(fs.readFileSync('tmp/phase12-step4b/contracts-after.json')).runtime.etag}:{})});const body=r.body;const ms=performance.now()-start;
    const after=await fetch(localUrl('http://127.0.0.1:'+port)+'/__internal/metrics',{headers:{authorization:'Bearer '+f.metricsKey}}).then(r=>r.json());
    if(r.status!==(name==='runtime304'?304:200))throw Error(name+' status '+r.status);
    const p=await db.collection('system.profile').find({$or:[{'command.comment':tag},{'originatingCommand.comment':tag}]}).toArray();
    if(!p.length)throw Error('Missing request-tagged profile records; restart instrumented wrappers');
    rows.push({ms,status:r.status,payloadBytes:Buffer.byteLength(body),queries:p.length,docsExamined:p.reduce((a,x)=>a+(x.docsExamined||0),0),keysExamined:p.reduce((a,x)=>a+(x.keysExamined||0),0),queryMillis:p.reduce((a,x)=>a+(x.millis||0),0),missingDocsExamined:p.filter(x=>typeof x.docsExamined!=='number').length,before,after});
   }
   samples.push({name,count:rows.length,p50Ms:pct(rows.map(x=>x.ms),.5),p95Ms:pct(rows.map(x=>x.ms),.95),p99Ms:pct(rows.map(x=>x.ms),.99),sequentialRps:rows.length/(rows.reduce((a,x)=>a+x.ms,0)/1000),queryCountP50:pct(rows.map(x=>x.queries),.5),docsExaminedP50:pct(rows.map(x=>x.docsExamined),.5),keysExaminedP50:pct(rows.map(x=>x.keysExamined),.5),rows});
   fs.writeFileSync('tmp/phase12-step4b/heavy-profile-'+phase+'.json',JSON.stringify(samples,null,2));console.log(name+' p95='+samples.at(-1).p95Ms.toFixed(1)+' ms');
  }
 }finally{await db.command({profile:previous.was,slowms:previous.slowms ?? 100,sampleRate:previous.sampleRate ?? 1});}
}
main().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>m.disconnect());
