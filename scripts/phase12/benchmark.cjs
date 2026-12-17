const fs = require('fs');
const mongoose = require('../../mobile/backend/node_modules/mongoose');
const manifest = require('./index-manifest.cjs');
const { validateUri } = require('./migrate-indexes.cjs');
async function main() {
  // Unique database per execution. Data retained; no records or indexes deleted.
  const uri = 'mongodb://127.0.0.1:27038/inquiryexperts_phase12_bench_' + Date.now();
  await mongoose.connect(validateUri(uri), { autoIndex: false, serverSelectionTimeoutMS: 3000 });
  const c = mongoose.connection.collection('offers');
  const owner = new mongoose.Types.ObjectId();
  const rows = Array.from({length:30000}, (_,i)=>({_id:new mongoose.Types.ObjectId(),owner:i%3===0?owner:new mongoose.Types.ObjectId(),isActive:true,createdAt:new Date(1700000000000+i),title:'Synthetic '+i}));
  await c.insertMany(rows);
  const filter={owner,isActive:true}, sort={createdAt:-1,_id:-1};
  const measure=async(skip,limit)=>{const samples=[];let exp;for(let i=0;i<5;i++){const start=performance.now();exp=await c.find(filter).sort(sort).skip(skip).limit(limit).explain('executionStats');samples.push(performance.now()-start);}return {wallMs:samples,executionTimeMillis:exp.executionStats.executionTimeMillis,docsExamined:exp.executionStats.totalDocsExamined,keysExamined:exp.executionStats.totalKeysExamined,nReturned:exp.executionStats.nReturned,plan:exp.queryPlanner.winningPlan};};
  const before=await measure(0,0);
  const boundedBefore=await measure(0,20);
  const spec=manifest[0];await c.createIndex(spec.key,{name:spec.name});
  const after=await measure(0,20);
  const offset=await measure(8000,20);
  const anchor=await c.find(filter).sort(sort).skip(7999).limit(1).next();
  const cursorFilter={$and:[filter,{$or:[{createdAt:{$lt:anchor.createdAt}},{createdAt:anchor.createdAt,_id:{$lt:anchor._id}}]}]};
  const cursor=await c.find(cursorFilter).sort(sort).limit(20).explain('executionStats');
  fs.writeFileSync('tmp/phase12-performance.json',JSON.stringify({database:mongoose.connection.name,syntheticRecords:rows.length,before,boundedBefore,after,offset,cursor:cursor.executionStats},null,2));
  console.log(JSON.stringify({before,boundedBefore,after,offset,cursor:cursor.executionStats}));
}
main().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>mongoose.disconnect());
