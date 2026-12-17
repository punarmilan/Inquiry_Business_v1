// Isolated Step 9 local API worker: exercises real readiness gating, Socket.IO Redis adapter,
// separated cache (6395) + rate-limit (6397) Redis clients, and startup warmup.
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const kind = process.argv[2] || 'mobile';
if (!['mobile', 'website'].includes(kind)) {
  throw new Error('Usage: node scripts/phase12-step9/worker.cjs <mobile|website> [port]');
}

const root = path.resolve(__dirname, '../..');
const fixture = JSON.parse(fs.readFileSync(path.join(root, 'tmp/phase12-step4/private/fixture.json'), 'utf8'));
const redisPassword = fs.readFileSync(path.join(root, 'tmp/phase12-step5/private/redis-password'), 'utf8').trim();
const port = Number(process.argv[3] || process.env.STEP9_PORT || (kind === 'mobile' ? 5142 : 5141));
const isMobile = kind === 'mobile';
const baseDir = path.join(root, isMobile ? 'mobile/backend' : 'website/backend');

const callerEnv = { ...process.env };
const env = require(path.join(baseDir, 'src/config/env'));

Object.assign(process.env, {
  PORT: String(port),
  NODE_ENV: callerEnv.STEP9_NODE_ENV || 'development',
  DISABLE_RATE_LIMIT: callerEnv.DISABLE_RATE_LIMIT ?? 'false',
  TRUST_PROXY: callerEnv.TRUST_PROXY ?? '1',
  MONGO_URI: callerEnv.STEP9_MONGO_URI || fixture.uri,
  MONGO_MAX_POOL_SIZE: callerEnv.MONGO_MAX_POOL_SIZE || (isMobile ? '25' : '15'),
  MONGO_MIN_POOL_SIZE: callerEnv.MONGO_MIN_POOL_SIZE || (isMobile ? '20' : '4'),
  MONGO_MAX_CONNECTING: callerEnv.MONGO_MAX_CONNECTING || '2',
  JWT_ACCESS_SECRET: callerEnv.STEP9_JWT_ACCESS_SECRET || fixture.signingKey,
  JWT_REFRESH_SECRET: callerEnv.STEP9_JWT_REFRESH_SECRET || fixture.refreshKey,
  CACHE_METRICS_TOKEN: callerEnv.STEP9_METRICS_TOKEN || fixture.metricsKey,
  REDIS_ENABLED: callerEnv.REDIS_ENABLED ?? 'true',
  REDIS_HOST: callerEnv.REDIS_HOST || '127.0.0.1',
  REDIS_PORT: callerEnv.REDIS_PORT || '6395',
  REDIS_PASSWORD: callerEnv.REDIS_PASSWORD || redisPassword,
  REDIS_COMMAND_TIMEOUT_MS: callerEnv.REDIS_COMMAND_TIMEOUT_MS || '250',
  CACHE_NAMESPACE: callerEnv.CACHE_NAMESPACE || 'inquiryexperts-step9',
  SOCKET_REDIS_ENABLED: callerEnv.SOCKET_REDIS_ENABLED ?? (isMobile ? 'true' : 'false'),
  SOCKET_REDIS_HOST: callerEnv.SOCKET_REDIS_HOST || '127.0.0.1',
  SOCKET_REDIS_PORT: callerEnv.SOCKET_REDIS_PORT || '6395',
  SOCKET_REDIS_DATABASE: callerEnv.SOCKET_REDIS_DATABASE || '0',
  SOCKET_REDIS_PASSWORD: callerEnv.SOCKET_REDIS_PASSWORD || redisPassword,
  RATE_LIMIT_REDIS_ENABLED: callerEnv.RATE_LIMIT_REDIS_ENABLED ?? 'true',
  RATE_LIMIT_REDIS_HOST: callerEnv.RATE_LIMIT_REDIS_HOST || '127.0.0.1',
  RATE_LIMIT_REDIS_PORT: callerEnv.RATE_LIMIT_REDIS_PORT || '6397',
  RATE_LIMIT_REDIS_DATABASE: callerEnv.RATE_LIMIT_REDIS_DATABASE || '0',
  RATE_LIMIT_REDIS_PASSWORD: callerEnv.RATE_LIMIT_REDIS_PASSWORD || redisPassword,
  RATE_LIMIT_REDIS_TIMEOUT_MS: callerEnv.RATE_LIMIT_REDIS_TIMEOUT_MS || '150',
  RATE_LIMIT_NAMESPACE: callerEnv.RATE_LIMIT_NAMESPACE || 'inquiryexperts-step9-rl',
  OTP_RATE_LIMIT_MAX: callerEnv.OTP_RATE_LIMIT_MAX || '10',
  LOGIN_RATE_LIMIT_MAX: callerEnv.LOGIN_RATE_LIMIT_MAX || '10',
});

