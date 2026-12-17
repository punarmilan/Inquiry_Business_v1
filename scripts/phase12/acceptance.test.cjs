const test=require('node:test'),assert=require('node:assert/strict');
const mongoose=require('../../mobile/backend/node_modules/mongoose');
const {read,result}=require('../../mobile/backend/src/utils/cursorPagination');
const {validateUri}=require('./migrate-indexes.cjs');
test('isolated Mongo cursor traverses equal timestamps without duplicates and preserves owner scope',async()=>{
 await mongoose.connect(validateUri('mongodb://127.0.0.1:27038/inquiryexperts_phase12_accept_'+Date.now()),{autoIndex:false,serverSelectionTimeoutMS:3000});
 try {
 const c=mongoose.connection.collection('offers'),owner=new mongoose.Types.ObjectId(),other=new mongoose.Types.ObjectId();
 await c.insertMany(Array.from({length:65},(_,i)=>({owner:i<60?owner:other,isActive:true,createdAt:new Date('2026-01-01')})));
 const ids=[];let cursor;
 do {const p=read({cursor,limit:7});const rows=await c.find({$and:[{owner,isActive:true},p.filter]}).sort({createdAt:-1,_id:-1}).limit(p.limit+1).toArray();const response=result(rows,p.limit);assert.ok(response.data.length<=7);ids.push(...response.data.map(r=>String(r._id)));cursor=response.pagination.nextCursor;}while(cursor);
 assert.equal(ids.length,60);assert.equal(new Set(ids).size,60);
 }finally{await mongoose.disconnect();}
});
test('migration refuses remote, credentialed and ordinary local databases',()=>{
 for(const uri of ['mongodb://example.com/inquiryexperts_phase12_test','mongodb://127.0.0.1/inquiryexperts','mongodb://u:p@127.0.0.1/inquiryexperts_phase12_test'])assert.throws(()=>validateUri(uri));
});
