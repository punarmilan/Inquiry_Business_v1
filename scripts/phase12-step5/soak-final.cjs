const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const lifecycle=require('./lifecycle.cjs'),out='tmp/phase12-step5';
async function main(){
 const progress=JSON.parse(fs.readFileSync(out+'/progression.json'));
 if(progress.some(r=>r.scenario==='soak'&&r.qualified)){console.log('Existing qualified soak retained; no duplicate run');return;}
 const prior=progress.filter(r=>r.label.includes('warm-normal-')&&r.qualified).sort((a,b)=>b.vus-a.vus)[0];
 if(!prior)throw Error('A passing warm workload is required');
 const label='final-warm-soak-'+prior.vus;if(fs.existsSync(out+'/'+label+'-summary.json'))throw Error('Final soak evidence already exists; preserve and review it');
 await lifecycle.start('warm',label);
 execFileSync(process.execPath,['scripts/phase12-step4/prepare-auth.cjs'],{stdio:'inherit',windowsHide:true});
 execFileSync(process.execPath,['scripts/phase12-step5/financial-snapshot.cjs','before'],{stdio:'inherit',windowsHide:true});
 await lifecycle.warm();
 const row=await lifecycle.run('soak',label,prior.vus,'127.11.1.2-127.11.3.1',{PRIOR_PASS_SUMMARY:path.resolve(out+'/'+prior.label+'-summary.json'),THINK_MIN:'10',THINK_SPREAD:'10'});
 progress.push(row);fs.writeFileSync(out+'/progression.json',JSON.stringify(progress,null,2));console.log(JSON.stringify(row));
 execFileSync(process.execPath,['scripts/phase12-step5/financial-snapshot.cjs','after'],{stdio:'inherit',windowsHide:true});
 if(!row.qualified)process.exitCode=1;
}
main().catch(e=>{console.error(e.name+': final soak failed');process.exitCode=1;}).finally(async()=>{await lifecycle.stop();fs.writeFileSync(out+'/soak-completion.json',JSON.stringify({at:new Date().toISOString(),exitCode:process.exitCode||0},null,2));});
