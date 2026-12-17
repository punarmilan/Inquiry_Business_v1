import http from 'k6/http';
import { check, sleep, fail } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';
import execution from 'k6/execution';
export const fixture=JSON.parse(open(__ENV.FIXTURE || '../../tmp/phase12-step4/private/load.json'));
export const mobile=__ENV.MOBILE_URL || 'http://127.0.0.1:5140';
export const admin=__ENV.ADMIN_URL || 'http://127.0.0.1:5141';
for(const url of [mobile,admin])if(!/^http:\/\/127\.0\.0\.1:(5140|5141)$/.test(url))throw Error('Only dedicated loopback targets accepted');
export const unexpected=new Rate('unexpected_failure');
export const throttled=new Counter('rate_limited');
export const successful=new Counter('successful_requests');
export const latency=new Trend('accepted_latency',true);
export const coreLatency=new Trend('core_latency',true);
export const heavyLatency=new Trend('heavy_latency',true);
export const validations=new Rate('semantic_failure');
export const recoveryLatency=new Trend('recovery_latency',true);
export const spikeLatency=new Trend('spike_latency',true);
export const baselineLatency=new Trend('baseline_latency',true);
const customer=[['home','/ui/runtime?campaignVersion=1'],['discovery','/offers/home-showcase?latitude=18&longitude=73&cityId='+fixture.city],['nearby','/offers/nearby?latitude=18&longitude=73&cityId='+fixture.city+'&paginationMode=cursor'],['services','/services/providers?cityId='+fixture.city+'&categoryId='+fixture.category+'&locality=Central'],['business','/businesses/'+fixture.business],['saved','/offers/saved'],['notifications','/notifications'],['profile','/users/profile'],['bookings','/services/bookings?paginationMode=cursor']];
const business=[['myBusiness','/businesses/mine'],['myOffers','/offers/mine'],['businessDashboard','/subscriptions/mine'],['payments','/payments/mine']];
const administration=[['adminUsers','/users'],['adminBusinesses','/hyperlocal/businesses'],['adminOffers','/hyperlocal/offers'],['dashboard','/dashboard/stats'],['adminBookings','/hyperlocal/bookings'],['adminTransactions','/transactions'],['releases','/ui/releases']];
let etag;
export function request(base,path,token,name,method='GET',body=null,extra={}){
 const heavy=['nearby','business','dashboard','discovery'].includes(name);
 const response=http.request(method,base+path,body?JSON.stringify(body):null,{headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',...extra},tags:{name,kind:heavy?'heavy':'core'},timeout:'30s',redirects:0,responseCallback:http.expectedStatuses(200,201,304,401,403,404,429)});
 const limited=response.status===429;if(limited)throttled.add(1);
 const ok=[200,201,304].includes(response.status);unexpected.add(!ok&&!limited,{name});
 if(ok){successful.add(1);latency.add(response.timings.duration,{name});(heavy?heavyLatency:coreLatency).add(response.timings.duration);
  if(__ENV.TEST_KIND==='spike'){const ms=execution.instance.currentTestRunDuration;(ms<20000?baselineLatency:ms<50000?spikeLatency:recoveryLatency).add(response.timings.duration);}
 }
 check(response,{'expected success or explicit rate limit':()=>ok||limited});
 return response;
}
export function mixed(){
 const choice=Math.random(),role=choice<.75?'customer':choice<.95?'business':'admin';
 const list=role==='customer'?customer:role==='business'?business:administration;
 const [name,path]=list[Math.floor(Math.random()*list.length)];
 const token=role==='admin'?fixture.adminToken:role==='business'?fixture.tokens[0]:fixture.tokens[(__VU%999)+1];
 const r=request(role==='admin'?admin:mobile,path,token,name);
 if(r.status===200){
  const b=r.json();let valid=b?.success===true;
  if(name==='profile')valid=valid&&Boolean(b.user)&&String(b.user._id)===fixture.actors[(__VU%999)+1].id;
  if(name==='myOffers')valid=valid&&Array.isArray(b.data)&&b.data.every(x=>String(x.owner)===fixture.actors[0].id);
  if(name==='home'){valid=valid&&b.enabled===true;etag=r.headers.Etag;}
  validations.add(!valid);check(r,{'response contract and actor isolation':()=>valid});
 }
 if(name==='home'&&etag&&Math.random()<.3){const conditional=request(mobile,path,token,'runtime304','GET',null,{'If-None-Match':etag});validations.add(![304,429].includes(conditional.status));}
 sleep(Number(__ENV.THINK_MIN||3)+Math.random()*Number(__ENV.THINK_SPREAD||4));
}
export function heavy(){
 const name=__ENV.ENDPOINT||'nearby';
 const paths={nearby:'/offers/nearby?latitude=18&longitude=73&cityId='+fixture.city+'&paginationMode=cursor',business:'/businesses/'+fixture.business,dashboard:'/dashboard/stats'};
 if(!paths[name])fail('Unknown heavy endpoint');request(name==='dashboard'?admin:mobile,paths[name],name==='dashboard'?fixture.adminToken:fixture.tokens[1],name);sleep(Number(__ENV.THINK_MIN||1));
}
export function authentication(){
 const a=fixture.actors[__VU%fixture.actors.length];
 request(mobile,'/auth/login',null,'passwordLogin','POST',{email:a.email,password:fixture.password});sleep(5);
}
export function mutation(){
 const body={businessId:fixture.businessWrite,title:'Step4 synthetic '+__VU+' '+__ITER,description:'Isolated local synthetic load offer',category:'Synthetic',originalPrice:100,offerPrice:90,discountPercentage:10,imageUrls:[],startsAt:'2026-01-01T00:00:00.000Z',expiresAt:'2030-01-01T00:00:00.000Z',address:'Synthetic Local Address',latitude:18,longitude:73};
 const r=request(mobile,'/offers',fixture.tokens[0],'createSyntheticOffer','POST',body);
 if(r.status===201){const offer=r.json().offer;validations.add(offer.owner!==fixture.actors[0].id||offer.status!=='pending_review');request(mobile,'/offers/'+offer._id,fixture.tokens[0],'updateSyntheticOffer','PUT',{description:'Updated isolated synthetic offer'});}
 sleep(5);
}
export function summary(data){return {[__ENV.SUMMARY||'tmp/phase12-step4/latest-summary.json']:JSON.stringify(data,null,2)};}
export function optionsFor(kind){
 const thresholds={unexpected_failure:['rate<0.01']};
 if(!['heavy','authentication'].includes(kind))thresholds.semantic_failure=['rate<0.01'];
 if(kind!=='heavy')thresholds.core_latency=['p(95)<500'];
 if(!['authentication','mutations'].includes(kind))thresholds.heavy_latency=['p(95)<2000'];
 // 2 s is a proposed initial heavy-endpoint budget, not a changed core-read threshold.
 const common={thresholds,summaryTrendStats:['avg','min','med','max','p(90)','p(95)','p(99)'],discardResponseBodies:false};
 const duration=__ENV.DURATION||'60s',vus=Number(__ENV.VUS||5);
 if(kind==='arrival')return {...common,scenarios:{requests:{executor:'constant-arrival-rate',rate:Number(__ENV.RATE||5),timeUnit:'1s',duration,preAllocatedVUs:vus,maxVUs:Number(__ENV.MAX_VUS||50),exec:'mixed'}}};
 if(kind==='spike')return {...common,scenarios:{spike:{executor:'ramping-vus',startVUs:vus,stages:[{duration:'20s',target:vus},{duration:'5s',target:Number(__ENV.PEAK_VUS||25)},{duration:'20s',target:Number(__ENV.PEAK_VUS||25)},{duration:'5s',target:vus},{duration:'30s',target:vus}]}}};
 if(kind==='stress')return {...common,scenarios:{stress:{executor:'ramping-vus',startVUs:vus,stages:[{duration:'30s',target:vus},{duration:'30s',target:Number(__ENV.PEAK_VUS||50)}]}}};
 return {...common,vus,duration};
}
