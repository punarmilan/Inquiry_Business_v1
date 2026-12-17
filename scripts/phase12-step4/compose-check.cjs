// Interpolation/schema check only. Never runs Compose up or contacts the daemon.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');const {spawnSync}=require('node:child_process');
const text=fs.readFileSync('docker-compose.yml','utf8');
const names=[...new Set([...text.matchAll(/\$\{([A-Z0-9_]+):\?/g)].map(m=>m[1]))];
const folder=path.resolve('tmp/phase12-step4/private');fs.mkdirSync(path.join(folder,'docker-config'),{recursive:true});
const envfile=path.join(folder,'compose-synthetic.env');fs.writeFileSync(envfile,names.map(name=>name+'='+crypto.randomBytes(32).toString('hex')).join('\n'));
const log=fs.openSync('tmp/phase12-step4/compose-synthetic-validation.log','w');
const r=spawnSync('docker',['--config',path.join(folder,'docker-config'),'compose','--env-file',envfile,'-f','docker-compose.yml','config','--quiet'],{windowsHide:true,stdio:['ignore',log,log]});fs.closeSync(log);
fs.writeFileSync('tmp/phase12-step4/compose-synthetic-validation.json',JSON.stringify({exitCode:r.status,requiredVariableNames:names,syntheticInterpolationOnly:true,daemonStarted:false,deployed:false},null,2));console.log('Synthetic-only Compose schema validation exit='+r.status);process.exitCode=r.status||0;
