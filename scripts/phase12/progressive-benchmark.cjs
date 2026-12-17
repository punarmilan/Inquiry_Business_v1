// Local-only progressive query and real HTTP measurements. Never reads an application URI.
process.env.NODE_ENV = 'test';
process.env.DISABLE_RATE_LIMIT = 'true';
const fs=require('fs'),http=require('http'),assert=require('node:assert/strict');
const mongoose=require('../../mobile/backend/node_modules/mongoose');
const {validateUri}=require('./migrate-indexes.cjs');
const jwt=require('../../mobile/backend/node_modules/jsonwebtoken');
const env=require('../../mobile/backend/src/config/env');
const manifest=require('./index-manifest.cjs');
const median=a=>[...a].sort((a,b)=>a-b)[Math.floor(a.length/2)];
async function main(){
 const results=[];
 for(const size of [1000,10000,30000,100000]){
  const dbName='inquiryexperts_phase12_b_'+size+'_'+Date.now();
  await mongoose.connect(validateUri('mongodb://127.0.0.1:27038/'+dbName),{autoIndex:false,serverSelectionTimeoutMS:3000});
  const db=mongoose.connection.db,id=()=>new mongoose.Types.ObjectId();
  const owner=id(),other=id(),city=id(),category=id(),business=id(),chat=id();
  await db.collection('users').insertMany([{_id:owner,phone:'+919000000001',name:'Synthetic Owner',isActive:true,isBlocked:false,savedOffers:[]},{_id:other,phone:'+919000000002',name:'Synthetic Other',isActive:true,isBlocked:false}]);
  await db.collection('cities').insertOne({_id:city,name:'Synthetic City',isActive:true,offersEnabled:true,servicesEnabled:true});
  await db.collection('businesses').insertOne({_id:business,owner,city,name:'Synthetic Business',isActive:true,verificationStatus:'verified'});
  await db.collection('servicecategories').insertOne({_id:category,name:'Synthetic Category',isActive:true});
  await db.collection('chats').insertOne({_id:chat,poster:owner,applicant:other,contextType:'job',booking:null});
  const specs=[
   {collection:'businesses',filter:{owner},sort:{createdAt:-1,_id:-1},url:'/businesses/mine'},
   {collection:'subscriptions',filter:{owner},sort:{createdAt:-1,_id:-1},url:'/subscriptions/mine'},
   {collection:'chats',filter:{$or:[{poster:owner},{applicant:owner}]},sort:{lastMessageAt:-1,_id:-1},url:'/chats?paginationMode=cursor'},
   {collection:'offers',filter:{owner,isActive:true},sort:{createdAt:-1,_id:-1},url:'/offers/mine'},
   {collection:'payments',filter:{user:owner},sort:{createdAt:-1,_id:-1},url:'/payments/mine'},
   {collection:'servicebookings',filter:{customer:owner},sort:{createdAt:-1,_id:-1},url:'/services/bookings?paginationMode=cursor'},
   {collection:'messages',filter:{chat},sort:{createdAt:-1,_id:-1},url:'/chats/'+chat+'/messages?paginationMode=cursor'},
   {collection:'notifications',filter:{user:owner},sort:{createdAt:-1,_id:-1},url:'/notifications?paginationMode=cursor'},
   {collection:'wallettransactions',filter:{user:owner},sort:{createdAt:-1,_id:-1},url:'/users/wallet/transactions?paginationMode=cursor'},
   {collection:'workers',filter:{city,isActive:true,verificationStatus:'verified',categories:category},sort:{availability:1,ratingAverage:-1,completedBookings:-1,name:1,_id:1},url:'/services/providers?cityId='+city+'&categoryId='+category+'&locality=Central'},
  ];
  for(const spec of specs){for(let start=0;start<size;start+=2000){const rows=Array.from({length:Math.min(2000,size-start)},(_,j)=>{const i=start+j;return {_id:id(),poster:i%3===0?owner:other,applicant:other,lastMessageAt:new Date(1700000000000+Math.floor(i/3)),contextType:'job',booking:null,owner:i%3===0?owner:other,user:i%3===0?owner:other,customer:i%3===0?owner:other,chat:i%3===0?chat:id(),city,categories:[category],category,business,isActive:true,verificationStatus:'verified',status:'approved',startsAt:new Date('2020-01-01'),expiresAt:new Date('2030-01-01'),availability:'available',ratingAverage:i%5,completedBookings:i%9,name:'Synthetic '+String(i).padStart(7,'0'),serviceAreas:i%2?[' Central ']:[],createdAt:new Date(1700000000000+Math.floor(i/3)),read:false,title:'Synthetic item',text:'Synthetic message',amount:100,currency:'INR',orderId:'SYN-'+i,bookingNumber:'SYN-'+i};});await db.collection(spec.collection).insertMany(rows);}}
  const app=require('../../mobile/backend/src/app');const server=http.createServer(app);await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port;
  const token=jwt.sign({sub:String(owner),type:'access'},env.jwtAccessSecret,{expiresIn:'10m'});
  async function measure(spec){
   const c=db.collection(spec.collection);const plan=await c.find(spec.filter).sort(spec.sort).limit(20).explain('executionStats');
   const samples=[];let bytes=0;const memoryBefore=process.memoryUsage();
   for(let k=0;k<5;k++){const t=performance.now();const res=await fetch(base+spec.url,{headers:{Authorization:'Bearer '+token}});const text=await res.text();assert.equal(res.status,200,text.slice(0,200));bytes=Buffer.byteLength(text);const body=JSON.parse(text);assert.ok(body.data.length<=20);samples.push(performance.now()-t);}
   const memoryAfter=process.memoryUsage();return {docsExamined:plan.executionStats.totalDocsExamined,keysExamined:plan.executionStats.totalKeysExamined,executionTimeMillis:plan.executionStats.executionTimeMillis,winningPlan:plan.queryPlanner.winningPlan,httpSamplesMs:samples,httpMedianMs:median(samples),payloadBytes:bytes,memoryBefore,memoryAfter};
  }
  const before={};for(const spec of specs)before[spec.collection]=await measure(spec);
  for(const ix of manifest)await db.collection(ix.collection).createIndex(ix.key,{name:ix.name});
  const after={};for(const spec of specs)after[spec.collection]=await measure(spec);
  results.push({size,database:dbName,before,after});
  await new Promise(r=>server.close(r));await mongoose.disconnect();
  fs.writeFileSync('tmp/phase12b-performance.json',JSON.stringify(results,null,2));
  console.log('Measured '+size+' records per collection');
 }
}
main().catch(e=>{console.error(e.stack);process.exitCode=1}).finally(()=>mongoose.disconnect());
