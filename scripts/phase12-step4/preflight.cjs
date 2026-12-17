const fs=require('node:fs'),assert=require('node:assert/strict');
const {localUrl,step4Uri}=require('./guards.cjs');
const f=JSON.parse(fs.readFileSync('tmp/phase12-step4/private/load.json'));step4Uri(f.uri);
const results=[];
async function hit(port,path,token,expected=200,method='GET',body,headers={}){
 const response=await fetch(localUrl('http://127.0.0.1:'+port)+path,{method,headers:{...(token?{authorization:'Bearer '+token}:{}),'content-type':'application/json',...headers},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(30000)});
 results.push({path,method,status:response.status,expected,limiterLimit:response.headers.get('ratelimit-limit')});assert.equal(response.status,expected,path);
 return {body:response.status===304||response.status===404?null:await response.json(),etag:response.headers.get('etag')};
}
async function main(){
 for(const [port,path]of [[5140,'/health/ready'],[5141,'/health/ready']])await hit(port,path);
 await hit(5140,'/__internal/metrics',null,404);await hit(5141,'/__internal/metrics',null,404);
 await hit(5140,'/offers/mine',null,401);await hit(5141,'/users',f.tokens[1],401);
 const profile=await hit(5140,'/users/profile',f.tokens[1]);assert.equal(profile.body.user._id,f.actors[1].id);
 const page=await hit(5140,'/offers/mine?limit=20',f.ownerToken);assert.equal(page.body.data.length,20);assert.equal(page.body.pagination.hasMore,true);assert.ok(page.body.pagination.nextCursor);
 const next=await hit(5140,'/offers/mine?limit=20&cursor='+encodeURIComponent(page.body.pagination.nextCursor),f.ownerToken);
 assert.equal(next.body.data.length,20);assert.equal(new Set([...page.body.data,...next.body.data].map(x=>x._id)).size,40);assert.ok([...page.body.data,...next.body.data].every(x=>x.owner===f.owner));
 const saved=await hit(5140,'/offers/saved',f.tokens[1]);assert.equal(saved.body.data.length,20);assert.equal(saved.body.pagination.hasMore,true);
 const own=await hit(5140,'/services/bookings?paginationMode=cursor',f.tokens[1]);assert.equal(own.body.data.length,0);
 for(const path of ['/businesses/mine','/offers/mine','/subscriptions/mine','/payments/mine','/notifications','/chats'])await hit(5140,path,f.tokens[0]);
 for(const path of ['/offers/nearby?latitude=18&longitude=73&cityId='+f.city+'&paginationMode=cursor','/services/providers?cityId='+f.city+'&categoryId='+f.category+'&locality=Central','/businesses/'+f.business])await hit(5140,path,f.tokens[1]);
 for(const path of ['/users','/hyperlocal/businesses','/hyperlocal/offers','/dashboard/stats','/hyperlocal/bookings','/transactions','/ui/releases'])await hit(5141,path,f.adminToken);
 const runtime=await hit(5140,'/ui/runtime?campaignVersion=1',f.tokens[1]);assert.equal(runtime.body.enabled,true);assert.equal(runtime.body.campaign.identifier,'synthetic-active');assert.ok(runtime.etag);
 // Node fetch otherwise adds no-cache to conditional requests, forcing Express req.fresh=false.
 await hit(5140,'/ui/runtime?campaignVersion=1',f.tokens[1],304,'GET',null,{'if-none-match':runtime.etag,'cache-control':'max-age=0'});
 const body={businessId:f.businessWrite,title:'Step4 preflight synthetic',description:'Local synthetic test offer only',category:'Synthetic',originalPrice:100,offerPrice:90,discountPercentage:10,imageUrls:[],startsAt:'2026-01-01T00:00:00.000Z',expiresAt:'2030-01-01T00:00:00.000Z',address:'Synthetic Local Address',latitude:18,longitude:73};
 const create=await hit(5140,'/offers',f.tokens[0],201,'POST',body);assert.equal(create.body.offer.owner,f.actors[0].id);assert.equal(create.body.offer.status,'pending_review');
 await hit(5140,'/offers/'+create.body.offer._id,f.tokens[1],404,'PUT',{description:'Unauthorized synthetic attempt'});
 const updated=await hit(5140,'/offers/'+create.body.offer._id,f.tokens[0],200,'PUT',{description:'Authorized synthetic update'});assert.equal(updated.body.offer.description,'Authorized synthetic update');
 fs.writeFileSync('tmp/phase12-step4/preflight.json',JSON.stringify({passed:results.length,checks:results,paginationRows:40,duplicateRows:0,syntheticOfferCreated:true,unauthorizedMutationDenied:true},null,2));console.log(results.length+' preflight API checks passed');
}
main().catch(e=>{fs.writeFileSync('tmp/phase12-step4/preflight-failure.json',JSON.stringify({checks:results,error:e.message}));console.error(e.message);process.exitCode=1});
