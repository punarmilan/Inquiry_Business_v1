// Isolated Step 7 local API worker supporting multi-instance, rate-limit, and load verification.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

const kind = process.argv[2] || 'mobile';
if (!['mobile', 'website'].includes(kind)) {
  throw new Error('Usage: node scripts/phase12-step7/server.cjs <mobile|website> [port]');
}

const root = path.resolve(__dirname, '../..');
const fixturePath = path.join(root, 'tmp/phase12-step4/private/fixture.json');
const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
const redisPassFile = path.join(root, 'tmp/phase12-step5/private/redis-password');
const redisPassword = fs.readFileSync(redisPassFile, 'utf8');

const port = Number(process.argv[3] || process.env.STEP7_PORT || (kind === 'mobile' ? 5142 : 5141));
const skipMongo = process.env.STEP7_NO_MONGO === '1';

const isMobile = kind === 'mobile';
const baseDir = path.join(root, isMobile ? 'mobile/backend' : 'website/backend');

// Snapshot caller overrides before dotenv (.env.local has override: true in config/env.js).
const callerEnv = { ...process.env };

// Load env module first so .env / .env.local settle, then apply isolated Step 7 overrides cleanly.
const env = require(path.join(baseDir, 'src/config/env'));

Object.assign(process.env, {
  PORT: String(port),
  NODE_ENV: callerEnv.NODE_ENV || 'development',
  DISABLE_RATE_LIMIT: callerEnv.DISABLE_RATE_LIMIT ?? 'false',
  TRUST_PROXY: callerEnv.TRUST_PROXY ?? '1',
  MONGO_URI: fixture.uri,
  MONGO_MAX_POOL_SIZE: callerEnv.MONGO_MAX_POOL_SIZE || (isMobile ? '30' : '20'),
  MONGO_MIN_POOL_SIZE: callerEnv.MONGO_MIN_POOL_SIZE || (isMobile ? '20' : '4'),
  MONGO_MAX_CONNECTING: callerEnv.MONGO_MAX_CONNECTING || '2',
  JWT_ACCESS_SECRET: fixture.signingKey,
  JWT_REFRESH_SECRET: fixture.refreshKey,
  CACHE_METRICS_TOKEN: fixture.metricsKey,
  REDIS_ENABLED: callerEnv.REDIS_ENABLED ?? 'true',
  REDIS_HOST: callerEnv.REDIS_HOST || '127.0.0.1',
  REDIS_PORT: callerEnv.REDIS_PORT || '6395',
  REDIS_PASSWORD: callerEnv.REDIS_PASSWORD || redisPassword,
  REDIS_COMMAND_TIMEOUT_MS: callerEnv.REDIS_COMMAND_TIMEOUT_MS || '250',
  CACHE_NAMESPACE: callerEnv.CACHE_NAMESPACE || 'inquiryexperts-step7',
  RATE_LIMIT_REDIS_ENABLED: callerEnv.RATE_LIMIT_REDIS_ENABLED ?? 'true',
  RATE_LIMIT_REDIS_HOST: callerEnv.RATE_LIMIT_REDIS_HOST || '127.0.0.1',
  RATE_LIMIT_REDIS_PORT: callerEnv.RATE_LIMIT_REDIS_PORT || '6397',
  RATE_LIMIT_REDIS_DATABASE: callerEnv.RATE_LIMIT_REDIS_DATABASE || '0',
  RATE_LIMIT_REDIS_PASSWORD: callerEnv.RATE_LIMIT_REDIS_PASSWORD || redisPassword,
  RATE_LIMIT_REDIS_TIMEOUT_MS: callerEnv.RATE_LIMIT_REDIS_TIMEOUT_MS || '150',
  RATE_LIMIT_NAMESPACE: callerEnv.RATE_LIMIT_NAMESPACE || 'inquiryexperts-step7-rl',
  OTP_RATE_LIMIT_MAX: callerEnv.OTP_RATE_LIMIT_MAX || '10',
  LOGIN_RATE_LIMIT_MAX: callerEnv.LOGIN_RATE_LIMIT_MAX || '10',
});