env.port = port;
env.nodeEnv = process.env.NODE_ENV;
env.trustProxy = Number.isFinite(Number(process.env.TRUST_PROXY)) ? Number(process.env.TRUST_PROXY) : 1;
env.rateLimitDisabled = process.env.DISABLE_RATE_LIMIT === 'true';
env.mongoUri = process.env.MONGO_URI;
env.jwtAccessSecret = process.env.JWT_ACCESS_SECRET;
env.jwtRefreshSecret = process.env.JWT_REFRESH_SECRET;
if (callerEnv.RATE_LIMIT_MAX) env.rateLimitMax = Number(callerEnv.RATE_LIMIT_MAX);
if (callerEnv.LOGIN_RATE_LIMIT_MAX) env.loginRateLimitMax = Number(callerEnv.LOGIN_RATE_LIMIT_MAX);
if (callerEnv.OTP_RATE_LIMIT_MAX) env.otpRateLimitMax = Number(callerEnv.OTP_RATE_LIMIT_MAX);
if (callerEnv.OAUTH_RATE_LIMIT_MAX) env.oauthRateLimitMax = Number(callerEnv.OAUTH_RATE_LIMIT_MAX);
if (callerEnv.REFRESH_RATE_LIMIT_MAX) env.refreshRateLimitMax = Number(callerEnv.REFRESH_RATE_LIMIT_MAX);
if (callerEnv.PUBLIC_READ_RATE_LIMIT_MAX) env.publicReadRateLimitMax = Number(callerEnv.PUBLIC_READ_RATE_LIMIT_MAX);
if (callerEnv.SEARCH_RATE_LIMIT_MAX) env.searchRateLimitMax = Number(callerEnv.SEARCH_RATE_LIMIT_MAX);
if (callerEnv.RUNTIME_RATE_LIMIT_MAX) env.runtimeRateLimitMax = Number(callerEnv.RUNTIME_RATE_LIMIT_MAX);
if (callerEnv.BURST_MAX_INFLIGHT) env.burstMaxInFlight = Number(callerEnv.BURST_MAX_INFLIGHT);
if (callerEnv.MONGO_MAX_POOL_SIZE) env.mongoPool.maxPoolSize = Number(callerEnv.MONGO_MAX_POOL_SIZE);
if (callerEnv.MONGO_MIN_POOL_SIZE) env.mongoPool.minPoolSize = Number(callerEnv.MONGO_MIN_POOL_SIZE);
if (callerEnv.MONGO_MAX_CONNECTING) env.mongoPool.maxConnecting = Number(callerEnv.MONGO_MAX_CONNECTING);

const crypto = require('node:crypto');
const express = require(path.join(baseDir, 'node_modules/express'));
const { connectDB, disconnectDB, markShuttingDown, setStartupReady, dbMonitor } = require(path.join(baseDir, 'src/config/db'));
const cache = require(path.join(baseDir, 'src/config/redis'));
const rateLimiter = require(path.join(baseDir, 'src/config/redisRateLimit'));
const redisSocket = isMobile ? require(path.join(baseDir, 'src/config/redisSocket')) : null;
const app = require(path.join(baseDir, 'src/app'));
const { createMonitor } = require(path.join(root, 'scripts/phase12-step4/monitor.cjs'));

