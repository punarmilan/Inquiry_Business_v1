const fs=require('node:fs'),assert=require('node:assert/strict');
const {io}=require('../../mobile/frontend/node_modules/socket.io-client');
const {localUrl,step4Uri}=require('./guards.cjs');
const f=JSON.parse(fs.readFileSync('tmp/phase12-step4/private/load.json'));step4Uri(f.uri);
const base=localUrl('http://127.0.0.1:5140'),rows=[];
const pct=(a,p)=>[...a].sort((x,y)=>x-y)[Math.max(0,Math.ceil(a.length*p)-1)];
const ack=(s,event,body)=>new Promise((resolve,reject)=>s.timeout(5000).emit(event,body,(err,value)=>err?reject(err):resolve(value)));
async function main(){
 for(const count of [5,25,100]){
  const sockets=[],times=[];let errors=0;
  try{
   await Promise.all(Array.from({length:count},async(_,i)=>{
    const start=performance.now();const socket=io(base,{auth:{token:f.tokens[i%2]},transports:['websocket'],forceNew:true,reconnection:false,timeout:10000});sockets.push(socket);
    await new Promise((resolve,reject)=>{socket.once('connect',()=>{times.push(performance.now()-start);resolve();});socket.once('connect_error',e=>{errors++;reject(e);});});
   }));
   const metrics=await fetch(base+'/__internal/metrics',{headers:{authorization:'Bearer '+f.metricsKey}}).then(r=>r.json());assert.equal(metrics.sockets,count);
   const join=await ack(sockets[0],'join_thread',{chatId:f.chat});assert.equal(join.ok,true);
   const messageTimes=[];for(let i=0;i<5;i++){const start=performance.now();const sent=await ack(sockets[0],'send_message',{chatId:f.chat,text:'Step4 isolated '+count+' '+i});assert.equal(sent.ok,true);messageTimes.push(performance.now()-start);}
   const outsider=io(base,{auth:{token:f.tokens[2]},transports:['websocket'],reconnection:false});
   await new Promise((r,j)=>{outsider.once('connect',r);outsider.once('connect_error',j);});
   try{assert.equal((await ack(outsider,'join_thread',{chatId:f.chat})).ok,false);assert.equal((await ack(outsider,'send_message',{chatId:f.chat,text:'Denied outsider'})).ok,false);}finally{outsider.close();}
   rows.push({connections:count,connected:times.length,connectErrors:errors,connectP50Ms:pct(times,.5),connectP95Ms:pct(times,.95),connectP99Ms:pct(times,.99),messages:5,messageAckP50Ms:pct(messageTimes,.5),messageAckP95Ms:pct(messageTimes,.95),unauthorizedJoinDenied:true,unauthorizedMessageDenied:true});
  }finally{sockets.forEach(s=>s.close());}
  await new Promise(r=>setTimeout(r,150));
  const after=await fetch(base+'/__internal/metrics',{headers:{authorization:'Bearer '+f.metricsKey}}).then(r=>r.json());assert.equal(after.sockets,0);
  fs.writeFileSync('tmp/phase12-step4/socket.json',JSON.stringify(rows,null,2));
 }
 console.log('5/25/100 separate sockets and 15 messages passed; unauthorized chat access denied');
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
