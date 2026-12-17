// Import only curated numerical benchmark summaries, never fixture identities or tokens.
const fs=require('node:fs'),path=require('node:path'),root=path.resolve(__dirname,'..');
const rows=JSON.parse(fs.readFileSync(path.join(root,'tmp/phase12-step9/load-results.json'),'utf8'));
if(!Array.isArray(rows)||rows.length>64)throw Error('Historical import must be bounded');
const curated=rows.map(row=>{
 if(!/^step9-[a-z0-9-]{1,64}$/.test(row.label)||!Number.isFinite(row.successfulRps)||!Number.isFinite(row.coreP95Ms)||typeof row.qualified!=='boolean')throw Error('Unexpected historical benchmark contract');
 return {run:row.label,source:'step9_native',successfulRps:row.successfulRps,coreP95Seconds:row.coreP95Ms/1000,reportedQualified:Number(row.qualified)};
});
const lines=[];for(const row of curated){const label=`{run="${row.run}",source="${row.source}"}`;lines.push(`inquiry_historical_benchmark_successful_rps${label} ${row.successfulRps}`,`inquiry_historical_benchmark_core_p95_seconds${label} ${row.coreP95Seconds}`,`inquiry_historical_benchmark_qualified${label} ${row.reportedQualified}`);}
const base=path.join(root,'tmp/phase12-step10');fs.writeFileSync(path.join(base,'runtime/textfile/historical.prom'),lines.join('\n')+'\n');fs.writeFileSync(path.join(base,'historical-import.json'),JSON.stringify({importedAt:new Date().toISOString(),historicalOnly:true,rows:curated},null,2));console.log('Imported '+curated.length+' historical summaries; none represents current capacity');
