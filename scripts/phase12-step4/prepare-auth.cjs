// Exercise real password login only; never calls OTP or OAuth endpoints.
const fs=require('node:fs');
const jwt=require('../../mobile/backend/node_modules/jsonwebtoken');
const {localUrl,step4Uri}=require('./guards.cjs');
async function main(){
 const f=JSON.parse(fs.readFileSync('tmp/phase12-step4/private/fixture.json'));step4Uri(f.uri);
 const urls=[localUrl('http://127.0.0.1:5140'),localUrl('http://127.0.0.1:5141')];
 const outcomes=[];
 for(const [which,body]of [[0,{email:f.actors[0].email,password:f.password}],[0,{email:f.actors[1].email,password:f.password}],[1,{email:'synthetic-step4@example.com',password:f.password}]]){
  const r=await fetch(urls[which]+'/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
  const b=await r.json();outcomes.push({backend:which?'website':'mobile',status:r.status,accessTokenPresent:Boolean(b.accessToken),refreshTokenPresent:Boolean(b.refreshToken)});
  if(r.status!==200||!b.accessToken)throw Error('Synthetic password login failed');
 }
 const tokens=f.actors.map(a=>jwt.sign({sub:a.id,type:'access'},f.signingKey,{expiresIn:'2h'}));
 const adminToken=jwt.sign({sub:f.admin,role:'admin',type:'access'},f.signingKey,{expiresIn:'2h'});
 const ownerToken=jwt.sign({sub:f.owner,type:'access'},f.signingKey,{expiresIn:'2h'});
 fs.writeFileSync('tmp/phase12-step4/private/load.json',JSON.stringify({...f,tokens,adminToken,ownerToken}));
 fs.writeFileSync('tmp/phase12-step4/auth-preflight.json',JSON.stringify(outcomes,null,2));console.log('Three real synthetic logins verified; load tokens retained only in ignored private file');
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
