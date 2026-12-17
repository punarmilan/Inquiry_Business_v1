const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const m=require('../../mobile/backend/node_modules/mongoose');const {step4Uri}=require('../phase12-step4/guards.cjs');
const names={User:'users',Job:'jobs',Transaction:'transactions',Report:'reports',Payout:'payouts',City:'cities',Business:'businesses',Offer:'offers',Subscription:'subscriptions',ServiceBooking:'servicebookings',Worker:'workers',Payment:'payments',ProviderApplication:'providerapplications',OfferTemplate:'offertemplates'};
function models(db){return Object.fromEntries(Object.entries(names).map(([name,collection])=>{const c=db.collection(collection);return[name,{
 aggregate:p=>c.aggregate(p).toArray(),updateMany:(q,u)=>c.updateMany(q,u),exists:q=>c.findOne(q,{projection:{_id:1}}),
 countDocuments:(filter={})=>{const options={};const q={hint(h){options.hint=h;return q;},then(ok,bad){return c.countDocuments(filter,options).then(ok,bad);}};return q;},
 find:filter=>{let projection,sort={},limit=0;const q={select(s){projection=Object.fromEntries(s.split(' ').map(k=>[k,1]));return q;},sort(s){sort=s;return q;},limit(n){limit=n;return q;},then(ok,bad){return c.find(filter,{projection}).sort(sort).limit(limit).toArray().then(ok,bad);}};return q;},
 }];}));}
function controller(file,kind,db,onModels){const mod={exports:{}};const map=models(db),base=path.resolve(kind+'/backend/src');onModels?.(map);
 vm.runInNewContext(fs.readFileSync(file,'utf8'),{module:mod,exports:mod.exports,console,require:name=>{
  if(name.startsWith('../models/'))return map[path.basename(name)];
  if(name==='../config/env')return {platformCommissionRate:.1};
  if(name==='../utils/asyncHandler')return fn=>fn;
  if(name==='../services/cloudinaryService')return {FOLDERS:{},resolveImagesDeep:()=>{throw Error('No uploads allowed');}};
  if(name==='mongoose')return m;
  return require(path.resolve(base,'controllers',name));
 }});return mod.exports;}
