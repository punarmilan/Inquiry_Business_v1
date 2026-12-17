const fs=require('node:fs'),readline=require('node:readline');
const out='tmp/phase12-step5';
const percentile=(a,p)=>{if(!a.length)return null;const s=[...a].sort((x,y)=>x-y),i=(s.length-1)*p;return s[Math.floor(i)]+(s[Math.ceil(i)]-s[Math.floor(i)])*(i-Math.floor(i));};
async function each(file,fn){const r=readline.createInterface({input:fs.createReadStream(file),crlfDelay:Infinity});for await(const line of r)if(line.trim())fn(JSON.parse(line));}
async function main(){
 const results=[];
 for(const file of fs.readdirSync(out).filter(f=>f.endsWith('-execution.json'))){
  const execution=JSON.parse(fs.readFileSync(out+'/'+file));if(execution.scenario!=='soak')continue;
  const started=Date.parse(execution.start),buckets=Array.from({length:7},(_,i)=>({minutes:i<6?`${i*5}-${(i+1)*5}`:'drain',requests:0,successful:0,unexpected:0,throttled:0,core:[],heavy:[],mobileRss:[],websiteRss:[],redisMemory:[],mongoConnections:[]}));
  const index=time=>Math.min(6,Math.max(0,Math.floor((Date.parse(time)-started)/300000)));
  await each(out+'/'+execution.label+'-samples.ndjson',row=>{
   if(row.type!=='Point')return;const b=buckets[index(row.data.time)],value=row.data.value;
   if(row.metric==='http_reqs')b.requests+=value;
   if(row.metric==='successful_requests')b.successful+=value;
   if(row.metric==='unexpected_failure')b.unexpected+=value;
   if(row.metric==='rate_limited')b.throttled+=value;
   if(row.metric==='core_latency')b.core.push(value);
   if(row.metric==='heavy_latency')b.heavy.push(value);
  });
  await each(out+'/'+execution.label+'-monitor.ndjson',row=>{
   const b=buckets[index(row.at)];
   for(const kind of ['mobile','website']){
    const rss=row.backends?.[kind]?.db?.process?.rssBytes;if(rss)b[kind+'Rss'].push(rss);
    const memory=row.backends?.[kind]?.db?.cache?.server?.usedMemoryBytes;if(memory)b.redisMemory.push(memory);
   }
   if(row.mongo.connections?.current)b.mongoConnections.push(row.mongo.connections.current);
  });
  const rows=buckets.map(b=>({minutes:b.minutes,requests:b.requests,successful:b.successful,unexpected:b.unexpected,throttled:b.throttled,coreP95Ms:percentile(b.core,.95),heavyP95Ms:percentile(b.heavy,.95),mobileRssMedianBytes:percentile(b.mobileRss,.5),websiteRssMedianBytes:percentile(b.websiteRss,.5),redisMemoryMaxBytes:b.redisMemory.length?Math.max(...b.redisMemory):null,mongoConnectionsMax:b.mongoConnections.length?Math.max(...b.mongoConnections):null}));
  results.push({label:execution.label,start:execution.start,end:execution.end,rows});
 }
 fs.writeFileSync(out+'/soak-analysis.json',JSON.stringify(results,null,2));console.log(JSON.stringify(results));
}
main().catch(e=>{console.error(e.name+': soak analysis failed');process.exitCode=1;});
