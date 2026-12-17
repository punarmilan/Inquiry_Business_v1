const fs=require('node:fs'),http=require('node:http');const {step4Uri}=require('../phase12-step4/guards.cjs');
const f=JSON.parse(fs.readFileSync('tmp/phase12-step4/private/load.json'));step4Uri(f.uri);
const phase=process.argv[2];if(!['before','after'].includes(phase))throw Error('phase required');
function hit(port,path,token,headers={}){return new Promise((resolve,reject)=>{const r=http.get({host:'127.0.0.1',localAddress:phase==='before'?'127.0.62.2':'127.0.63.2',port,path,headers:{authorization:'Bearer '+token,...headers}},res=>{const chunks=[];res.on('data',x=>chunks.push(x));res.on('end',()=>{const b=Buffer.concat(chunks).toString();resolve({status:res.statusCode,etag:res.headers.etag,body:b?JSON.parse(b):null});});});r.on('error',reject);r.setTimeout(30000,()=>r.destroy(Error('Local contract timeout')));});}
async function main(){const out={};const near='/offers/nearby?latitude=18&longitude=73&cityId='+f.city+'&paginationMode=cursor';
 out.nearby=await hit(5140,near,f.tokens[1]);out.nearbyNext=await hit(5140,near+'&cursor='+encodeURIComponent(out.nearby.body.pagination.nextCursor),f.tokens[1]);
 out.empty=await hit(5140,near+'&category=MissingSyntheticCategory',f.tokens[1]);
 out.business=await hit(5140,'/businesses/'+f.business,f.tokens[1]);out.businessNext=await hit(5140,'/businesses/'+f.business+'?cursor='+encodeURIComponent(out.business.body.pagination.nextCursor),f.tokens[1]);
 out.dashboard=await hit(5141,'/dashboard/stats',f.adminToken);out.runtime=await hit(5140,'/ui/runtime?campaignVersion=1',f.tokens[1]);out.runtime304=await hit(5140,'/ui/runtime?campaignVersion=1',f.tokens[1],{'If-None-Match':out.runtime.etag});
 fs.writeFileSync('tmp/phase12-step4b/contracts-'+phase+'.json',JSON.stringify(out,null,2));console.log('Captured '+phase+' API contracts');}
main().catch(e=>{console.error(e.name+': contract capture failed');process.exitCode=1});
