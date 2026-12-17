const fs=require('node:fs'),path=require('node:path');
const directory='tmp/phase12-step4b';const rows=[];
for(const file of fs.readdirSync(directory).filter(f=>f.endsWith('-execution.json'))){
 const execution=JSON.parse(fs.readFileSync(path.join(directory,file))),label=execution.label;
 const summaryFile=path.join(directory,label+'-summary.json');if(!fs.existsSync(summaryFile))continue;
 const s=JSON.parse(fs.readFileSync(summaryFile));
 const snapshots=fs.readFileSync(path.join(directory,label+'-monitor.ndjson'),'utf8').trim().split('\n').filter(Boolean).map(x=>JSON.parse(x));
 const max=fn=>Math.max(0,...snapshots.map(fn));
 const metrics=Object.fromEntries(Object.entries(s.metrics).map(([k,v])=>[k,v.values]));
 const backends={};for(const name of ['mobile','website']){
  const values=snapshots.map(x=>x.backends[name]).filter(x=>x?.db);
  const first=values[0],last=values.at(-1);
  const peak=fn=>Math.max(0,...values.map(fn));
  backends[name]={peakCpuOneCorePercent:peak(x=>x.cpuOneCorePercent),peakRssBytes:peak(x=>x.db.process.rssBytes),firstRssBytes:first?.db.process.rssBytes,lastRssBytes:last?.db.process.rssBytes,firstHeapBytes:first?.db.process.heapUsedBytes,lastHeapBytes:last?.db.process.heapUsedBytes,peakActiveRequests:peak(x=>x.http.active),peakConnections:peak(x=>x.db.pool.activeConnections),lastConnections:last?.db.pool.activeConnections,peakCheckedOut:peak(x=>x.db.pool.checkedOutConnections),peakWaitQueue:peak(x=>x.db.pool.waitQueueDepth),maxCumulativeCheckoutWaitMs:last?.db.pool.maxCheckoutWaitMs,checkoutWaitMsDelta:(last?.db.pool.checkoutWaitMsTotal||0)-(first?.db.pool.checkoutWaitMsTotal||0),checkoutsDelta:(last?.db.pool.checkoutsTotal||0)-(first?.db.pool.checkoutsTotal||0),checkoutFailuresDelta:(last?.db.pool.checkoutFailuresTotal||0)-(first?.db.pool.checkoutFailuresTotal||0),waitTimeoutsDelta:(last?.db.pool.waitQueueTimeoutsTotal||0)-(first?.db.pool.waitQueueTimeoutsTotal||0),operationTimeoutsDelta:(last?.db.pool.operationTimeoutsTotal||0)-(first?.db.pool.operationTimeoutsTotal||0),peakEventLoopP99Ms:peak(x=>x.eventLoop.p99Ms),unavailableSamples:snapshots.filter(x=>x.backends[name]?.unavailable).length};
 }
 const first=snapshots[0],last=snapshots.at(-1),seconds=(Date.parse(last.at)-Date.parse(first.at))/1000;
 let generatorPeakCpuOneCorePercent=0;
 for(let i=1;i<snapshots.length;i++){const a=snapshots[i-1],b=snapshots[i];if(Number.isFinite(a.generator.cpuSeconds)&&Number.isFinite(b.generator.cpuSeconds))generatorPeakCpuOneCorePercent=Math.max(generatorPeakCpuOneCorePercent,(b.generator.cpuSeconds-a.generator.cpuSeconds)/((Date.parse(b.at)-Date.parse(a.at))/1000)*100);}
 rows.push({...execution,metrics,thresholds:Object.fromEntries(Object.entries(s.metrics).filter(([,v])=>v.thresholds).map(([k,v])=>[k,v.thresholds])),generatorPeakCpuOneCorePercent,peakHostCpuPercent:max(x=>x.host.cpuPercent),minFreeHostBytes:Math.min(...snapshots.map(x=>x.host.freeBytes)),peakMongoResidentMiB:max(x=>x.mongo.mem?.resident||0),peakMongoConnections:max(x=>x.mongo.connections?.current||0),mongoOperationsPerSecond:Object.fromEntries(Object.keys(last.mongo.opcounters||{}).map(k=>[k,(last.mongo.opcounters[k]-first.mongo.opcounters[k])/seconds])),backends});
}
fs.writeFileSync(path.join(directory,'results.json'),JSON.stringify(rows,null,2));
for(const row of rows)console.log(JSON.stringify({label:row.label,exit:row.exitCode,requests:row.metrics.http_reqs?.count,rps:row.metrics.http_reqs?.rate,coreP95:row.metrics.core_latency?.['p(95)'],heavyP95:row.metrics.heavy_latency?.['p(95)'],unexpectedFailure:row.metrics.unexpected_failure?.rate,limited:row.metrics.rate_limited?.count||0}));