let io = null;
const socketCount = () => (io ? io.engine.clientsCount : 0);
const monitor = createMonitor(dbMonitor, process.env.CACHE_METRICS_TOKEN, socketCount);
const metricsAuthHash = crypto.createHash('sha256').update('Bearer ' + process.env.CACHE_METRICS_TOKEN).digest();

const outer = express();
outer.disable('x-powered-by');
outer.get('/__internal/step9-metrics', (req, res) => {
  const supplied = crypto.createHash('sha256').update(req.headers.authorization || '').digest();
  if (!crypto.timingSafeEqual(metricsAuthHash, supplied)) return res.status(404).end();
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    ...monitor.snapshot(),
    instancePort: port,
    cache: cache.metrics(),
    rateLimiter: rateLimiter.metrics(),
    socketAdapter: redisSocket ? redisSocket.metrics() : null,
    memory: process.memoryUsage(),
  });
});
outer.use(monitor.middleware);
outer.use(app);

let server;

async function main() {
  setStartupReady(false);
  server = http.createServer(outer);
  server.requestTimeout = Number(process.env.HTTP_REQUEST_TIMEOUT_MS || 20000);
  server.headersTimeout = Number(process.env.HTTP_HEADERS_TIMEOUT_MS || 25000);
  server.keepAliveTimeout = Number(process.env.HTTP_KEEP_ALIVE_TIMEOUT_MS || 5000);

  if (callerEnv.STEP9_BIND_EARLY === '1') {
    await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
    if (callerEnv.STEP9_HOLD_READY_MS) {
      await new Promise((resolve) => setTimeout(resolve, Number(callerEnv.STEP9_HOLD_READY_MS)));
    }
  }

  await connectDB();
  await Promise.allSettled([cache.start(), rateLimiter.start()]);

  if (isMobile && callerEnv.WARM_STARTUP_CACHE !== 'false') {
    const uiRuntimeService = require(path.join(baseDir, 'src/services/uiRuntimeService'));
    const { listCategories } = require(path.join(baseDir, 'src/services/categoryService'));
    await Promise.race([
      Promise.allSettled([uiRuntimeService.getRuntime({ campaignVersion: 1 }), listCategories()]),
      new Promise((resolve) => setTimeout(resolve, 1500)),
    ]).catch(() => {});
  }

  if (isMobile) {
    const { Server } = require(path.join(baseDir, 'node_modules/socket.io'));
    const { attachSocket } = require(path.join(baseDir, 'src/socket'));
    io = new Server(server, { cors: { origin: '*' } });
    await redisSocket.attach(io);
    attachSocket(io);
    app.set('io', io);
  }

  setStartupReady(true);
  if (callerEnv.STEP9_BIND_EARLY !== '1') {
    await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  }
  console.log(JSON.stringify({
    ready: true,
    kind,
    port,
    cacheAvailable: cache.metrics().available,
    rateLimitAvailable: rateLimiter.metrics().available,
    socketAdapterAvailable: redisSocket ? redisSocket.metrics().available : null,
  }));
}

async function shutdown() {
  markShuttingDown();
  try {
    monitor.close();
    if (io) await new Promise((resolve) => io.close(() => resolve()));
    if (server) await new Promise((resolve) => server.close(() => resolve()));
    await Promise.allSettled([
      redisSocket ? redisSocket.close() : Promise.resolve(),
      cache.close(),
      rateLimiter.close(),
      disconnectDB({ force: false }),
    ]);
  } finally {
    process.exit(0);
  }
}

process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);

main().catch((err) => {
  console.error('STEP9_WORKER_ERROR:', err);
  process.exit(1);
});
