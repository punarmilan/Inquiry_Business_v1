const fs=require('node:fs'),http=require('node:http'),crypto=require('node:crypto');
const m=require('../../mobile/backend/node_modules/mongoose');const {step4Uri}=require('../phase12-step4/guards.cjs');
const fixture=JSON.parse(fs.readFileSync('tmp/phase12-step4/private/load.json'));
const mode=process.argv[2];if(!['disabled','cold','warm','outage'].includes(mode))throw Error('Explicit mode required');
function hit(port,path,headers,ip){return new Promise((resolve,reject)=>{const start=performance.now();const req=http.get({hostname:'127.0.0.1',port,path,localAddress:ip,headers},res=>{const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>{const body=Buffer.concat(chunks);resolve({status:res.statusCode,ms:performance.now()-start,bytes:body.length,body:body.toString()});});});req.setTimeout(30000,()=>req.destroy(Error('Profile deadline')));req.on('error',reject);});}
const pct=(values,p)=>[...values].sort((a,b)=>a-b)[Math.max(0,Math.ceil(values.length*p)-1)]||0;
async function main(){
 await m.connect(step4Uri(fixture.uri),{autoIndex:false,maxPoolSize:2});const db=m.connection.db,prior=await db.command({profile:-1});
 const result=[];try{await db.command({profile:2,slowms:0});
  const cases=[['runtime',5140,'/ui/runtime?campaignVersion=1'],['cities',5140,'/cities'],['categories',5140,'/categories'],['plans',5140,'/plans'],['banners',5140,'/ads'],['servicesCatalog',5140,'/services/categories?cityId='+fixture.city],['nearby',5140,'/offers/nearby?latitude=18&longitude=73&cityId='+fixture.city+'&paginationMode=cursor'],['business',5140,'/businesses/'+fixture.business],['dashboard',5141,'/dashboard/stats']];
  for(const [index,[name,port,path]]of cases.entries()){
   const rows=[];for(let i=0;i<25;i++){
    const tag='step4_step5_'+crypto.randomBytes(8).toString('hex');
    const r=await hit(port,path,{authorization:'Bearer '+(port===5141?fixture.adminToken:fixture.tokens[1]),'x-step4-profile':tag},`127.8.${['disabled','cold','warm','outage'].indexOf(mode)+1}.${index+2}`);
    if(r.status!==200)throw Error('Profile '+name+' status '+r.status);
    const profile=await db.collection('system.profile').find({$or:[{'command.comment':tag},{'originatingCommand.comment':tag}]}).toArray();
    if(!profile.length)throw Error('Tagged query profiles missing');
    const body=JSON.parse(r.body);if(!body.success)throw Error('Profile response contract');
    rows.push({status:r.status,ms:r.ms,bytes:r.bytes,queries:profile.length,docsExamined:profile.reduce((s,p)=>s+(p.docsExamined||0),0),keysExamined:profile.reduce((s,p)=>s+(p.keysExamined||0),0),namespaces:profile.map(p=>p.ns)});
   }
   result.push({name,first:rows[0],p50Ms:pct(rows.map(r=>r.ms),.5),p95Ms:pct(rows.map(r=>r.ms),.95),p99Ms:pct(rows.map(r=>r.ms),.99),queryCountP50:pct(rows.map(r=>r.queries),.5),docsExaminedP50:pct(rows.map(r=>r.docsExamined),.5),keysExaminedP50:pct(rows.map(r=>r.keysExamined),.5),rows});
   fs.writeFileSync('tmp/phase12-step5/profile-'+(process.env.STEP5_PROFILE_PREFIX||'')+mode+'.json',JSON.stringify(result,null,2));console.log(name+' '+mode+' p95='+result.at(-1).p95Ms.toFixed(2));
  }
 }finally{await db.command({profile:prior.was,slowms:prior.slowms??100,sampleRate:prior.sampleRate??1});await m.disconnect();}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;void m.disconnect();});
