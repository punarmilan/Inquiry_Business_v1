const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process');
const root=path.resolve(__dirname,'../..'),base='C:/InquiryExperts-TestWorkspace',run=path.join(base,'step10b-'+Date.now());
for(const p of ['logs','temp','cache','outputs','mongo','k6'])fs.mkdirSync(path.join(run,p),{recursive:true});
const results=[],GiB=1073741824;
function space(){return Object.fromEntries(['C:/','E:/'].map(p=>{const s=fs.statfsSync(p);return[p,s.bavail*s.bsize/GiB];}));}
function save(){fs.writeFileSync(path.join(run,'results.json'),JSON.stringify({run,results},null,2));fs.writeFileSync(path.join(root,'tmp/phase12-step10/step10b-current.json'),JSON.stringify({run,results},null,2));}
const env={...process.env,TEMP:path.join(run,'temp'),TMP:path.join(run,'temp'),npm_config_cache:path.join(run,'cache'),STEP10_TEST_OUTPUT:path.join(run,'logs'),RETAIN_TEST_DATABASES:'true',PHASE8_TEST_MONGO:'mongodb://127.0.0.1:27048',NODE_ENV:'test',MONGO_URI:'mongodb://127.0.0.1:27048/inquiryexperts_phase12_step10b_unused',REDIS_ENABLED:'false',RATE_LIMIT_REDIS_ENABLED:'false',SOCKET_REDIS_ENABLED:'false'};
async function execute(name,exe,args,cwd=root,budgetC=1,budgetE=.1){
 const before=space(),row={name,before,budgetC,budgetE,samples:[]};results.push(row);
 if(before['C:/']<8+budgetC||before['E:/']<2+budgetE){row.status='blocked-storage';save();return false;}
 const log=fs.openSync(path.join(run,'logs',name+'.txt'),'w');let stopped=false;
 const child=spawn(exe,args,{cwd,env,windowsHide:true,stdio:['ignore',log,log]});
 const timer=setInterval(()=>{const s=space();row.samples.push(s);if(s['C:/']<8||s['E:/']<2){stopped=true;child.kill();}},2000);
 const deadline=setTimeout(()=>{stopped=true;child.kill();},180000);
 await new Promise(resolve=>{child.once('error',e=>{row.error=e.code;resolve();});child.once('exit',(code)=>{row.exit=code;resolve();});});clearInterval(timer);clearTimeout(deadline);fs.closeSync(log);row.after=space();row.status=stopped?'stopped-safety':row.exit===0?'passed':'failed';save();console.log(name,row.status);return row.status==='passed';
}
async function main(){
 save();console.log('Evidence workspace:',run);
 let mongo;
 try{
  if(space()['C:/']<10||space()['E:/']<2.1)throw Error('Insufficient initial reserve');
  if(process.argv.includes('--browser')){
   env.INQUIRY_TEST_CACHE_DIR=path.join(run,'cache/vite');env.UI_TEST_OUTPUT=path.join(run,'outputs/browser');env.UI_TEST_URL='http://127.0.0.1:5187/ui/pages/offersHome';
   const fd=fs.openSync(path.join(run,'logs/vite.txt'),'w');const vite=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','5187','--strictPort'],{cwd:path.join(root,'website/admin-frontend'),env,windowsHide:true,stdio:['ignore',fd,fd]});fs.closeSync(fd);
   try{let ready=false;for(let i=0;i<30;i++){try{ready=(await fetch('http://127.0.0.1:5187',{signal:AbortSignal.timeout(500)})).ok;}catch{}if(ready)break;await new Promise(r=>setTimeout(r,300));}if(!ready)throw Error('Isolated Vite readiness failed');await execute('admin-browser',process.execPath,['scripts/visual-editor.e2e.cjs'],path.join(root,'website/admin-frontend'));}
   finally{vite.kill();}return;
  }
  const socketMode=process.argv.includes('--sockets');
  const dataPath=socketMode?process.env.STEP10_SYNTHETIC_DBPATH:path.join(run,'mongo');
  if(!dataPath||!path.resolve(dataPath).startsWith(path.resolve(base)+path.sep))throw Error('Synthetic database path must be explicitly selected inside the C: test workspace');
  mongo=spawn('C:/Program Files/MongoDB/Server/8.3/bin/mongod.exe',['--bind_ip','127.0.0.1','--port',process.argv.includes('--extras')?'27038':(process.argv.includes('--more')||socketMode)?'27039':'27048','--dbpath',dataPath,'--wiredTigerCacheSizeGB','0.25','--logpath',path.join(run,'logs/mongod.log')],{windowsHide:true,stdio:'ignore'});
  await new Promise(r=>setTimeout(r,3000));if(mongo.exitCode!==null)throw Error('Isolated mongod startup failed');
  if(socketMode){
   env.REDIS_ENABLED='true';env.RATE_LIMIT_REDIS_ENABLED='true';env.SOCKET_REDIS_ENABLED='true';
   env.STEP10_REUSE_FIXTURE_CONFIG='true';env.STEP10_TEST_MONGO_DBPATH=dataPath;
   await execute('distributed-rate-limit',process.execPath,['--test','--test-reporter=tap','scripts/phase12-step7/distributed-rate-limit.test.cjs'],root,1,.25);
   await execute('socket-adapter',process.execPath,['--test','--test-reporter=tap','scripts/phase12-step9/socket-adapter.test.cjs'],root,1,.25);
   return;
  }
  if(process.argv.includes('--more')){
   env.PHASE12_EVIDENCE_DIR=path.join(run,'logs');env.STEP3_TEST_RUN_DIR=path.join(run,'pool');env.STEP10_CATALOG_EVIDENCE=path.join(run,'logs/catalog.json');env.STEP10_RUNTIME_EVIDENCE=path.join(run,'logs/runtime.json');
   await execute('controller-integration',process.execPath,['--test','--test-reporter=tap','scripts/phase12-step4b/controllers-integration.test.cjs']);
   await execute('pool-stability',process.execPath,['--test','--test-reporter=tap','scripts/phase12-step3/stability.test.cjs'],root,3,.1);
   await execute('cached-ui-and-catalog',process.execPath,['--test','--test-concurrency=1','--test-reporter=tap','scripts/phase12-step5/cached-dynamic-ui.test.cjs','scripts/phase12-step5/catalog-http.test.cjs']);
   return;
  }
  if(process.argv.includes('--extras')){
   const files=fs.readdirSync(path.join(root,'scripts/phase12')).filter(f=>f.endsWith('.test.cjs')).map(f=>'scripts/phase12/'+f);
   await execute('pagination-integration',process.execPath,['--test','--test-concurrency=1','--test-reporter=tap',...files]);
   await execute('admin-json',process.execPath,['--experimental-strip-types','--test','--test-reporter=tap','tests/offerTemplateJsonTools.test.ts'],path.join(root,'website/admin-frontend'));
   await execute('admin-routes',process.execPath,['scripts/check-routes.mjs'],path.join(root,'website/admin-frontend'));
   return;
  }
  if(process.argv.includes('--cache-only')){
   env.STEP10_CACHE_TEST_URI='mongodb://127.0.0.1:27048/inquiryexperts_phase12_step10b_cache_'+Date.now();env.STEP10_CACHE_EVIDENCE=path.join(run,'logs/cache-fence.json');
   await execute('redis-cache-integration',process.execPath,['--test','--test-reporter=tap','scripts/phase12-step5/cache.test.cjs'],root,2,.1);return;
  }
  await execute('regressions',process.execPath,['scripts/phase12-step10/regression.cjs'],root,2,.1);
  for(const [kind,folder]of [['admin','website/admin-frontend'],['public','website/frontend']]){
   await execute(kind+'-types',process.execPath,['node_modules/typescript/bin/tsc','--project','tsconfig.app.json','--noEmit','--incremental','false'],path.join(root,folder));
   await execute(kind+'-build',process.execPath,['node_modules/vite/bin/vite.js','build','--outDir',path.join(run,'outputs',kind)],path.join(root,folder),2,.2);
  }
  await execute('mobile-types',process.execPath,['mobile/frontend/node_modules/typescript/bin/tsc','--project','mobile/frontend/tsconfig.json','--noEmit','--incremental','false']);
  await execute('public-tests',process.execPath,['node_modules/vitest/vitest.mjs','run','--environment','jsdom'],path.join(root,'website/frontend'));
 }finally{if(mongo&&mongo.exitCode===null){mongo.kill();await new Promise(r=>setTimeout(r,1000));}save();}
}
main().catch(e=>{console.error(e.message);save();process.exitCode=1;});
