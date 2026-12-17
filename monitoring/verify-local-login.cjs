const fs=require('node:fs'),path=require('node:path');
const dir=path.resolve(__dirname,'../tmp/phase12-step10/private'),input=JSON.parse(fs.readFileSync(path.join(dir,'desired-login.json'),'utf8'));
const headers={authorization:'Basic '+Buffer.from(input.username+':'+input.password).toString('base64')};
async function main(){
 for(const [name,url]of [['Grafana','http://127.0.0.1:3005/api/user'],['Prometheus','http://127.0.0.1:9095/api/v1/query?query=vector(1)'],['Alertmanager','http://127.0.0.1:9096/api/v2/status']]){
  const r=await fetch(url,{headers,signal:AbortSignal.timeout(5000)});if(!r.ok)throw Error(name+' authentication failed ('+r.status+')');
  if(name==='Grafana'){const user=await r.json();if(user.login!==input.username)throw Error('Grafana username mismatch');}
  const denied=await fetch(url,{signal:AbortSignal.timeout(5000)});if(denied.status!==401)throw Error(name+' anonymous access check failed');console.log(name+': requested login verified; anonymous access denied');
 }
 const r=await fetch('http://127.0.0.1:3005/api/datasources/uid/inquiry-prometheus/health',{headers,signal:AbortSignal.timeout(5000)});const b=await r.json();if(!r.ok||b.status!=='OK')throw Error('Datasource health failed');console.log('Grafana to Prometheus datasource: OK');
 require('../website/backend/src/config/env');await require('../website/backend/src/services/monitoringService').readDashboard('system');console.log('Admin monitoring provider: OK');
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
