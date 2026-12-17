const fs=require('node:fs'),path=require('node:path'),net=require('node:net');
const {spawn}=require('node:child_process');
const root=path.resolve(__dirname,'../..'),dir=path.join(root,'tmp/phase12-step4');
const commands=[];
async function run(name,command,args,cwd=root){
 const log=fs.openSync(path.join(dir,name+'.log'),'w');
 const child=spawn(command,args,{cwd,windowsHide:true,stdio:['ignore',log,log],env:{...process.env}});
 const code=await new Promise((r,j)=>{child.once('exit',r);child.once('error',j);});fs.closeSync(log);
 commands.push({name,exitCode:code});fs.writeFileSync(path.join(dir,'finish-commands.json'),JSON.stringify(commands,null,2));console.log(name+' exit='+code);return code;
}
const listening=port=>new Promise(r=>{const s=net.connect({host:'127.0.0.1',port});s.once('connect',()=>{s.destroy();r(true);});s.once('error',()=>r(false));});
async function main(){
 while(!fs.existsSync(path.join(dir,'soak-5-30m-execution.json')))await new Promise(r=>setTimeout(r,5000));
 console.log('Soak manifest exists; beginning sequential post-soak work');
 await run('remaining',process.execPath,['scripts/phase12-step4/remaining.cjs']);
 await run('preflight-post-soak',process.execPath,['scripts/phase12-step4/preflight.cjs']);
 await run('financial-check',process.execPath,['scripts/phase12-step4/financial-snapshot.cjs','after']);
 if(!await listening(27038)){
  const executable='C:\\Program Files\\MongoDB\\Server\\8.3\\bin\\mongod.exe';
  const child=spawn(executable,['--dbpath',path.join(root,'tmp/phase12-mongo'),'--logpath',path.join(root,'tmp/phase12-mongo/mongo.log'),'--logappend','--port','27038','--bind_ip','127.0.0.1','--wiredTigerCacheSizeGB','0.25'],{windowsHide:true,stdio:'ignore'});child.unref();
  fs.writeFileSync(path.join(dir,'pagination-mongo-process.json'),JSON.stringify({pid:child.pid,ownedByStep4:true,port:27038}));
  const deadline=Date.now()+20000;while(!await listening(27038)){if(Date.now()>deadline)throw Error('Pagination Mongo startup failed');await new Promise(r=>setTimeout(r,250));}
 }
 if(!await listening(5187))throw Error('Local admin Vite prerequisite absent; start it explicitly before browser regression');
 await run('regression-runner',process.execPath,['scripts/phase12-step4/regression.cjs']);
 await run('compose-validation','docker',['compose','-f','docker-compose.yml','config','--quiet']);
 await run('summarize',process.execPath,['scripts/phase12-step4/summarize.cjs']);
 await run('raw-analysis',process.execPath,['scripts/phase12-step4/analyze-raw.cjs']);
 await run('soak-analysis',process.execPath,['scripts/phase12-step4/soak-analysis.cjs']);
 console.log('Post-soak commands completed; review actual results before report generation');
}
main().catch(e=>{console.error(e.name+': '+e.message);process.exitCode=1});
