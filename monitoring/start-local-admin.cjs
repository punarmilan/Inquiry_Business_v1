// Development-only reload entry: refuses remote or production databases.
const fs=require('node:fs'),path=require('node:path');
process.env.MONITORING_ENABLED='true';
process.env.MONITORING_METRICS_TOKEN=fs.readFileSync(path.resolve(__dirname,'../tmp/phase12-step10/private/metrics-token'),'utf8').trim();
const env=require('../website/backend/src/config/env');
if(env.nodeEnv==='production'||!/^mongodb:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/)/.test(env.mongoUri))throw Error('Local admin monitoring requires a development loopback database');
require('../website/backend/src/server');
