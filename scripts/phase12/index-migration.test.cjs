const test=require('node:test'),assert=require('node:assert/strict'),child=require('node:child_process');
const mongo=require('../../mobile/backend/node_modules/mongoose');
const run=(uri)=>child.spawnSync(process.execPath,['scripts/phase12/migrate-indexes.cjs',uri,'--apply'],{encoding:'utf8'});
test('authoritative migration is repeatable and refuses conflicting index replacement',async()=>{
 const uri='mongodb://127.0.0.1:27038/inquiryexperts_phase12_migrate_'+Date.now();
 assert.equal(run(uri).status,0);assert.equal(run(uri).status,0);
 await mongo.connect(uri,{autoIndex:false});const indexes=await mongo.connection.collection('offers').indexes();assert.equal(indexes.filter(i=>i.name==='p12_owner_offer_history').length,1);await mongo.disconnect();
 const conflictUri='mongodb://127.0.0.1:27038/inquiryexperts_phase12_conflict_'+Date.now();await mongo.connect(conflictUri,{autoIndex:false});await mongo.connection.collection('offers').createIndex({syntheticConflict:1},{name:'p12_owner_offer_history'});await mongo.disconnect();
 assert.notEqual(run(conflictUri).status,0);
 await mongo.connect(conflictUri,{autoIndex:false});const retained=await mongo.connection.collection('offers').indexes();assert.deepEqual(retained.find(i=>i.name==='p12_owner_offer_history').key,{syntheticConflict:1});await mongo.disconnect();
});
