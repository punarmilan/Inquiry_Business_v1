const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {discoverBackends,mergeLocalDevBackends}=require('../../monitoring/discovery.cjs');
const network='inquiryexperts-monitoring';
const row=(service,n,ip)=>({Config:{Labels:{'com.docker.compose.service':service,'com.docker.compose.container-number':String(n)}},NetworkSettings:{Networks:{[network]:{IPAddress:ip}}}});
test('discovery finds one, two, three mobile replicas and two website replicas independently',()=>{
 for(const count of [1,2,3]){const rows=[...Array.from({length:count},(_,i)=>row('mobile-backend',i+1,'172.20.0.'+(i+2))),row('website-backend',1,'172.20.0.8'),row('website-backend',2,'172.20.0.9'),row('gateway',1,'172.20.0.10')];
  const targets=discoverBackends(rows,network);assert.equal(targets.length,count+2);assert.equal(new Set(targets.map(t=>t.targets[0])).size,count+2);assert.ok(targets.every(t=>!t.targets[0].endsWith(':80')));
 }
});
test('restart keeps replica identity, retains down target, then updates changed container IP',()=>{
 const known=new Map();const initial=discoverBackends([row('mobile-backend',1,'172.20.0.2')],network,known)[0];
 const stopped=discoverBackends([row('mobile-backend',1,'')],network,known)[0];assert.deepEqual(stopped,initial);
 const restarted=discoverBackends([row('mobile-backend',1,'172.20.0.22')],network,known)[0];assert.deepEqual(restarted.labels,initial.labels);assert.equal(restarted.targets[0],'172.20.0.22:5000');
});
test('discovery ignores unknown services, foreign networks, invalid addresses and unbounded replica labels',()=>{
 const rows=[row('customer-sensitive-label',1,'172.20.0.2'),row('mobile-backend',10000,'172.20.0.3'),row('mobile-backend',0,'172.20.0.4'),row('website-backend',1,'invalid')];assert.deepEqual(discoverBackends(rows,network),[]);assert.deepEqual(discoverBackends([row('mobile-backend',1,'172.20.0.2')],'foreign'),[]);
});
test('scrapes use direct file discovery with private bearer token and no load-balanced endpoint',()=>{
 const p=JSON.parse(fs.readFileSync('monitoring/prometheus.yml'));const b=p.scrape_configs.find(x=>x.job_name==='backends');assert.equal(b.metrics_path,'/internal/metrics');assert.ok(b.file_sd_configs.length);assert.equal(b.static_configs,undefined);assert.equal(b.authorization.credentials_file,'/run/secrets/metrics-token');
});
test('dashboards have unique IDs, valid panels and explicitly label historical data',()=>{
 const ids=new Set();for(const file of fs.readdirSync('monitoring/grafana/dashboards')){const d=JSON.parse(fs.readFileSync('monitoring/grafana/dashboards/'+file));assert.ok(!ids.has(d.uid));ids.add(d.uid);assert.ok(d.panels.length>=8);for(const p of d.panels){assert.equal(p.datasource.uid,'inquiry-prometheus');assert.equal(p.gridPos.w,12);for(const t of p.targets)if(t.expr.includes('inquiry_historical_'))assert.match(p.title,/HISTORICAL/);}}assert.equal(ids.size,7);
});
test('monitoring profile keeps loopback UIs and omits privileged or Docker socket mounts',()=>{
 const text=fs.readFileSync('docker-compose.monitoring.yml','utf8');assert.equal((text.match(/profiles: \[monitoring\]/g)||[]).length,4);for(const port of ['9095:9090','3005:3000','9096:9093'])assert.ok(text.includes('127.0.0.1:'+port));assert.doesNotMatch(text,/privileged:\s*true|docker\.sock|dockerDesktopLinuxEngine/);assert.match(text,/internal: true/);assert.match(text,/--storage.tsdb.retention.size/);
});
test('both installed telemetry copies match the authoritative source',()=>{
 const original=fs.readFileSync('packages/cache-core/observability.cjs');for(const backend of ['mobile','website'])assert.ok(original.equals(fs.readFileSync(backend+'/backend/node_modules/@inquiryexperts/cache-core/observability.cjs')));
});
test('staleness rules also alert when collectors have never produced a sample',()=>{
 const rules=JSON.parse(fs.readFileSync('monitoring/alerts.yml')).groups.flatMap(g=>g.rules);for(const name of ['MonitoringCollectorStale','ReplicaDiscoveryStale'])assert.match(rules.find(r=>r.alert===name).expr,/absent\(/);assert.match(rules.find(r=>r.alert==='MissingReplicas').expr,/0 \* inquiry_expected_replicas/);
});
test('public gateway denies both internal diagnostic prefixes for both API hosts',()=>{
 const text=fs.readFileSync('nginx/nginx.conf','utf8');for(const prefix of ['/internal/','/__internal/'])assert.equal(text.split('location ^~ '+prefix+' { return 404; }').length-1,2);
});
test('mergeLocalDevBackends prevents duplicate scraping when Compose containers already run',()=>{
 const docker=[{targets:['172.20.0.2:5000'],labels:{service:'mobile-backend',instance:'mobile-backend-1',platform:'linux_container'}}];
 const merged=mergeLocalDevBackends(docker,[{service:'mobile-backend',port:5000},{service:'website-backend',port:5001}]);
 assert.equal(merged.length,2);
 assert.equal(merged.some(t=>t.labels.instance==='mobile-backend-dev'),false);
 assert.equal(merged.find(t=>t.labels.service==='website-backend')?.targets[0],'host.docker.internal:5001');
});
