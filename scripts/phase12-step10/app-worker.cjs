// Real Express app, deliberately without connectDB or external integrations.
const started=performance.now();const path=require('node:path');const kind=process.argv[2];if(!['mobile','website'].includes(kind))throw Error('Unknown backend');
Object.assign(process.env,{NODE_ENV:'test',MONGO_URI:'mongodb://127.0.0.1:27039/inquiryexperts_phase12_step4_metrics_unused',REDIS_ENABLED:'false',RATE_LIMIT_REDIS_ENABLED:'false',SOCKET_REDIS_ENABLED:'false',MONITORING_ENABLED:'true',MONITORING_METRICS_TOKEN:'local-smoke-only-monitoring-token-'.repeat(2)});
const base=path.resolve(__dirname,'../../'+kind+'/backend'),app=require(base+'/src/app');
const server=app.listen(0,'127.0.0.1',()=>process.send({port:server.address().port,startupMs:performance.now()-started}));
process.on('message',message=>{if(message==='close'){require(base+'/src/config/observability').close();server.closeAllConnections();server.close(()=>process.exit(0));}});
