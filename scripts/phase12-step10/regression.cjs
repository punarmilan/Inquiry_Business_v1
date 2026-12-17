// Sequential lightweight suites only. Mongo/Docker/load suites have separate resource gates.
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'../..'),out=process.env.STEP10_TEST_OUTPUT||path.join(root,'tmp/phase12-step10');
fs.mkdirSync(out,{recursive:true});
const files=(folder,pattern)=>fs.readdirSync(path.join(root,folder)).filter(f=>pattern.test(f)).map(f=>folder+'/'+f);
const shared=['scripts/phase12/pagination-bounds.test.cjs','scripts/phase12/frontend-pagination.test.cjs','scripts/phase12-step2/optimization.test.cjs','scripts/phase12-step2/frontend.test.cjs','scripts/phase12-step4/monitor.test.cjs','scripts/phase12-step4b/optimization.test.cjs','scripts/phase12-step5b/step5b.test.cjs','scripts/phase12-step10/observability.test.cjs'];
shared.push('scripts/phase12-step10/config.test.cjs');
shared.push('scripts/phase12-step10/app-metrics.test.cjs');
shared.push('scripts/phase12-step10/semantic-diagnostics.test.cjs');
const groups=[['mobile-backend',files('mobile/backend/tests',/\.test\.js$/)],['website-backend',files('website/backend/tests',/\.test\.js$/)],['mobile-frontend',files('mobile/frontend/tests',/\.test\.cjs$/)],['admin-frontend',['website/admin-frontend/scripts/dynamic-ui.test.cjs']],['shared-light',shared]];
const selected=process.argv.find(a=>a.startsWith('--group='))?.slice(8);
if(selected&&!groups.some(([name])=>name===selected))throw Error('Unknown regression group');
const results=selected&&fs.existsSync(path.join(out,'regression-results.json'))?JSON.parse(fs.readFileSync(path.join(out,'regression-results.json'))).filter(r=>r.name!==selected):[];
for(const [name,list]of groups.filter(([name])=>!selected||name===selected)){
 const log=path.join(out,name+'-tests.txt'),fd=fs.openSync(log,'w'),start=Date.now();
 const env={...process.env,NODE_ENV:'test',MONGO_URI:'mongodb://127.0.0.1:27039/inquiryexperts_phase12_step4_light_unused',REDIS_ENABLED:'false',RATE_LIMIT_REDIS_ENABLED:'false',SOCKET_REDIS_ENABLED:'false',MONITORING_ENABLED:'false'};
 const r=spawnSync(process.execPath,['--test','--test-concurrency=1','--test-reporter=tap',...list],{cwd:root,env,windowsHide:true,timeout:120000,stdio:['ignore',fd,fd]});fs.closeSync(fd);
 const text=fs.readFileSync(log,'utf8'),count=key=>Number(text.match(new RegExp('^# '+key+' (\\d+)','m'))?.[1]||0);
 const row={name,exit:r.status,error:r.error?.code||null,durationMs:Date.now()-start,files:list,tests:count('tests'),passed:count('pass'),failed:count('fail'),skipped:count('skipped'),cancelled:count('cancelled')};results.push(row);
 console.log(JSON.stringify({...row,files:list.length}));fs.writeFileSync(path.join(out,'regression-results.json'),JSON.stringify(results,null,2));
}
if(results.some(r=>r.exit!==0))process.exitCode=1;
