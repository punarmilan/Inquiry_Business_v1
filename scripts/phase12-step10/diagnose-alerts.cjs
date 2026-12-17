const fs=require('node:fs'),promUser=process.env.MONITORING_PROMETHEUS_USER||JSON.parse(fs.readFileSync('tmp/phase12-step10/private/datasources.yml','utf8')).datasources[0].basicAuthUser,auth='Basic '+Buffer.from(promUser+':'+fs.readFileSync('tmp/phase12-step10/private/prometheus-password','utf8').trim()).toString('base64');
async function get(path){return (await fetch('http://127.0.0.1:9095'+path,{headers:{authorization:auth},signal:AbortSignal.timeout(3000)})).json();}
(async()=>{
 const rules=await get('/api/v1/rules?type=alert'),rule=rules.data.groups.flatMap(g=>g.rules).find(r=>r.name==='MissingReplicas');
 console.log(JSON.stringify({name:rule.name,state:rule.state,health:rule.health,lastError:rule.lastError,query:rule.query}));
 for(const query of ['inquiry_expected_replicas',rule.query,'ALERTS{alertname="MissingReplicas"}']){const r=await get('/api/v1/query?query='+encodeURIComponent(query));console.log(JSON.stringify({query,status:r.status,error:r.error,results:r.data?.result}));}
})().catch(e=>{console.error(e.name);process.exitCode=1;});
