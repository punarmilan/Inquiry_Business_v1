// Test-only wrapper. Production app security/routes are unchanged. No remote targets.
process.env.NODE_ENV = 'test';
process.env.DISABLE_RATE_LIMIT = 'false';
const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), https = require('node:https');
const { step4Uri } = require('./guards.cjs');
const { createMonitor } = require('./monitor.cjs');
const root = path.resolve(__dirname,'../..'), kind = process.argv[2];
if (!['mobile','website'].includes(kind)) throw Error('Backend required');
const fixture = JSON.parse(fs.readFileSync(path.join(root,'tmp/phase12-step4/private/fixture.json')));
step4Uri(fixture.uri);
// Fail closed on accidental outbound HTTP(S), including uploads and external providers.
function guardUrl(input) {
  const host = typeof input === 'string' || input instanceof URL ? new URL(input).hostname : (input?.hostname || input?.host || 'localhost').split(':')[0];
  if (!['127.0.0.1','localhost','::1'].includes(host)) throw Error('Step4 outbound network blocked');
}
for (const transport of [http,https]) for (const name of ['request','get']) {
  const original = transport[name]; transport[name] = function(input,...args) { guardUrl(input); return original.call(this,input,...args); };
}
const originalFetch = global.fetch; global.fetch = (url,options) => { guardUrl(url); return originalFetch(url,options); };
const base = path.join(root,kind,'backend/src');
const env = require(path.join(base,'config/env'));
Object.assign(env,{ nodeEnv:'production', mongoUri:fixture.uri, jwtAccessSecret:fixture.signingKey, jwtRefreshSecret:fixture.refreshKey, jwtAccessExpiresIn:'2h', rateLimitDisabled:false, trustProxy:false, corsOrigin:'http://127.0.0.1', rateLimitMax:kind==='mobile'?100:200, rateLimitWindowMs:900000 });
// Keep Step 3's validated default pool sizes, independent of developer dotenv overrides.
env.mongoPool = { ...env.mongoPool, maxPoolSize:kind==='mobile'?30:20, minPoolSize:kind==='mobile'?5:2 };
const db = require(path.join(base,'config/db'));
const { AsyncLocalStorage } = require('node:async_hooks');
const queryContext = new AsyncLocalStorage();
const mongoose = require(path.join(root,kind,'backend/node_modules/mongoose'));
mongoose.plugin(schema => {
  for (const operation of ['find','findOne','countDocuments']) schema.pre(operation,function(){ const tag=queryContext.getStore(); if(tag)this.setOptions({comment:tag}); });
  schema.pre('aggregate',function(){ const tag=queryContext.getStore(); if(tag)this.option({comment:tag}); });
});
const app = require(path.join(base,'app'));
let io;
const monitor = createMonitor(db.dbMonitor, fixture.metricsKey, () => io?.engine.clientsCount || 0);
const server = http.createServer((req,res) => monitor.middleware(req,res,() => {
  const tag = /^step4_[a-z0-9_]{1,100}$/.test(req.headers['x-step4-profile'] || '') ? req.headers['x-step4-profile'] : undefined;
  queryContext.run(tag,() => app(req,res));
}));
server.requestTimeout=120000; server.headersTimeout=15000; server.keepAliveTimeout=5000;
if (kind==='mobile') {
  const { Server } = require('../../mobile/backend/node_modules/socket.io');
  io = new Server(server,{cors:{origin:'http://127.0.0.1'}});
  require(path.join(base,'socket')).attachSocket(io); app.set('io',io);
}
async function main() {
  await db.connectDB({uri:fixture.uri,pool:env.mongoPool});
  await new Promise(r => server.listen(kind==='mobile'?5140:5141,'127.0.0.1',r));
  require(path.join(base,'config/shutdown')).createGracefulShutdown({serviceName:kind+'-step4',httpServer:server,io,markShuttingDown:db.markShuttingDown,disconnectDB:db.disconnectDB,timeoutMs:env.shutdownTimeoutMs}).registerSignals();
  console.log(JSON.stringify({ready:true,backend:kind,maxPoolSize:env.mongoPool.maxPoolSize,minPoolSize:env.mongoPool.minPoolSize,rateLimitEnabled:true,trustProxy:false}));
}
main().catch(() => { console.error('Step4 local backend startup failed'); process.exitCode=1; db.disconnectDB({force:true}); });