// Mutate loaded env object so .env.local values never shadow isolated test configuration.
env.port = port;
env.nodeEnv = process.env.NODE_ENV;
env.trustProxy = Number.isFinite(Number(process.env.TRUST_PROXY)) ? Number(process.env.TRUST_PROXY) : 1;
env.rateLimitDisabled = process.env.DISABLE_RATE_LIMIT === 'true';
env.mongoUri = fixture.uri;
env.jwtAccessSecret = fixture.signingKey;
env.jwtRefreshSecret = fixture.refreshKey;
if (callerEnv.RATE_LIMIT_MAX) env.rateLimitMax = Number(callerEnv.RATE_LIMIT_MAX);
if (callerEnv.LOGIN_RATE_LIMIT_MAX) env.loginRateLimitMax = Number(callerEnv.LOGIN_RATE_LIMIT_MAX);
if (callerEnv.OTP_RATE_LIMIT_MAX) env.otpRateLimitMax = Number(callerEnv.OTP_RATE_LIMIT_MAX);
if (callerEnv.OAUTH_RATE_LIMIT_MAX) env.oauthRateLimitMax = Number(callerEnv.OAUTH_RATE_LIMIT_MAX);
if (callerEnv.REFRESH_RATE_LIMIT_MAX) env.refreshRateLimitMax = Number(callerEnv.REFRESH_RATE_LIMIT_MAX);
if (callerEnv.PUBLIC_READ_RATE_LIMIT_MAX) env.publicReadRateLimitMax = Number(callerEnv.PUBLIC_READ_RATE_LIMIT_MAX);
if (callerEnv.SEARCH_RATE_LIMIT_MAX) env.searchRateLimitMax = Number(callerEnv.SEARCH_RATE_LIMIT_MAX);
if (callerEnv.RUNTIME_RATE_LIMIT_MAX) env.runtimeRateLimitMax = Number(callerEnv.RUNTIME_RATE_LIMIT_MAX);
if (callerEnv.WRITE_POST_RATE_LIMIT_MAX) env.writePostRateLimitMax = Number(callerEnv.WRITE_POST_RATE_LIMIT_MAX);
if (callerEnv.MEDIA_UPLOAD_RATE_LIMIT_MAX) env.mediaUploadRateLimitMax = Number(callerEnv.MEDIA_UPLOAD_RATE_LIMIT_MAX);
if (callerEnv.FINANCIAL_RATE_LIMIT_MAX) env.financialRateLimitMax = Number(callerEnv.FINANCIAL_RATE_LIMIT_MAX);
if (callerEnv.BURST_MAX_INFLIGHT) env.burstMaxInFlight = Number(callerEnv.BURST_MAX_INFLIGHT);
if (callerEnv.MONGO_MAX_POOL_SIZE) env.mongoPool.maxPoolSize = Number(callerEnv.MONGO_MAX_POOL_SIZE);
if (callerEnv.MONGO_MIN_POOL_SIZE) env.mongoPool.minPoolSize = Number(callerEnv.MONGO_MIN_POOL_SIZE);
if (callerEnv.MONGO_MAX_CONNECTING) env.mongoPool.maxConnecting = Number(callerEnv.MONGO_MAX_CONNECTING);

const express = require(path.join(baseDir, 'node_modules/express'));
const { connectDB, closeDB, dbMonitor } = require(path.join(baseDir, 'src/config/db'));
const cache = require(path.join(baseDir, 'src/config/redis'));
const rateLimiter = require(path.join(baseDir, 'src/config/redisRateLimit'));
const app = require(path.join(baseDir, 'src/app'));
const { createMonitor } = require(path.join(root, 'scripts/phase12-step4/monitor.cjs'));

let io = null;
let socketCount = () => (io ? io.engine.clientsCount : 0);

const monitor = createMonitor(dbMonitor, fixture.metricsKey, socketCount);
const originalSnapshot = monitor.snapshot;
monitor.snapshot = () => ({
  ...originalSnapshot(),
  instancePort: port,
  cache: cache.metrics(),
  rateLimiter: rateLimiter.metrics(),
  memory: process.memoryUsage(),
});

const outer = express();
outer.disable('x-powered-by');
outer.use(monitor.middleware);
outer.use(app);

let server;

async function main() {
  if (!skipMongo) {
    await connectDB();
  }
  await Promise.all([cache.start(), rateLimiter.start()]);

  server = http.createServer(outer);
  server.requestTimeout = Number(process.env.HTTP_REQUEST_TIMEOUT_MS || 20000);
  server.headersTimeout = Number(process.env.HTTP_HEADERS_TIMEOUT_MS || 25000);
  server.keepAliveTimeout = Number(process.env.HTTP_KEEP_ALIVE_TIMEOUT_MS || 5000);

  if (isMobile && process.env.STEP7_ENABLE_SOCKET === '1') {
    const { Server } = require(path.join(baseDir, 'node_modules/socket.io'));
    const { attachSocket } = require(path.join(baseDir, 'src/socket'));
    io = new Server(server, { cors: { origin: '*' } });
    attachSocket(io);
  }

  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  console.log(JSON.stringify({ ready: true, kind, port, cacheAvailable: cache.metrics().available, rateLimitAvailable: rateLimiter.metrics().available }));
}

async function shutdown() {
  try {
    monitor.close();
    if (io) await io.close();
    if (server) {
      await new Promise((resolve) => server.close(() => resolve()));
    }
    await Promise.allSettled([cache.close(), rateLimiter.close(), skipMongo ? Promise.resolve() : closeDB()]);
  } finally {
    process.exit(0);
  }
}

process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);

main().catch((err) => {
  console.error('STEP7_SERVER_ERROR:', err);
  process.exit(1);
});
