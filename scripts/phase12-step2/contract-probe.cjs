process.env.NODE_ENV='test';process.env.DISABLE_RATE_LIMIT='true';
const fs=require('fs'),path=require('path'),http=require('http'),root=path.resolve(__dirname,'../..');
const phase=process.argv[2];if(!['before','after'].includes(phase))throw Error('phase required');
const source=phase==='before'?path.join(root,'tmp/phase12-step2/before'):root;
const m=require('../../mobile/backend/node_modules/mongoose'),w=require('../../website/backend/node_modules/mongoose'),jwt=require('../../mobile/backend/node_modules/jsonwebtoken');
const f=JSON.parse(fs.readFileSync(path.join(root,'tmp/phase12-step2/fixtures.json')))[0],{validateUri}=require('../phase12/migrate-indexes.cjs');
(async()=>{await Promise.all([m.connect(validateUri(f.uri),{autoIndex:false}),w.connect(validateUri(f.uri),{autoIndex:false})]);
 const servers=[];const results={};for(const p of ['mobile','website']){const app=require(path.join(source,p+'/backend/src/app')),s=http.createServer(app);await new Promise(r=>s.listen(0,'127.0.0.1',r));servers.push(s);}
 for(const [name,which,url]of [['offers',0,'/offers/mine'],['business',0,'/businesses/'+f.business],['payments',0,'/payments/mine'],['bookings',0,'/services/bookings?paginationMode=cursor'],['providers',0,'/services/providers?cityId='+f.city+'&categoryId='+f.category+'&locality=Central'],['users',1,'/users'],['businesses',1,'/hyperlocal/businesses'],['cities',1,'/hyperlocal/cities'],['dashboard',1,'/dashboard/stats'],['releases',1,'/ui/releases'],['runtime',0,'/ui/runtime?campaignVersion=1']]){
  const env=require(path.join(source,(which?'website':'mobile')+'/backend/src/config/env'));env.jwtAccessSecret='synthetic-step2-only-signing-material-123456789';const token=jwt.sign({sub:which?f.admin:f.owner,type:'access'},env.jwtAccessSecret);
  const res=await fetch('http://127.0.0.1:'+servers[which].address().port+url,{headers:{Authorization:'Bearer '+token}});if(res.status!==200)throw Error(name+' status '+res.status);results[name]=await res.json();
 }
 fs.writeFileSync(path.join(root,'tmp/phase12-step2/contracts-'+phase+'.json'),JSON.stringify(results,null,2));await Promise.all(servers.map(s=>new Promise(r=>s.close(r))));await Promise.all([m.disconnect(),w.disconnect()]);
})().catch(e=>{console.error(e.message);process.exitCode=1});
