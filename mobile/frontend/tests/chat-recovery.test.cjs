const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript');
const moduleValue={exports:{}};
vm.runInNewContext(ts.transpileModule(fs.readFileSync(require.resolve('../src/utils/chatRecovery.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{module:moduleValue,exports:moduleValue.exports,Map,Set,Error});
const {recoverChatMessages}=moduleValue.exports;
test('reconnect catches up across cursor pages and deduplicates repeated broadcasts',async()=>{
 const cursors=[];const pages=[{data:[{_id:'3'},{_id:'4'}],pagination:{hasMore:true,nextCursor:'older'}},{data:[{_id:'2'},{_id:'3'}],pagination:{hasMore:true,nextCursor:'oldest'}}];
 const rows=await recoverChatMessages(new Set(['2']),async cursor=>{cursors.push(cursor);return pages.shift();},new AbortController().signal);
 assert.deepEqual(cursors,[undefined,'older']);assert.deepEqual(Array.from(rows,r=>r._id),['3','4','2']);
});
test('repeated cursors fail visibly rather than loop or claim complete recovery',async()=>{
 await assert.rejects(recoverChatMessages(new Set(['old']),async()=>({data:[{_id:'new'}],pagination:{hasMore:true,nextCursor:'same'}}),new AbortController().signal),/recover chat history/);
});
test('unmount or thread change cancellation discards an in-flight result',async()=>{
 const controller=new AbortController();const rows=await recoverChatMessages(new Set(['old']),async()=>{controller.abort();return {data:[{_id:'new'}],pagination:{hasMore:false,nextCursor:null}};},controller.signal);assert.equal(rows.length,0);
});
test('recovery has a finite page budget and reports truncation',async()=>{
 let calls=0;await assert.rejects(recoverChatMessages(new Set(['old']),async()=>({data:[{_id:String(++calls)}],pagination:{hasMore:true,nextCursor:String(calls)}}),new AbortController().signal),/recovery limit/);assert.equal(calls,50);
});
test('empty local history only fetches the newest bounded page',async()=>{
 let calls=0;const rows=await recoverChatMessages(new Set(),async()=>{calls++;return {data:[{_id:'new'}],pagination:{hasMore:true,nextCursor:'older'}};},new AbortController().signal);assert.equal(calls,1);assert.equal(rows.length,1);
});
