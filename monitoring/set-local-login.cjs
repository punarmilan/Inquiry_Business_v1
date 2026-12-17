// Local credential rotation. Input is an ignored private file; never print credentials.
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),dir=path.join(root,'tmp/phase12-step10/private'),docker='E:/Docker/resources/bin/docker.exe';
const desired=JSON.parse(fs.readFileSync(path.join(dir,'desired-login.json'),'utf8'));
if(typeof desired.username!=='string'||!/^[-a-zA-Z0-9@._+]{1,200}$/.test(desired.username)||typeof desired.password!=='string'||desired.password.length<8||/[\r\n]/.test(desired.password))throw Error('Invalid local login input');
const auth=(user,password)=>({authorization:'Basic '+Buffer.from(user+':'+password).toString('base64')});
let stage='initialization';
async function main(){
 const identities=require('./local-identities.cjs')();
 stage='Grafana account identification';
 const actual=JSON.parse(execFileSync(docker,['run','--rm','--network','none','--read-only','--mount','type=volume,source=inquiryexperts-step10_monitoring-grafana,target=/data,readonly','--entrypoint','node','inquiryexperts-step9-mobile:local','-e',"const {DatabaseSync}=require('node:sqlite');const d=new DatabaseSync('/data/grafana.db',{readOnly:true});console.log(JSON.stringify(d.prepare('SELECT id,login FROM user WHERE id=1').get()));d.close()"],{encoding:'utf8',timeout:15000,windowsHide:true,stdio:['ignore','pipe','pipe']}));
 if(actual?.id!==1||!actual.login)throw Error('Local Grafana administrator not found');
 stage='Grafana password reset';
 execFileSync(docker,['exec','-i','inquiryexperts-step10-grafana-1','grafana','cli','--homepath','/usr/share/grafana','--config','/etc/grafana/grafana.ini','--configOverrides','cfg:default.paths.data=/var/lib/grafana','admin','reset-admin-password','--password-from-stdin'],{input:desired.password,timeout:30000,windowsHide:true,stdio:['pipe','pipe','pipe']});
 stage='Grafana account authentication';let headers;for(const user of [actual.login]){
  const candidate=auth(user,desired.password);const response=await fetch('http://127.0.0.1:3005/api/user',{headers:candidate,signal:AbortSignal.timeout(3000)});
  if(response.ok){headers=candidate;break;}
 }
 if(!headers)throw Error('Could not identify reset local Grafana account');
 stage='Grafana profile update';const update=await fetch('http://127.0.0.1:3005/api/user',{method:'PUT',headers:{...headers,'content-type':'application/json'},body:JSON.stringify({login:desired.username,email:desired.username,name:'Monitoring Administrator'}),signal:AbortSignal.timeout(3000)});
 if(!update.ok)throw Error('Local Grafana account update failed');
 const bcrypt=require('../mobile/backend/node_modules/bcryptjs');
 for(const name of ['prometheus-password','alertmanager-password','grafana-password'])fs.writeFileSync(path.join(dir,name),desired.password);
 for(const name of ['prometheus-web.yml','alertmanager-web.yml'])fs.writeFileSync(path.join(dir,name),JSON.stringify({basic_auth_users:{[desired.username]:await bcrypt.hash(desired.password,10)}}));
 const datasource=JSON.parse(fs.readFileSync(path.join(dir,'datasources.yml'),'utf8'));for(const row of datasource.datasources){row.basicAuthUser=desired.username;row.secureJsonData={...row.secureJsonData,basicAuthPassword:desired.password};}fs.writeFileSync(path.join(dir,'datasources.yml'),JSON.stringify(datasource));
 let env=fs.readFileSync(path.join(dir,'monitoring.env'),'utf8');for(const kind of ['PROMETHEUS','ALERTMANAGER','GRAFANA']){const key='MONITORING_'+kind+'_USER';env=env.replace(new RegExp('^'+key+'=.*$','m'),key+'='+desired.username);if(!env.includes(key+'='))env+='\n'+key+'='+desired.username+'\n';}fs.writeFileSync(path.join(dir,'monitoring.env'),env);
 const configFile=path.join(root,'monitoring/prometheus.yml'),config=JSON.parse(fs.readFileSync(configFile,'utf8'));for(const job of config.scrape_configs)if(job.basic_auth)job.basic_auth.username=desired.username;for(const receiver of config.alerting.alertmanagers)if(receiver.basic_auth)receiver.basic_auth.username=desired.username;fs.writeFileSync(configFile,JSON.stringify(config,null,2)+'\n');
 console.log('Local accounts and private datasource credentials updated; no credentials printed');
}
main().catch(()=>{console.error('Local login update failed at '+stage+'; no credentials printed');process.exitCode=1;});
