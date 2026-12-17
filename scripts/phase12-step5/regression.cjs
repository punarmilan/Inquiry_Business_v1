// Run after measured load stages, so regression CPU/DB traffic does not contaminate them.
const fs=require('node:fs'),path=require('node:path');const {spawn}=require('node:child_process');
const root=path.resolve(__dirname,'../..'),out=process.env.STEP5_REGRESSION_OUTPUT||'tmp/phase12-step5/regression';
if(!/^tmp\/phase12-step5\/regression(?:-final)?$/.test(out))throw Error('Local regression artifact directory required');
fs.mkdirSync(out,{recursive:true});
const node=process.execPath;
const files=(dir,pattern)=>fs.readdirSync(dir).filter(n=>pattern.test(n)).map(n=>path.join(dir,n));
const suites=[
 ['step5-cache',root,node,['--test','--test-reporter=tap','--test-concurrency=1','scripts/phase12-step5/cache.test.cjs','scripts/phase12-step5/cached-dynamic-ui.test.cjs','scripts/phase12-step5/catalog-http.test.cjs']],
 ['step4b-optimization',root,node,['--test','--test-reporter=tap','--test-concurrency=2','scripts/phase12-step4b/optimization.test.cjs','scripts/phase12-step4b/controllers-integration.test.cjs']],
 ['mobile-backend',root,node,['--test','--test-reporter=tap','--test-concurrency=2',...files('mobile/backend/tests',/\.test\.js$/)]],
 ['website-backend',root,node,['--test','--test-reporter=tap','--test-concurrency=2',...files('website/backend/tests',/\.test\.js$/)]],
 ['pagination',root,node,['--test','--test-reporter=tap','--test-concurrency=2',...files('scripts/phase12',/\.test\.cjs$/)]],
 ['optimization',root,node,['--test','--test-reporter=tap','--test-concurrency=2','scripts/phase12-step2/optimization.test.cjs']],
 ['pool-stability',root,node,['--test','--test-reporter=tap','--test-concurrency=2','scripts/phase12-step3/stability.test.cjs']],
 ['frontend-transport',root,node,['--test','--test-reporter=tap','--test-concurrency=2','scripts/phase12-step2/frontend.test.cjs']],
 ['monitor',root,node,['--test','--test-reporter=tap','--test-concurrency=2','scripts/phase12-step4/monitor.test.cjs']],
 ['mobile-frontend',root,node,['--test','--test-reporter=tap','--test-concurrency=2',...files('mobile/frontend/tests',/\.test\.cjs$/)]],
 ['mobile-types',path.join(root,'mobile/frontend'),node,['node_modules/typescript/bin/tsc','--noEmit']],
 ['admin-ui',path.join(root,'website/admin-frontend'),node,['--test','--test-reporter=tap','--test-concurrency=2','scripts/dynamic-ui.test.cjs']],
 ['admin-json',path.join(root,'website/admin-frontend'),node,['--experimental-strip-types','--test','--test-reporter=tap','tests/offerTemplateJsonTools.test.ts']],
 ['admin-build',path.join(root,'website/admin-frontend'),node,['node_modules/typescript/bin/tsc','-b']],
 ['admin-vite',path.join(root,'website/admin-frontend'),node,['node_modules/vite/bin/vite.js','build']],
 ['admin-routes',path.join(root,'website/admin-frontend'),node,['scripts/check-routes.mjs']],
 ['admin-lint',path.join(root,'website/admin-frontend'),node,['node_modules/oxlint/bin/oxlint']],
 ['public-tests',path.join(root,'website/frontend'),node,['node_modules/vitest/vitest.mjs','run','--environment','jsdom']],
 ['public-types',path.join(root,'website/frontend'),node,['node_modules/typescript/bin/tsc','-b']],
 ['public-build',path.join(root,'website/frontend'),node,['node_modules/vite/bin/vite.js','build']],
 ['admin-browser',path.join(root,'website/admin-frontend'),node,['scripts/visual-editor.e2e.cjs']],
];
async function main(){const results=[];for(const[name,cwd,command,args]of suites){
 const file=path.join(root,out,name+'.log'),log=fs.openSync(file,'w'),start=Date.now();
 const child=spawn(command,args,{cwd,windowsHide:true,stdio:['ignore',log,log],env:{...process.env,PHASE12_EVIDENCE_DIR:path.join(root,out),NODE_ENV:'test',PHASE8_TEST_MONGO:'mongodb://127.0.0.1:27039',RETAIN_TEST_DATABASES:'true',STEP3_TEST_RUN_DIR:path.join(root,'tmp/phase12-step5/stability-'+Date.now()),UI_TEST_URL:'http://127.0.0.1:5187/ui/pages/offersHome',UI_TEST_OUTPUT:path.join(root,process.env.STEP5_BROWSER_OUTPUT||'artifacts/phase12-step5-browser')}});
 const code=await new Promise((r,j)=>{child.on('exit',r);child.on('error',j);});fs.closeSync(log);const text=fs.readFileSync(file,'utf8');
 const tally={};for(const k of ['tests','pass','fail','skipped','cancelled']){const matches=[...text.matchAll(new RegExp('^# '+k+' (\\d+)','gm'))];if(matches.length)tally[k]=Number(matches.at(-1)[1]);}
 if(name==='public-tests'){
  const clean=text.replace(/\u001b\[[0-9;]*m/g,'');
  const line=clean.split('\n').find(s=>/^\s*Tests\s/.test(s));
  if(line){tally.pass=0;tally.fail=0;tally.skipped=0;for(const match of line.matchAll(/(\d+)\s+(passed|failed|skipped)/g))tally[{passed:'pass',failed:'fail',skipped:'skipped'}[match[2]]]=Number(match[1]);tally.tests=tally.pass+tally.fail+tally.skipped;}
 }
 results.push({name,exitCode:code,durationMs:Date.now()-start,...tally,log:path.join(out,name+'.log')});
 fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(results,null,2));console.log(name+' exit='+code+' '+JSON.stringify(tally));
 }if(results.some(x=>x.exitCode!==0))process.exitCode=1;}
main().catch(e=>{console.error(e.name+': regression runner failed');process.exitCode=1});
