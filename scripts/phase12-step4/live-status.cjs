// Read-only progress summary. Does not scrape or add API traffic.
const fs=require('node:fs');
const label=process.argv[2]||'soak-5-30m';if(!/^[a-zA-Z0-9_-]+$/.test(label))throw Error('Invalid label');
const snapshots=fs.readFileSync('tmp/phase12-step4/'+label+'-monitor.ndjson','utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
const first=snapshots[0],last=snapshots.at(-1),services={};
for(const name of ['mobile','website']){
 const f=first.backends[name],l=last.backends[name];if(!f?.db||!l?.db){services[name]={unavailable:true};continue;}
 const status={};for(const [route,row]of Object.entries(l.http.routes))for(const[code,n]of Object.entries(row.statuses))status[code]=(status[code]||0)+n-(f.http.routes[route]?.statuses[code]||0);
 services[name]={requests:l.http.total-f.http.total,statuses:status,rssMiB:l.db.process.rssBytes/2**20,heapMiB:l.db.process.heapUsedBytes/2**20,connections:l.db.pool.activeConnections,checkedOut:l.db.pool.checkedOutConnections,queue:l.db.pool.waitQueueDepth,checkoutFailures:l.db.pool.checkoutFailuresTotal-f.db.pool.checkoutFailuresTotal,operationTimeouts:l.db.pool.operationTimeoutsTotal-f.db.pool.operationTimeoutsTotal,waitTimeouts:l.db.pool.waitQueueTimeoutsTotal-f.db.pool.waitQueueTimeoutsTotal,eventLoopP99Ms:l.eventLoop.p99Ms};
}
console.log(JSON.stringify({elapsedMinutes:(Date.parse(last.at)-Date.parse(first.at))/60000,samples:snapshots.length,hostCpuPercent:last.host.cpuPercent,freeGiB:last.host.freeBytes/2**30,services}));