async function connect(label){const uri=step4Uri('mongodb://127.0.0.1:27039/inquiryexperts_phase12_step4_4b_'+label.slice(0,10)+'_'+Date.now());await m.connect(uri,{autoIndex:false});try{const db=m.connection.db;for(const name of Object.values(names))await db.createCollection(name);return db;}catch(error){await m.disconnect();throw error;}}
const invoke=async(fn,query={})=>{let value;await fn({query},{json:x=>{value=x;return x;}});return JSON.parse(JSON.stringify(value));};
test('real Mongo financial parity: statuses, null/missing dates, verification fallback and all comparison windows',async()=>{
 const db=await connect('finance');try{
  const old=new Date(Date.now()-40*86400000),recent=new Date(Date.now()-86400000);
  const payments=[{type:'subscription',amount:100,verifiedAt:old,createdAt:old},{type:'service',amount:200,createdAt:old},{type:'service',amount:50,verifiedAt:recent,createdAt:old},{type:'subscription',amount:30,verifiedAt:null,createdAt:old},{type:'subscription',amount:7},{type:'subscription',amount:11,verifiedAt:'invalid-date',createdAt:old},{type:'subscription',amount:999,status:'refunded',createdAt:old},{type:'other',amount:666,createdAt:old},{type:'service',amount:555,status:'pending_verification',createdAt:old}];
  await db.collection('payments').insertMany(payments.map((p,i)=>({orderId:'SYNTHETIC-'+i,status:'verified',...p})));
  await db.collection('transactions').insertMany([{status:'completed',platformCommission:15,date:old},{status:'completed',platformCommission:2,date:recent},{status:'completed',platformCommission:3},{status:'pending',platformCommission:666,date:old}]);
  for(const spec of require('../phase12/index-manifest.cjs').filter(s=>['payments','transactions'].includes(s.collection)))await db.collection(spec.collection).createIndex(spec.key,{...spec.options,name:spec.name});
  const before=controller('tmp/phase12-step4b/before/website/backend/src/controllers/dashboardController.js','website',db);
  const after=controller('website/backend/src/controllers/dashboardController.js','website',db);
  for(const compareDays of [7,30,90]){const a=await invoke(before.getStats,{compareDays}),b=await invoke(after.getStats,{compareDays});assert.deepEqual(b,a);assert.equal(b.stats.totalRevenue,193);assert.equal(b.previous.totalRevenue,compareDays===90?0:165);}
 }finally{await m.disconnect();}
});
test('real Mongo nearby parity: promotion, distance, validity, visibility, search, categories, offsets and complete cursor traversal',async()=>{
 const db=await connect('geo');try{
  const id=()=>new m.Types.ObjectId(),city=id(),disabled=id(),business=id(),rejected=id(),now=new Date(),createdAt=new Date('2026-01-01');
  await db.collection('cities').insertMany([{_id:city,name:'Synthetic City',isActive:true,offersEnabled:true},{_id:disabled,name:'Hidden City',isActive:false,offersEnabled:true}]);
  await db.collection('businesses').insertMany([{_id:business,name:'Verified Synthetic Shop',category:'Shops',isActive:true,verificationStatus:'verified',verificationNote:'PRIVATE_SENTINEL'},{_id:rejected,name:'Rejected',isActive:true,verificationStatus:'rejected'}]);
  const row=i=>({_id:id(),city,business,title:'Synthetic '+i,category:i%2?'Alpha':'Beta',status:'approved',isActive:true,startsAt:new Date(+now-86400000),expiresAt:new Date(+now+86400000),createdAt,isFeatured:i%5===0,featuredUntil:new Date(+now+86400000),priorityRank:i%3,location:{type:'Point',coordinates:[73+i*.0005,18]},cardDesign:{templateId:'synthetic'},internalMemo:'PRIVATE_SENTINEL'});
  const rows=Array.from({length:31},(_,i)=>row(i));await db.collection('offers').insertMany([...rows,{...row(40),city:disabled},{...row(41),business:rejected},{...row(42),expiresAt:new Date(+now-1)},{...row(43),startsAt:new Date(+now+86400000)},{...row(44),status:'pending_review'},{...row(45),isActive:false}]);
  await db.collection('offers').createIndex({location:'2dsphere'},{'2dsphereIndexVersion':3});
  const old=controller('tmp/phase12-step4b/before/mobile/backend/src/controllers/offerController.js','mobile',db);
  const cases=[{}, {cityId:String(city)},{category:'Alpha'},{search:'Synthetic 1'},{search:'Verified Synthetic Shop'},{search:'Missing'},{cityId:String(disabled)},{radiusKm:.2},{page:2},{paginationMode:'cursor'}];
  const base={latitude:18,longitude:73,limit:7};const saved=[];for(const q of cases)saved.push(await invoke(old.nearbyOffers,{...base,...q}));
  const spec=require('../phase12/index-manifest.cjs').find(s=>s.name==='p12b_city_offer_geo');await db.collection('offers').createIndex(spec.key,{...spec.options,name:spec.name});
  const fresh=controller('mobile/backend/src/controllers/offerController.js','mobile',db);
  const view=r=>({ids:r.data.map(x=>x._id),distance:r.data.map(x=>x.distanceMeters),sponsored:r.data.map(x=>x.sponsoredRank),pagination:r.pagination,comingSoon:r.comingSoon});
  for(let i=0;i<cases.length;i++){const r=await invoke(fresh.nearbyOffers,{...base,...cases[i]});assert.deepEqual(view(r),view(saved[i]));assert.equal(JSON.stringify(r).includes('PRIVATE_SENTINEL'),false);}
  const all=[];let cursor;do{const r=await invoke(fresh.nearbyOffers,{...base,paginationMode:'cursor',cursor});all.push(...r.data.map(x=>x._id));cursor=r.pagination.nextCursor;}while(cursor);
  assert.equal(all.length,31);assert.equal(new Set(all).size,31);assert.deepEqual(new Set(all),new Set(rows.map(x=>String(x._id))));
 }finally{await m.disconnect();}
});
test('authoritative migration refuses geospatial-version replacement and preserves the conflicting index',async()=>{
 const db=await connect('geo_version');try{
  const spec=require('../phase12/index-manifest.cjs').find(s=>s.name==='p12b_city_offer_geo');
  await db.collection('offers').createIndex(spec.key,{name:'retained_geo_version_conflict','2dsphereIndexVersion':4});
  const uri=step4Uri('mongodb://127.0.0.1:27039/'+db.databaseName);
  const result=spawnSync(process.execPath,['scripts/phase12/migrate-indexes.cjs',uri,'--apply'],{encoding:'utf8'});
  fs.writeFileSync(path.join(process.env.PHASE12_EVIDENCE_DIR || 'tmp/phase12-step4b','expected-geo-conflict.log'),result.stdout+result.stderr);
  assert.notEqual(result.status,0);
  const indexes=await db.collection('offers').indexes();const retained=indexes.find(x=>x.name==='retained_geo_version_conflict');
  assert.ok(retained);assert.equal(retained['2dsphereIndexVersion'],4);assert.equal(indexes.some(x=>x.name===spec.name),false);
 }finally{await m.disconnect();}
});
test('a later overlapping dashboard request reads financial writes committed before its own start',async()=>{
 const db=await connect('financial_freshness');let release,first;
 try{
  const old=new Date(Date.now()-40*86400000);await db.collection('payments').insertOne({status:'verified',type:'subscription',amount:100,verifiedAt:old,createdAt:old});
  let readReady;const ready=new Promise(r=>{readReady=r;}),gate=new Promise(r=>{release=r;});
  let held=false;const after=controller('website/backend/src/controllers/dashboardController.js','website',db,map=>{
   const aggregate=map.Payment.aggregate;map.Payment.aggregate=async pipeline=>{const rows=await aggregate(pipeline);if(!held){held=true;readReady();await gate;}return rows;};
  });
  first=invoke(after.getStats);
  await Promise.race([ready,first.then(()=>{throw Error('Financial gate was not reached');})]);
  await db.collection('payments').insertOne({status:'verified',type:'subscription',amount:25,verifiedAt:new Date(),createdAt:new Date()});
  let timer;try{
   const second=await Promise.race([invoke(after.getStats),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Financial request incorrectly joined an older in-flight read')),5000);})]);
   assert.equal(second.stats.totalRevenue,125);
  }finally{clearTimeout(timer);}
  release();assert.equal((await first).stats.totalRevenue,100);
 }catch(error){console.error('Financial freshness check error:',error.stack);throw error;}
 finally{release?.();await first?.catch(()=>{});await m.disconnect();}
});
