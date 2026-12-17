const fs=require('node:fs'),m=require('../../mobile/backend/node_modules/mongoose');const {step4Uri}=require('../phase12-step4/guards.cjs');
const f=JSON.parse(fs.readFileSync('tmp/phase12-step4/private/fixture.json'));
async function main(){await m.connect(step4Uri(f.uri),{autoIndex:false});const db=m.connection.db,name='p4b_geo_trial_'+Date.now();
 await db.collection('offers').aggregate([{$project:{location:1,city:1,status:1,isActive:1,startsAt:1,expiresAt:1}},{$merge:{into:name,whenMatched:'fail',whenNotMatched:'insert'}}]).toArray();
 const c=db.collection(name);await c.createIndex({location:'2dsphere'},{'2dsphereIndexVersion':3,name:'original_geo'});await c.createIndex({city:1,status:1,isActive:1,location:'2dsphere'},{'2dsphereIndexVersion':3,name:'candidate_geo'});
 const query={city:new m.Types.ObjectId(f.city),status:'approved',isActive:true,startsAt:{$lte:new Date()},expiresAt:{$gte:new Date()}};
 const result=[];for(const [label,key,hint]of [['key',true,undefined],['key_hint',true,'candidate_geo'],['no_key',false,undefined]]){
  try{const p=[{$geoNear:{...(key?{key:'location'}:{}),near:{type:'Point',coordinates:[73,18]},distanceField:'distanceMeters',spherical:true,maxDistance:10000,query}},{$count:'total'}];const x=await c.aggregate(p,hint?{hint}:{}).explain('executionStats');result.push({label,explain:x});console.log(label,JSON.stringify(x).match(/"indexName":"[^"]+"/g));}catch(e){result.push({label,errorCode:e.code,error:e.message});console.log(label,'error',e.code);}
 }fs.writeFileSync('tmp/phase12-step4b/geo-trial.json',JSON.stringify({collection:name,result},null,2));}
main().catch(e=>{console.error(e.name);process.exitCode=1}).finally(()=>m.disconnect());
