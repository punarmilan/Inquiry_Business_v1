const fs=require('node:fs'),path=require('node:path');
const base='C:/InquiryExperts-TestWorkspace';
const runs=fs.readdirSync(base).filter(n=>n.startsWith('step10b-')).sort().map(n=>{const file=path.join(base,n,'results.json');return fs.existsSync(file)?JSON.parse(fs.readFileSync(file)):null;}).filter(Boolean);
const latest=new Map();for(const run of runs)for(const row of run.results)latest.set(row.name,{...row,run:run.run});
const regression=latest.get('regressions'),groups=JSON.parse(fs.readFileSync(path.join(regression.run,'logs/regression-results.json')));
const publicStage=latest.get('public-tests'),publicLog=fs.readFileSync(path.join(publicStage.run,'logs/public-tests.txt'),'utf8').replace(/\u001b\[[0-9;]*m/g,'');
const publicMatch=publicLog.match(/Tests\s+(\d+)\s+passed/);if(!publicMatch||publicStage.status!=='passed')throw Error('Public test result cannot be verified');const publicCount=Number(publicMatch[1]);
const nodeBase=groups.reduce((s,r)=>s+r.tests,0),nodePass=groups.reduce((s,r)=>s+r.passed,0);
const suites=[];for(const name of ['redis-cache-integration','pagination-integration','admin-json','controller-integration','pool-stability','cached-ui-and-catalog','distributed-rate-limit','socket-adapter']){
 const row=latest.get(name),text=fs.readFileSync(path.join(row.run,'logs',name+'.txt'),'utf8');const count=k=>Number([...text.matchAll(new RegExp('^# '+k+' (\\d+)','gm'))].at(-1)?.[1]||0);suites.push({name,tests:count('tests'),passed:count('pass'),failed:count('fail'),skipped:count('skipped'),log:path.join(row.run,'logs',name+'.txt')});
}
const raw=nodeBase+publicCount+suites.reduce((s,r)=>s+r.tests,0);
const summary={base,runs:runs.map(r=>r.run),latestStages:[...latest.values()],regression:groups.map(({name,tests,passed,failed,skipped})=>({name,tests,passed,failed,skipped})),extraSuites:suites,publicTests:publicCount,rawLatestCaseExecutions:raw,duplicateCaseExecutions:5,duplicateExplanation:'Four pagination bounds/frontend hook cases already in shared regression; cached Dynamic UI repeats the same website campaign case under Redis-enabled configuration (reported separately).',uniqueCases:raw-5,passedUnique:nodePass+publicCount+suites.reduce((s,r)=>s+r.passed,0)-5,failed:suites.reduce((s,r)=>s+r.failed,0)+groups.reduce((s,r)=>s+r.failed,0),skipped:suites.reduce((s,r)=>s+r.skipped,0)+groups.reduce((s,r)=>s+r.skipped,0)};
fs.writeFileSync('tmp/phase12-step10/step10b-verification-summary.json',JSON.stringify(summary,null,2));console.log(JSON.stringify({raw,unique:summary.uniqueCases,passed:summary.passedUnique,failed:summary.failed,skipped:summary.skipped}));
