// Step 5B isolated local benchmark wrapper. Preserves all production security/routes.
process.env.NODE_ENV = 'test';
process.env.DISABLE_RATE_LIMIT = 'false';
const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), https = require('node:https');
const { step4Uri } = require('../phase12-step4/guards.cjs');
const { createMonitor } = require('../phase12-step4/monitor.cjs');
const root = path.resolve(__dirname, '../..'), kind = process.argv[2];
if (!['mobile', 'website'].includes(kind)) throw Error('Backend required');
const fixture = JSON.parse(fs.readFileSync(path.join(root, 'tmp/phase12-step4/private/fixture.json')));
step4Uri(fixture.uri);

function guardUrl(input) {
  const host = typeof input === 'string' || input instanceof URL ? new URL(input).hostname : (input?.hostname || input?.host || 'localhost').split(':')[0];
  if (!['127.0.0.1', 'localhost', '::1'].includes(host)) throw Error('Step5B outbound network blocked');
}
for (const transport of [http, https]) for (const name of ['request', 'get']) {
  const original = transport[name]; transport[name] = function (input, ...args) { guardUrl(input); return original.call(this, input, ...args); };
}
const originalFetch = global.fetch; global.fetch = (url, options) => { guardUrl(url); return originalFetch(url, options); };

const base = path.join(root, kind, 'backend/src');
const env = require(path.join(base, 'config/env'));
Object.assign(process.env, {
  REDIS_ENABLED: process.env.STEP5_MODE === 'disabled' ? 'false' : 'true',
  CACHE_NAMESPACE: 'phase12-step5b-' + (process.env.STEP5_RUN || 'test'),
  REDIS_HOST: '127.0.0.1',
  REDIS_PORT: '6395',
  REDIS_PASSWORD: fs.readFileSync(path.join(root, 'tmp/phase12-step5/private/redis-password'), 'utf8'),
  ...(process.env.STEP5B_REDIS_TIMEOUT_MS ? { REDIS_COMMAND_TIMEOUT_MS: process.env.STEP5B_REDIS_TIMEOUT_MS } : {}),
});
Object.assign(env, {
  nodeEnv: 'production',
  mongoUri: fixture.uri,
  jwtAccessSecret: fixture.signingKey,
  jwtRefreshSecret: fixture.refreshKey,
  jwtAccessExpiresIn: '2h',
  rateLimitDisabled: false,
  trustProxy: false,
  corsOrigin: 'http://127.0.0.1',
  rateLimitMax: kind === 'mobile' ? 100 : 200,
  rateLimitWindowMs: 900000,
});

const maxPool = Number(process.env[kind === 'mobile' ? 'STEP5B_MOBILE_MAX_POOL' : 'STEP5B_WEBSITE_MAX_POOL']) || (kind === 'mobile' ? 30 : 20);
const minPool = Number(process.env[kind === 'mobile' ? 'STEP5B_MOBILE_MIN_POOL' : 'STEP5B_WEBSITE_MIN_POOL']) || (kind === 'mobile' ? 5 : 2);
const maxConnecting = Number(process.env[kind === 'mobile' ? 'STEP5B_MOBILE_MAX_CONNECTING' : 'STEP5B_WEBSITE_MAX_CONNECTING']) || 2;
env.mongoPool = { ...env.mongoPool, maxPoolSize: maxPool, minPoolSize: Math.min(minPool, maxPool), maxConnecting };

const db = require(path.join(base, 'config/db'));
const { AsyncLocalStorage } = require('node:async_hooks');
const queryContext = new AsyncLocalStorage();
const mongoose = require(path.join(root, kind, 'backend/node_modules/mongoose'));
mongoose.plugin(schema => {
  for (const operation of ['find', 'findOne', 'countDocuments']) schema.pre(operation, function () { const tag = queryContext.getStore(); if (tag) this.setOptions({ comment: tag }); });
  schema.pre('aggregate', function () { const tag = queryContext.getStore(); if (tag) this.option({ comment: tag }); });
});
process.env.CACHE_METRICS_TOKEN = fixture.metricsKey;
const cache = require(path.join(base, 'config/redis'));
const originalCacheMetrics = db.dbMonitor.getMetrics;
db.dbMonitor.getMetrics = () => ({ ...originalCacheMetrics(), cache: cache.metrics() });
const app = require(path.join(base, 'app'));
let io;
const monitor = createMonitor(db.dbMonitor, fixture.metricsKey, () => io?.engine.clientsCount || 0);
const server = http.createServer((req, res) => monitor.middleware(req, res, () => {
  const tag = /^step4_[a-z0-9_]{1,100}$/.test(req.headers['x-step4-profile'] || '') ? req.headers['x-step4-profile'] : undefined;
  queryContext.run(tag, () => app(req, res));
}));
server.requestTimeout = 120000; server.headersTimeout = 15000; server.keepAliveTimeout = 5000;
if (kind === 'mobile') {
  const { Server } = require('../../mobile/backend/node_modules/socket.io');
  io = new Server(server, { cors: { origin: 'http://127.0.0.1' } });
  require(path.join(base, 'socket')).attachSocket(io); app.set('io', io);
}

async function prewarmMongoPool(count) {
  if (!count || count <= 0) return;
  const admin = mongoose.connection.db.admin();
  await Promise.all(Array.from({ length: count }, () => admin.command({ ping: 1 }, { maxTimeMS: 3000 }).catch(() => {})));
}

async function main() {
  await db.connectDB({ uri: fixture.uri, pool: env.mongoPool });
  const nativeDbCollection = mongoose.connection.db.collection.bind(mongoose.connection.db);
  mongoose.connection.db.collection = function (name, ...args) {
    const collection = nativeDbCollection(name, ...args);
    if (name === 'cache_epochs') {
      const findOne = collection.findOne.bind(collection);
      collection.findOne = (filter, options = {}) => findOne(filter, { ...options, ...(queryContext.getStore() ? { comment: queryContext.getStore() } : {}) });
    }
    return collection;
  };
  await cache.start();
  if (process.env.STEP5B_PREWARM_POOL === 'true') {
    await prewarmMongoPool(env.mongoPool.minPoolSize);
  }
  await new Promise(r => server.listen(kind === 'mobile' ? 5140 : 5141, '127.0.0.1', r));
  fs.mkdirSync(path.join(root, 'tmp/phase12-step5b'), { recursive: true });
  fs.writeFileSync(path.join(root, 'tmp/phase12-step5b/active-' + kind + '.json'), JSON.stringify({ pid: process.pid, port: kind === 'mobile' ? 5140 : 5141, at: new Date().toISOString() }));
  require(path.join(base, 'config/shutdown')).createGracefulShutdown({
    serviceName: kind + '-step5b',
    httpServer: server,
    io,
    markShuttingDown: db.markShuttingDown,
    disconnectDB: async options => { await cache.close(); await db.disconnectDB(options); },
    timeoutMs: env.shutdownTimeoutMs,
  }).registerSignals();
  console.log(JSON.stringify({ ready: true, backend: kind, maxPoolSize: env.mongoPool.maxPoolSize, minPoolSize: env.mongoPool.minPoolSize, maxConnecting: env.mongoPool.maxConnecting, redisTimeoutMs: Number(process.env.REDIS_COMMAND_TIMEOUT_MS || 100) }));
}
main().catch(err => { console.error('Step5B backend startup failed:', err?.message || err); process.exitCode = 1; db.disconnectDB({ force: true }); });
