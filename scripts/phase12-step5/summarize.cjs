const fs=require('node:fs'),path=require('node:path'),readline=require('node:readline');
const out='tmp/phase12-step5';
const pct=(a,p)=>{if(!a.length)return null;const s=[...a].sort((x,y)=>x-y),i=(s.length-1)*p;return s[Math.floor(i)]+(s[Math.ceil(i)]-s[Math.floor(i)])*(i-Math.floor(i));};
const peak=a=>a.length?Math.max(...a):null;
async function lines(file,callback){const stream=readline.createInterface({input:fs.createReadStream(file),crlfDelay:Infinity});for await(const line of stream)if(line.trim())callback(JSON.parse(line));}
async function main(){const results=[],endpoints=[];
 for(const file of fs.readdirSync(out).filter(f=>f.endsWith('-execution.json'))){
  const e=JSON.parse(fs.readFileSync(path.join(out,file))),label=e.label;
  const s=JSON.parse(fs.readFileSync(path.join(out,label+'-summary.json'))),v=k=>s.metrics[k]?.values||{};
  const monitors=[];await lines(path.join(out,label+'-monitor.ndjson'),x=>monitors.push(x));
  const byName=new Map();await lines(path.join(out,label+'-samples.ndjson'),x=>{
   if(x.type==='Point'&&x.metric==='http_req_duration'){
    const name=x.data.tags.name||'unknown';if(!byName.has(name))byName.set(name,[]);byName.get(name).push(x.data.value);
   }
  });
  for(const [name,values]of byName)endpoints.push({label,name,count:values.length,p50Ms:pct(values,.5),p95Ms:pct(values,.95),p99Ms:pct(values,.99)});
  const delta=(kind,key)=>Math.max(0,(monitors.at(-1)?.backends?.[kind]?.db?.cache?.[key]||0)-(monitors[0]?.backends?.[kind]?.db?.cache?.[key]||0));
  const hits=delta('mobile','hits')+delta('website','hits'),misses=delta('mobile','misses')+delta('website','misses');
  const resources={};for(const kind of ['mobile','website']){
   const rows=monitors.map(x=>x.backends?.[kind]).filter(x=>x&&!x.unavailable);
   resources[kind]={rssPeakBytes:peak(rows.map(x=>x.db?.process?.rssBytes||0)),heapPeakBytes:peak(rows.map(x=>x.db?.process?.heapUsedBytes||0)),cpuOneCorePeakPercent:peak(rows.map(x=>x.cpuOneCorePercent||0)),loopDelayMaxMs:peak(rows.map(x=>x.eventLoop?.maxMs||0)),poolConnectionsPeak:peak(rows.map(x=>x.db?.pool?.activeConnections||0)),poolWaitPeakMs:peak(rows.map(x=>x.db?.pool?.maxCheckoutWaitMs||0)),cache:rows.at(-1)?.db?.cache};
  }
  const resource={...resources,hostCpuMaxPercent:peak(monitors.slice(1).map(x=>x.host.cpuPercent)),hostFreeMinBytes:Math.min(...monitors.map(x=>x.host.freeBytes)),mongoConnectionsPeak:peak(monitors.map(x=>x.mongo.connections?.current||0)),mongoResidentMiBPeak:peak(monitors.map(x=>x.mongo.mem?.resident||0)),redisMemoryPeakBytes:peak(monitors.flatMap(x=>Object.values(x.backends||{}).map(b=>b.db?.cache?.server?.usedMemoryBytes||0)))};
  const qualified=e.exitCode===0&&!e.safetyStopped&&!v('rate_limited').count&&!v('dropped_iterations').count&&resource.hostCpuMaxPercent<90;
  results.push({label,scenario:e.scenario,vus:e.vus,requestedDuration:e.duration,start:e.start,end:e.end,configuration:e.configuration,exitCode:e.exitCode,safetyStopped:e.safetyStopped,qualified,requests:v('http_reqs').count||0,rps:v('http_reqs').rate||0,successful:v('successful_requests').count||0,successfulRps:v('successful_requests').rate||0,unexpectedFailureRate:v('unexpected_failure').rate??null,semanticFailureRate:v('semantic_failure').rate??null,rateLimited:v('rate_limited').count||0,droppedIterations:v('dropped_iterations').count||0,acceptedLatency:v('accepted_latency'),coreLatency:v('core_latency'),heavyLatency:v('heavy_latency'),cacheHits:hits,cacheMisses:misses,cacheLookupHitRatio:hits/(hits+misses||1),resources:resource,thresholds:Object.fromEntries(Object.entries(s.metrics).filter(([,m])=>m.thresholds).map(([k,m])=>[k,m.thresholds]))});
 }
 results.sort((a,b)=>a.start.localeCompare(b.start));fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(results,null,2));fs.writeFileSync(path.join(out,'endpoints.json'),JSON.stringify(endpoints,null,2));
 console.log(JSON.stringify(results.map(r=>({label:r.label,qualified:r.qualified,requests:r.requests,rps:r.rps,core95:r.coreLatency['p(95)'],heavy95:r.heavyLatency['p(95)'],hits:r.cacheHits,misses:r.cacheMisses,unexpected:r.unexpectedFailureRate,throttled:r.rateLimited,dropped:r.droppedIterations}))));
}
main().catch(e=>{console.error(e.name+': Step5 summary failed');process.exitCode=1;});
