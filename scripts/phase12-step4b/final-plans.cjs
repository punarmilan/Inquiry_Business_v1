const fs=require('node:fs'),m=require('../../mobile/backend/node_modules/mongoose');const {step4Uri}=require('../phase12-step4/guards.cjs');
const f=JSON.parse(fs.readFileSync('tmp/phase12-step4/private/load.json'));
function indexes(value){const out=new Set();function walk(v){if(!v||typeof v!=='object')return;if(v.indexName)out.add(v.indexName);for(const x of Object.values(v))if(typeof x==='object')walk(x);}walk(value);return [...out];}
function summary(explain){const cursor=explain.stages?.[0]?.$geoNearCursor||explain.stages?.[0]?.$cursor||explain;return {documents:cursor.executionStats?.totalDocsExamined,keys:cursor.executionStats?.totalKeysExamined,milliseconds:cursor.executionStats?.executionTimeMillis,indexes:indexes(cursor.queryPlanner?.winningPlan),lookups:explain.stages?.filter(s=>s.$lookup).map(s=>({collection:s.$lookup.from,documents:s.totalDocsExamined,keys:s.totalKeysExamined}))};}
async function main(){await m.connect(step4Uri(f.uri),{autoIndex:false});const db=m.connection.db,out={};
 const geoTag='step4_nearby_finalplan_'+Date.now(),dashTag='step4_dashboard_finalplan_'+Date.now();
 const previous=await db.command({profile:-1});
 try{await db.command({profile:2,slowms:0});
  for(const [port,url,tag,token]of [[5140,'/offers/nearby?latitude=18&longitude=73&cityId='+f.city+'&paginationMode=cursor',geoTag,f.tokens[1]],[5141,'/dashboard/stats',dashTag,f.adminToken]]){
   const r=await fetch('http://127.0.0.1:'+port+url,{headers:{authorization:'Bearer '+token,'x-step4-profile':tag}});await r.text();if(r.status!==200)throw Error('Local explain request failed');
  }
 }finally{await db.command({profile:previous.was,slowms:previous.slowms??100,sampleRate:previous.sampleRate??1});}
 const geo=await db.collection('system.profile').findOne({'command.aggregate':'offers','command.comment':geoTag});
 if(!geo)throw Error('Fresh nearby profiler command missing');
 const x=await db.collection('offers').aggregate(geo.command.pipeline).explain('executionStats');fs.writeFileSync('tmp/phase12-step4b/explain-final-nearby.json',JSON.stringify(x,null,2));out.nearby=summary(x);
 const business=await db.collection('offers').find({business:new m.Types.ObjectId(f.business),status:'approved',isActive:true,startsAt:{$lte:new Date()},expiresAt:{$gte:new Date()}}).sort({isFeatured:-1,priorityRank:-1,createdAt:-1,_id:-1}).limit(21).explain('executionStats');out.business=summary(business);fs.writeFileSync('tmp/phase12-step4b/explain-final-business.json',JSON.stringify(business,null,2));
 const queries=await db.collection('system.profile').find({'command.comment':dashTag}).toArray();out.dashboardQueries=queries.map(q=>({collection:q.command.aggregate||q.command.find,docs:q.docsExamined,keys:q.keysExamined,ms:q.millis}));
 for(const name of ['payments','transactions']){const p=queries.find(q=>q.command.aggregate===name);const plan=await db.collection(name).aggregate(p.command.pipeline).explain('executionStats');out[name]=summary(plan);fs.writeFileSync('tmp/phase12-step4b/explain-final-'+name+'.json',JSON.stringify(plan,null,2));}
 out.addedIndexes=[];for(const name of ['offers','payments','transactions','workers']){const stats=await db.command({collStats:name});for(const index of await db.collection(name).indexes())if(index.name.startsWith('p12b_'))out.addedIndexes.push({collection:name,name:index.name,key:index.key,version:index['2dsphereIndexVersion'],bytes:stats.indexSizes[index.name]});}
 fs.writeFileSync('tmp/phase12-step4b/final-plan-summary.json',JSON.stringify(out,null,2));console.log(JSON.stringify({nearby:out.nearby,business:out.business,payments:out.payments,transactions:out.transactions,addedIndexes:out.addedIndexes.length}));}
main().catch(e=>{console.error(e.name+': '+e.message);process.exitCode=1}).finally(()=>m.disconnect());
