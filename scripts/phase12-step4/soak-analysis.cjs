const fs=require('node:fs'),readline=require('node:readline');
const prefix='tmp/phase12-step4/soak-5-30m';
const pct=(a,p)=>{const s=[...a].sort((x,y)=>x-y);return s[Math.max(0,Math.ceil(s.length*p)-1)]||0;};
const range=a=>({min:Math.min(...a),median:pct(a,.5),max:Math.max(...a)});
async function main(){
 const execution=JSON.parse(fs.readFileSync(prefix+'-execution.json'));
 const snapshots=fs.readFileSync(prefix+'-monitor.ndjson','utf8').trim().split('\n').map(JSON.parse);
 const start=Date.parse(execution.start),bins=Array.from({length:6},(_,i)=>({minutes:(i*5)+'–'+((i+1)*5),samples:[],requests:0,unexpected:0,limited:0,core:[],heavy:[]}));
 for(const sample of snapshots){const index=Math.floor((Date.parse(sample.at)-start)/300000);if(index>=0&&index<6)bins[index].samples.push(sample);}
 for await(const line of readline.createInterface({input:fs.createReadStream(prefix+'-samples.ndjson'),crlfDelay:Infinity})){
  const row=JSON.parse(line);if(row.type!=='Point'||row.metric!=='http_req_duration')continue;
  const index=Math.floor((Date.parse(row.data.time)-start)/300000);if(index<0||index>=6)continue;const bin=bins[index];bin.requests++;
  const status=Number(row.data.tags.status);if(status===429)bin.limited++;else if(![200,201,304].includes(status))bin.unexpected++;
  if([200,201,304].includes(status))bin[row.data.tags.kind==='heavy'?'heavy':'core'].push(row.data.value);
 }
 const out=bins.map(bin=>({minutes:bin.minutes,monitorSamples:bin.samples.length,requests:bin.requests,unexpected:bin.unexpected,rateLimited:bin.limited,coreP95Ms:pct(bin.core,.95),heavyP95Ms:pct(bin.heavy,.95),services:Object.fromEntries(['mobile','website'].map(name=>{
  const values=bin.samples.map(s=>s.backends[name]).filter(s=>s?.db);
  return [name,{rssMiB:range(values.map(s=>s.db.process.rssBytes/2**20)),heapMiB:range(values.map(s=>s.db.process.heapUsedBytes/2**20)),openConnections:range(values.map(s=>s.db.pool.activeConnections)),peakActiveRequests:Math.max(...values.map(s=>s.http.active))}];
 }))}));
 fs.writeFileSync('tmp/phase12-step4/soak-analysis.json',JSON.stringify(out,null,2));console.log('Wrote six five-minute soak windows');
}
main().catch(e=>{console.error(e.name+': soak analysis failed');process.exitCode=1});
