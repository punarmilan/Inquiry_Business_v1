const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {createSingleFlight}=require('./singleFlight-candidate.cjs');
test('retained rejected candidate shares overlapping work but retains no completed result',async()=>{
 const run=createSingleFlight();let calls=0,resolve;
 const first=run(7,()=>{calls++;return new Promise(r=>{resolve=r;});});
 const second=run(7,()=>{throw Error('duplicate work');});assert.equal(first,second);
 await Promise.resolve();assert.equal(calls,1);resolve({total:101});assert.deepEqual(await first,{total:101});
 assert.deepEqual(await run(7,()=>{calls++;return {total:102};}),{total:102});assert.equal(calls,2);
});
test('different comparison windows never share results and rejection permits a fresh read',async()=>{
 const run=createSingleFlight();assert.deepEqual(await Promise.all([run(7,()=>7),run(30,()=>30)]),[7,30]);
 await assert.rejects(run(90,()=>{throw Error('synthetic failure');}),/synthetic failure/);
 assert.equal(await run(90,()=>91),91);
});
test('read contracts preserve ordering, cursor boundaries, totals, financial values and runtime ETags',()=>{
 const before=JSON.parse(fs.readFileSync('tmp/phase12-step4b/contracts-before.json')),after=JSON.parse(fs.readFileSync('tmp/phase12-step4b/contracts-after.json'));
 for(const name of Object.keys(before))assert.equal(after[name].status,before[name].status,name);
 const pick=rows=>rows.map(x=>Object.fromEntries(['_id','owner','business','city','title','category','offerPrice','originalPrice','imageUrls','cardDesign','startsAt','expiresAt','isFeatured','featuredUntil','priorityRank','distanceKm','distanceMeters','sponsoredRank'].map(k=>[k,x[k]])));
 for(const name of ['nearby','nearbyNext','empty']){
  assert.deepEqual(pick(after[name].body.data),pick(before[name].body.data));assert.deepEqual(after[name].body.pagination,before[name].body.pagination);assert.equal(after[name].body.comingSoon,before[name].body.comingSoon);
  assert.ok(!JSON.stringify(after[name]).includes('internalMemo'));assert.ok(!JSON.stringify(after[name]).includes('verificationNote'));
 }
 assert.equal(new Set([...after.nearby.body.data,...after.nearbyNext.body.data].map(x=>x._id)).size,40);
 for(const name of ['business','businessNext'])assert.deepEqual(after[name].body,before[name].body);
 assert.deepEqual(after.dashboard.body,before.dashboard.body);
 assert.equal(after.runtime.etag,before.runtime.etag);assert.equal(after.runtime304.status,304);assert.equal(after.runtime.body.campaign.identifier,'synthetic-active');
});
