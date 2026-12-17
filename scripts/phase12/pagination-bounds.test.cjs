const test=require('node:test'),assert=require('node:assert/strict');
const history=require('../../mobile/backend/src/utils/historyPagination');
const catalog=require('../../mobile/backend/src/utils/catalog');
test('history cursors enforce types/order and default/max bounds',()=>{
 assert.equal(history.read({}).limit,20);assert.equal(history.read({limit:999}).limit,100);
 for(const cursor of ['bad','x'.repeat(2049),Buffer.from(JSON.stringify({keys:['createdAt','_id'],values:[['date','bad'],['id','507f1f77bcf86cd799439011']]})).toString('base64url')])assert.throws(()=>history.read({cursor}),e=>e.statusCode===422);
 const paging=history.read({limit:1});const rows=[{_id:'507f1f77bcf86cd799439011',createdAt:new Date('2026-01-01')},{_id:'507f1f77bcf86cd799439010',createdAt:new Date('2026-01-01')}];
 const page=history.result(rows,paging);assert.equal(page.pagination.hasMore,true);assert.equal(String(history.read({cursor:page.pagination.nextCursor}).filter.$and[1].$or[1]._id.$lt),rows[0]._id);
 assert.equal(history.result([],paging).pagination.nextCursor,null);
});
test('whole catalogs have a hard bound and fail explicitly instead of truncating',async()=>{
 const query=rows=>({limit(n){assert.equal(n,501);return Promise.resolve(rows);}});
 assert.equal((await catalog(query(Array.from({length:500},()=>({}))))).length,500);
 await assert.rejects(catalog(query(Array.from({length:501},()=>({})))),e=>e.code==='CATALOG_LIMIT_EXCEEDED');
});
