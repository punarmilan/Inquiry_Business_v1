const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');process.chdir(root);
const dir='tmp/phase12-step10/private',runtime='tmp/phase12-step10/runtime';fs.mkdirSync(dir,{recursive:true});fs.mkdirSync(runtime+'/targets',{recursive:true});fs.mkdirSync(runtime+'/textfile',{recursive:true});fs.writeFileSync('tmp/phase12-step10/.gitignore','private/\n');
function secret(name){const p=dir+'/'+name;if(!fs.existsSync(p))fs.writeFileSync(p,crypto.randomBytes(32).toString('hex'));return fs.readFileSync(p,'utf8').trim();}
async function main(){
 const identities=require('./local-identities.cjs')();
 const token=secret('metrics-token'),prom=secret('prometheus-password'),alertPass=secret('alertmanager-password');secret('grafana-password');
 const promUser=process.env.MONITORING_PROMETHEUS_USER||identities.MONITORING_PROMETHEUS_USER||'monitoring-prom';
 const alertUser=process.env.MONITORING_ALERTMANAGER_USER||identities.MONITORING_ALERTMANAGER_USER||'monitoring-alert';
 const grafUser=process.env.MONITORING_GRAFANA_USER||identities.MONITORING_GRAFANA_USER||'monitoring-grafana';
 if(!fs.existsSync(dir+'/redis-password'))fs.copyFileSync('tmp/phase12-step5/private/redis-password',dir+'/redis-password');
 const bcrypt=require('../mobile/backend/node_modules/bcryptjs');
 fs.writeFileSync(dir+'/prometheus-web.yml',JSON.stringify({basic_auth_users:{[promUser]:await bcrypt.hash(prom,10)}}));
 fs.writeFileSync(dir+'/alertmanager-web.yml',JSON.stringify({basic_auth_users:{[alertUser]:await bcrypt.hash(alertPass,10)}}));
 fs.writeFileSync(dir+'/datasources.yml',JSON.stringify({apiVersion:1,datasources:[{name:'InquiryExperts Prometheus',uid:'inquiry-prometheus',type:'prometheus',access:'proxy',url:'http://prometheus:9090',isDefault:true,basicAuth:true,basicAuthUser:promUser,secureJsonData:{basicAuthPassword:prom},jsonData:{httpMethod:'POST',timeInterval:'10s'}}]}));
 const docker='E:/Docker/resources/bin/docker.exe';const image=execFileSync(docker,['image','inspect','inquiryexperts-step9-mobile:local','--format','{{.Id}}'],{encoding:'utf8',timeout:10000,windowsHide:true}).trim();
 if(!/^sha256:[a-f0-9]{64}$/.test(image))throw Error('A verified local Node runtime image is required');
 fs.writeFileSync(dir+'/monitoring.env',`MONITORING_COLLECTOR_IMAGE=${image}\nMONITORING_METRICS_TOKEN=${token}\nMONITORING_ENABLED=true\nMONITORING_PROMETHEUS_USER=${promUser}\nMONITORING_ALERTMANAGER_USER=${alertUser}\nMONITORING_GRAFANA_USER=${grafUser}\nPROMETHEUS_RETENTION=3d\nPROMETHEUS_RETENTION_SIZE=512MB\n`);
 if(!fs.existsSync(runtime+'/targets/backends.json'))fs.writeFileSync(runtime+'/targets/backends.json','[]\n');
 const fixture=JSON.parse(fs.readFileSync('tmp/phase12-step4/private/fixture.json'));
 require('../scripts/phase12-step4/guards.cjs').step4Uri(fixture.uri);
 const config={project:'inquiryexperts-step10',network:'inquiryexperts-monitoring',mongoUri:fixture.uri,expected:{'mobile-backend':1,'website-backend':1},pollMs:5000};
 fs.writeFileSync(dir+'/host-agent.json',JSON.stringify(config,null,2));
 console.log('Generated separate private monitoring credentials and pinned local collector runtime; no credentials printed');
}
main().catch(e=>{console.error(e.name+': monitoring setup failed');process.exitCode=1;});
