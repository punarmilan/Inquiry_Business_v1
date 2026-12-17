// Local-only control: never starts the application's production service definitions.
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),docker='E:/Docker/resources/bin/docker.exe';
const action=process.argv[2]||'validate';if(!['validate','start','stop','status'].includes(action))throw Error('Use validate, start, stop or status');
const disk=fs.statfsSync(root);if(action==='start'&&disk.bavail*disk.bsize<600*1048576)throw Error('Monitoring startup blocked: less than 600 MiB workspace disk free');
const env={...process.env,MOBILE_OTP_PEPPER:'synthetic-local-validation-only-'.repeat(3),MONGO_URI:'mongodb://127.0.0.1:27039/inquiryexperts_phase12_step4_monitoring_unused',MOBILE_JWT_ACCESS_SECRET:'synthetic-validation-only-'.repeat(3),MOBILE_JWT_REFRESH_SECRET:'synthetic-validation-only-'.repeat(3),WEB_JWT_ACCESS_SECRET:'synthetic-validation-only-'.repeat(3),WEB_JWT_REFRESH_SECRET:'synthetic-validation-only-'.repeat(3)};
const args=['compose','--project-name','inquiryexperts-step10','--env-file','tmp/phase12-step10/private/monitoring.env','-f','docker-compose.yml','-f','docker-compose.monitoring.yml','--profile','monitoring'];
const services=['prometheus','grafana','alertmanager','metrics-collector'];
args.push(...({validate:['config','--quiet'],start:['up','--detach','--no-deps','--no-build','--pull','never',...services],stop:['stop',...services],status:['ps','--all','--format','{{.Service}} {{.State}} {{.Health}}',...services]}[action]));
const result=spawnSync(docker,args,{cwd:root,env,windowsHide:true,stdio:'inherit',timeout:60000});if(result.error)throw result.error;process.exitCode=result.status||0;
