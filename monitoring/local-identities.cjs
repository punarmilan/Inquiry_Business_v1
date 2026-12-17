const fs=require('node:fs'),path=require('node:path');
module.exports=function(){
 const result={};try{for(const line of fs.readFileSync(path.resolve(__dirname,'../tmp/phase12-step10/private/monitoring.env'),'utf8').split(/\r?\n/)){
  const match=line.match(/^(MONITORING_(?:PROMETHEUS|ALERTMANAGER|GRAFANA)_USER)=(.+)$/);if(match)result[match[1]]=match[2];
 }}catch{}return result;
};
