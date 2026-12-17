const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
function harness(body,invalidJson=false){
 const additions=[],logs=[],random=[.1,.01];class Metric{constructor(name){this.name=name;}add(value,tags){additions.push({metric:this.name,value,tags});}}
 const fixture={city:'synthetic-city',category:'synthetic-category',business:'synthetic-business',customerTokens:['never-log-token','never-log-token'],customerIds:['synthetic-user','synthetic-user'],businessTokens:[],adminTokens:[]};
 const math=Object.create(Math);math.random=()=>random.shift()??.9;
 const context={http:{request:()=>({status:200,headers:{},timings:{duration:1},json(){if(invalidJson)throw Error('private-response-body');return body;}}),expectedStatuses:()=>{}},Counter:Metric,Rate:Metric,Trend:Metric,check:()=>{},sleep:()=>{},fail:()=>{},execution:{},__ENV:{},__VU:1,open:()=>JSON.stringify(fixture),Math:math,console:{warn:text=>logs.push(JSON.parse(text))}};
 const source=fs.readFileSync('scripts/phase12-step9/workload-step9.js','utf8').replace(/^import .*;\r?\n/gm,'').replace('export default mixed;','').replace(/\bexport /g,'');
 vm.runInNewContext(source+'\nglobalThis.api={mixed,recordSemantic,optionsFor};',context);
 return {...context.api,additions,logs};
}
test('HTTP 200 with disabled runtime remains a semantic failure with endpoint/reason evidence',()=>{
 const h=harness({success:true,enabled:false});h.mixed();const result=h.additions.find(a=>a.metric==='semantic_failure');assert.equal(result.value,true);assert.equal(result.tags.name,'home');assert.equal(result.tags.reason,'runtime_enabled_contract');assert.equal(h.logs.length,1);assert.equal(JSON.stringify(h.logs).includes('never-log-token'),false);
});
test('invalid JSON is recorded as a semantic failure without logging response contents',()=>{
 const h=harness({},true);h.mixed();assert.equal(h.logs[0].reason,'invalid_json');assert.equal(JSON.stringify(h.logs).includes('private-response-body'),false);assert.equal(h.additions.find(a=>a.metric==='semantic_failure').value,true);
});
test('diagnostic output is bounded while every failure and original qualification threshold is retained',()=>{
 const h=harness({});for(let i=0;i<20;i++)h.recordSemantic(false,'home',200,'runtime_enabled_contract');assert.equal(h.logs.length,3);assert.equal(h.additions.filter(a=>a.metric==='semantic_failure').length,20);
 const thresholds=JSON.parse(JSON.stringify(h.optionsFor().thresholds));assert.deepEqual(thresholds,{unexpected_failure:['rate<0.01'],semantic_failure:['rate<0.01'],legitimate_rejection:['rate<0.01'],core_latency:['p(95)<500'],heavy_latency:['p(95)<2000']});
});
