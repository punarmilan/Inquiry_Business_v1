const fs=require('node:fs'),path=require('node:path'),readline=require('node:readline');
const dir='tmp/phase12-step4b';
const pct=(arr,p)=>{const a=[...arr].sort((x,y)=>x-y);return a[Math.max(0,Math.ceil(a.length*p)-1)]||0;};
async function main(){const out={};for(const file of fs.readdirSync(dir).filter(x=>x.endsWith('-samples.ndjson'))){
 const endpoints={};
 for await(const line of readline.createInterface({input:fs.createReadStream(path.join(dir,file)),crlfDelay:Infinity})){
  const row=JSON.parse(line);if(row.type!=='Point'||row.metric!=='http_req_duration')continue;
  const name=row.data.tags.name, status=Number(row.data.tags.status);if(!endpoints[name])endpoints[name]={count:0,statuses:{},accepted:[],failure:[]};const e=endpoints[name];e.count++;e.statuses[status]=(e.statuses[status]||0)+1;([200,201,304].includes(status)?e.accepted:e.failure).push(row.data.value);
 }
 out[file.replace('-samples.ndjson','')]=Object.fromEntries(Object.entries(endpoints).map(([name,e])=>[name,{count:e.count,statuses:e.statuses,acceptedSamples:e.accepted.length,p50Ms:pct(e.accepted,.5),p95Ms:pct(e.accepted,.95),p99Ms:pct(e.accepted,.99)}]));
 }fs.writeFileSync(path.join(dir,'endpoints.json'),JSON.stringify(out,null,2));console.log('Endpoint metrics extracted from '+Object.keys(out).length+' raw runs');}
main().catch(e=>{console.error(e.name+': raw analysis failed');process.exitCode=1});
