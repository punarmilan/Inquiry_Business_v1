// Negative safety check: run only after stopping the two Step4 backend wrappers.
const fs=require('node:fs'),net=require('node:net'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const listening=port=>new Promise(r=>{const s=net.connect({host:'127.0.0.1',port});s.once('connect',()=>{s.destroy();r(true);});s.once('error',()=>r(false));});
async function main(){
 assert.equal(await listening(5140),false,'Stop the owned mobile harness before this check');
 assert.equal(await listening(5141),false,'Stop the owned admin harness before this check');
 const label='safety-no-targets-'+Date.now(),prefix='tmp/phase12-step4/'+label;
 const r=spawnSync(process.execPath,['scripts/phase12-step4/run.cjs','smoke',label,'1','1s','127.0.50.2'],{windowsHide:true,encoding:'utf8',timeout:15000});
 fs.writeFileSync(prefix+'-refusal.log',r.stdout+r.stderr);
 assert.equal(r.status,1,'Missing protected backends must fail closed');
 assert.equal(fs.existsSync(prefix+'-execution.json'),false,'No k6 execution manifest should exist');
 assert.equal(fs.existsSync(prefix+'-samples.ndjson'),false,'No k6 load should have started');
 const snapshot=JSON.parse(fs.readFileSync(prefix+'-monitor.ndjson','utf8').trim());assert.equal(snapshot.backends.mobile.unavailable,true);assert.equal(snapshot.backends.website.unavailable,true);
 fs.writeFileSync('tmp/phase12-step4/safety-refusal.json',JSON.stringify({passed:true,expectedRunnerExit:1,noK6Execution:true,noK6RawSamples:true,protectedTargetsUnavailable:true,label},null,2));console.log('PASS: runner refuses absent protected targets before starting k6 (expected exit 1)');
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
