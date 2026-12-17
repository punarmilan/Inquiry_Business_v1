const fs=require('node:fs'),{spawn}=require('node:child_process');const dir='tmp/phase12-step4b',commands=[];
async function run(label,args,extra={}){const log=fs.openSync(dir+'/'+label+'.log','w'),child=spawn(process.execPath,args,{windowsHide:true,stdio:['ignore',log,log],env:{...process.env,...extra}});const code=await new Promise((r,j)=>{child.once('exit',r);child.once('error',j);});fs.closeSync(log);commands.push({label,exitCode:code});fs.writeFileSync(dir+'/final-commands.json',JSON.stringify(commands,null,2));console.log(label+' exit='+code);if(code!==0)throw Error(label+' failed');}
async function main(){
 for(;;){if(fs.existsSync(dir+'/progression.json')){const rows=JSON.parse(fs.readFileSync(dir+'/progression.json'));const last=rows.at(-1);if(last?.label.startsWith('final-arrival-')&&(!last.qualified||last.label==='final-arrival-25'))break;}await new Promise(r=>setTimeout(r,3000));}
 console.log('Final timed load progression finished');
 fs.copyFileSync(dir+'/heavy-profile-after.json',dir+'/heavy-profile-after-candidate.json');
 await run('contracts-final',['scripts/phase12-step4b/contracts.cjs','after']);
 await run('heavy-profile-final',['scripts/phase12-step4b/heavy-profile.cjs'],{STEP4B_PHASE:'after',ENDPOINT:''});
 await run('runtime-final',['scripts/phase12-step4b/heavy-profile.cjs'],{STEP4B_PHASE:'after',ENDPOINT:'runtime'});
 await run('runtime304-final',['scripts/phase12-step4b/heavy-profile.cjs'],{STEP4B_PHASE:'after',ENDPOINT:'runtime304'});
 await run('plans-final',['scripts/phase12-step4b/final-plans.cjs']);
 await run('financial-final',['scripts/phase12-step4b/financial-snapshot.cjs','after']);
 await run('regression-final-runner',['scripts/phase12-step4b/regression.cjs'],{STEP4B_REGRESSION_OUTPUT:'tmp/phase12-step4b/regression-final',STEP4B_BROWSER_OUTPUT:'artifacts/phase12-step4b-browser-final'});
 await run('summaries-final',['scripts/phase12-step4b/summarize.cjs']);
 await run('raw-final',['scripts/phase12-step4b/analyze-raw.cjs']);
 console.log('Final evidence ready for report review');
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
