// Lightweight verification against only the disposable Step 10 monitoring stack.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const root=path.resolve(__dirname,'../..'),dir=path.join(root,'tmp/phase12-step10'),results=[];
const password=name=>fs.readFileSync(path.join(dir,'private',name),'utf8').trim();
const promUser=()=>process.env.MONITORING_PROMETHEUS_USER||JSON.parse(fs.readFileSync(path.join(dir,'private/datasources.yml'),'utf8')).datasources[0].basicAuthUser;
const headers=name=>({authorization:'Basic '+Buffer.from((name==='alertmanager-password'?(process.env.MONITORING_ALERTMANAGER_USER||promUser()):name==='grafana-password'?(process.env.MONITORING_GRAFANA_USER||promUser()):promUser())+':'+password(name)).toString('base64')});
async function json(base,url,name){const r=await fetch(base+url,{headers:headers(name),signal:AbortSignal.timeout(5000)});assert.equal(r.status,200,url);return r.json();}
async function check(name,fn){try{await fn();results.push({name,status:'passed'});}catch(e){results.push({name,status:'failed',reason:e.name,...(e.code==='ERR_ASSERTION'?{diagnostic:e.message.slice(0,800)}:{})});}}
async function main(){
 const prom='http://127.0.0.1:9095',grafana='http://127.0.0.1:3005',alert='http://127.0.0.1:9096';
 await check('Prometheus denies anonymous API access',async()=>assert.equal((await fetch(prom+'/api/v1/query?query=up')).status,401));
 await check('Alertmanager denies anonymous API access',async()=>assert.equal((await fetch(alert+'/api/v2/status')).status,401));
 await check('Grafana denies anonymous dashboard API access',async()=>assert.equal((await fetch(grafana+'/api/search')).status,401));
 await check('Seven dashboards actually provisioned',async()=>{const list=await json(grafana,'/api/search?type=dash-db','grafana-password');assert.equal(list.filter(d=>d.uid.startsWith('inquiry-')).length,7);});
 await check('Provisioned dashboard panels match current source definitions',async()=>{for(const file of fs.readdirSync(path.join(root,'monitoring/grafana/dashboards'))){const expected=JSON.parse(fs.readFileSync(path.join(root,'monitoring/grafana/dashboards',file)));const actual=await json(grafana,'/api/dashboards/uid/'+expected.uid,'grafana-password');assert.deepEqual(actual.dashboard.panels.map(p=>p.title),expected.panels.map(p=>p.title));}});
 await check('Grafana authenticated datasource reaches Prometheus',async()=>{const r=await json(grafana,'/api/datasources/uid/inquiry-prometheus/health','grafana-password');assert.equal(r.status,'OK');});
 await check('Configured alert rules actually loaded',async()=>{const expected=JSON.parse(fs.readFileSync(path.join(root,'monitoring/alerts.yml'))).groups.flatMap(g=>g.rules).length;const r=await json(prom,'/api/v1/rules?type=alert','prometheus-password');assert.equal(r.data.groups.flatMap(g=>g.rules).length,expected);});
 await check('Real local disk warning reaches Alertmanager without external receivers',async()=>{const alerts=await json(alert,'/api/v2/alerts','prometheus-password');assert.ok(alerts.some(a=>a.labels.alertname==='DiskCritical'&&a.status.state==='active'));});
 await check('Missing configured backend replicas trigger an alert even with zero discovered targets',async()=>{const r=await json(prom,'/api/v1/query?query='+encodeURIComponent('ALERTS{alertname="MissingReplicas",alertstate="firing"}'),'prometheus-password');assert.equal(r.data.result.length,2,'Actual replica alerts: '+JSON.stringify(r.data.result.map(x=>x.metric)));});
 await check('Private infrastructure exporter successfully scraped',async()=>{const r=await json(prom,'/api/v1/query?query='+encodeURIComponent('up{job="infrastructure"}'),'prometheus-password');assert.equal(r.data.result.length,1);assert.equal(r.data.result[0].value[1],'1');});
 await check('Windows and Docker VM scopes separately exported',async()=>{for(const q of ['inquiry_windows_host_memory_total_bytes','inquiry_docker_vm_memory_total_bytes','inquiry_container_running']){const r=await json(prom,'/api/v1/query?query='+q,'prometheus-password');assert.ok(r.data.result.length>0,q);}});
 await check('Every dashboard PromQL expression accepted by live Prometheus',async()=>{for(const file of fs.readdirSync(path.join(root,'monitoring/grafana/dashboards'))){const d=JSON.parse(fs.readFileSync(path.join(root,'monitoring/grafana/dashboards',file)));for(const panel of d.panels)for(const target of panel.targets)await json(prom,'/api/v1/query?query='+encodeURIComponent(target.expr),'prometheus-password');}});
 fs.writeFileSync(path.join(dir,'monitoring-live-results.json'),JSON.stringify({at:new Date().toISOString(),scope:'Local monitoring only; empty backend series do not verify application behavior',checks:results},null,2));
 console.log(results.map(r=>r.status.toUpperCase()+': '+r.name).join('\n'));if(results.some(r=>r.status==='failed'))process.exitCode=1;
}
main().catch(e=>{console.error('Monitoring verification failed: '+e.name);process.exitCode=1;});
