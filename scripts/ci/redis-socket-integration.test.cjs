// Portable Redis cache, distributed rate-limit, and Socket.IO cross-replica pub/sub integration suite.
// Uses isolated CI Redis/Mongo service containers when CI_REDIS_HOST is set; verifies fail-closed/isolation invariants offline.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { Server } = require('../../mobile/backend/node_modules/socket.io');
const { io: ioClient } = require('../../mobile/frontend/node_modules/socket.io-client');
const { createClient } = require('../../mobile/backend/node_modules/redis');
const core = require('../../packages/cache-core/index.cjs');
const { createSocketRedisService, socketRedisConfig } = require('../../mobile/backend/src/config/redisSocket');

const redisHost = process.env.CI_REDIS_HOST || '';
const redisPort = Number(process.env.CI_REDIS_PORT || 6379);
const redisPassword = process.env.CI_REDIS_PASSWORD || 'ci-only-ephemeral-redis-pass-32-chars!!';

if (process.env.CI === 'true' && !redisHost) {
  throw new Error('CI=true requires CI_REDIS_HOST to run live Redis/Socket.IO integration tests');
}

test('Socket.IO Redis config enforces database separation from distributed rate-limit counters', () => {
  assert.throws(() =>
    socketRedisConfig({
      SOCKET_REDIS_ENABLED: 'true',
      REDIS_HOST: '127.0.0.1',
      REDIS_PORT: '6379',
      REDIS_PASSWORD: redisPassword,
      SOCKET_REDIS_DB: '1',
      RATE_LIMIT_REDIS_ENABLED: 'true',
      RATE_LIMIT_REDIS_DB: '1',
    })
  );

  const valid = socketRedisConfig({
    SOCKET_REDIS_ENABLED: 'true',
    REDIS_HOST: '127.0.0.1',
    REDIS_PORT: '6379',
    REDIS_PASSWORD: redisPassword,
    SOCKET_REDIS_DB: '0',
    RATE_LIMIT_REDIS_ENABLED: 'true',
    RATE_LIMIT_REDIS_DB: '1',
  });
  assert.equal(valid.database, 0);
  assert.equal(valid.enabled, true);
});

test('Rate limiter fails closed with 503 on outage-sensitive policies when Redis is unreachable', async () => {
  const rl = core.createRateLimitService({
    createClient,
    configuration: core.rateLimitConfig({
      RATE_LIMIT_REDIS_ENABLED: 'true',
      RATE_LIMIT_REDIS_HOST: '127.0.0.1',
      RATE_LIMIT_REDIS_PORT: '6399',
      RATE_LIMIT_REDIS_PASSWORD: redisPassword,
      RATE_LIMIT_REDIS_CONNECT_TIMEOUT_MS: '100',
      RATE_LIMIT_NAMESPACE: 'ci-failclosed-' + Date.now(),
    }),
  });
  assert.equal(await rl.start(), false);
  try {
    const decision = await rl.consume('otp-verify', '198.51.100.1', {
      limit: 5,
      windowMs: 60000,
      failureMode: 'fail-closed',
    });
    assert.equal(decision.allowed, false);
    assert.equal(decision.failClosed, true);
    assert.equal(decision.source, 'fail-closed');
  } finally {
    await rl.close();
  }
});

test('Live Redis cache coalescing, distributed rate limit across replicas, and cross-replica Socket.IO delivery', { skip: !redisHost }, async (t) => {
  const ns = 'ci-int-' + Date.now();
  const cacheA = core.createCache({
    createClient,
    configuration: core.config({
      REDIS_ENABLED: 'true',
      REDIS_HOST: redisHost,
      REDIS_PORT: String(redisPort),
      REDIS_PASSWORD: redisPassword,
      REDIS_DB: '0',
      CACHE_NAMESPACE: ns + '-cache',
    }),
  });
  const cacheB = core.createCache({
    createClient,
    configuration: core.config({
      REDIS_ENABLED: 'true',
      REDIS_HOST: redisHost,
      REDIS_PORT: String(redisPort),
      REDIS_PASSWORD: redisPassword,
      REDIS_DB: '0',
      CACHE_NAMESPACE: ns + '-cache',
    }),
  });
  const rlA = core.createRateLimitService({
    createClient,
    configuration: core.rateLimitConfig({
      RATE_LIMIT_REDIS_ENABLED: 'true',
      RATE_LIMIT_REDIS_HOST: redisHost,
      RATE_LIMIT_REDIS_PORT: String(redisPort),
      RATE_LIMIT_REDIS_PASSWORD: redisPassword,
      RATE_LIMIT_REDIS_DB: '1',
      RATE_LIMIT_NAMESPACE: ns + ':rl',
    }),
  });
  const rlB = core.createRateLimitService({
    createClient,
    configuration: core.rateLimitConfig({
      RATE_LIMIT_REDIS_ENABLED: 'true',
      RATE_LIMIT_REDIS_HOST: redisHost,
      RATE_LIMIT_REDIS_PORT: String(redisPort),
      RATE_LIMIT_REDIS_PASSWORD: redisPassword,
      RATE_LIMIT_REDIS_DB: '1',
      RATE_LIMIT_NAMESPACE: ns + ':rl',
    }),
  });

  t.after(async () => {
    await Promise.allSettled([cacheA.close(), cacheB.close(), rlA.close(), rlB.close()]);
  });

  assert.equal(await cacheA.start(), true);
  assert.equal(await cacheB.start(), true);
  assert.equal(await rlA.start(), true);
  assert.equal(await rlB.start(), true);

  // 1. Distributed cache coalescing & hit sharing across independent replicas
  let dbLoads = 0;
  const loadCity = async () => {
    dbLoads += 1;
    await new Promise((r) => setTimeout(r, 25));
    return [{ name: 'Pune' }];
  };
  const [resA, resB] = await Promise.all([
    cacheA.remember({ scope: 'cities', dimensions: { v: 1 }, ttlMs: 10000, load: loadCity }),
    cacheB.remember({ scope: 'cities', dimensions: { v: 1 }, ttlMs: 10000, load: loadCity }),
  ]);
  assert.equal(dbLoads, 1);
  assert.deepEqual(resA, [{ name: 'Pune' }]);
  assert.deepEqual(resB, [{ name: 'Pune' }]);

  // 2. Distributed rate limiting enforces global limit = 3 across replica A & B on Redis DB 1
  const key = '203.0.113.10';
  const d1 = await rlA.consume('login', key, { limit: 3, windowMs: 30000 });
  const d2 = await rlB.consume('login', key, { limit: 3, windowMs: 30000 });
  const d3 = await rlA.consume('login', key, { limit: 3, windowMs: 30000 });
  const d4 = await rlB.consume('login', key, { limit: 3, windowMs: 30000 });
  assert.equal(d1.allowed, true);
  assert.equal(d2.allowed, true);
  assert.equal(d3.allowed, true);
  assert.equal(d4.allowed, false);
  assert.equal(d4.source, 'redis');

  // 3. Cross-replica Socket.IO Redis adapter broadcasts event emitted on replica 1 to client on replica 2
  const srv1 = http.createServer();
  const srv2 = http.createServer();
  const io1 = new Server(srv1);
  const io2 = new Server(srv2);
  const sockCfg = socketRedisConfig({
    SOCKET_REDIS_ENABLED: 'true',
    SOCKET_REDIS_HOST: redisHost,
    SOCKET_REDIS_PORT: String(redisPort),
    SOCKET_REDIS_PASSWORD: redisPassword,
    SOCKET_REDIS_DB: '0',
    SOCKET_REDIS_KEY: ns + ':io',
    RATE_LIMIT_REDIS_ENABLED: 'true',
    RATE_LIMIT_REDIS_DB: '1',
  });
  const svc1 = createSocketRedisService(sockCfg);
  const svc2 = createSocketRedisService(sockCfg);
  let clientSock = null;

  t.after(async () => {
    if (clientSock) clientSock.close();
    io1.close();
    io2.close();
    await Promise.allSettled([
      svc1.close(),
      svc2.close(),
      new Promise((r) => srv1.close(r)),
      new Promise((r) => srv2.close(r)),
    ]);
  });

  const [att1, att2] = await Promise.all([svc1.attach(io1), svc2.attach(io2)]);
  assert.equal(att1.attached, true);
  assert.equal(att2.attached, true);

  await Promise.all([
    new Promise((r) => srv1.listen(0, '127.0.0.1', r)),
    new Promise((r) => srv2.listen(0, '127.0.0.1', r)),
  ]);
  const port2 = srv2.address().port;

  let resolveJoined;
  const joined = new Promise((resolve) => { resolveJoined = resolve; });
  io2.on('connection', async (sock) => {
    await sock.join('room:alpha');
    resolveJoined();
  });

  clientSock = ioClient(`http://127.0.0.1:${port2}`, { transports: ['websocket'], reconnection: false });
  await Promise.all([
    joined,
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Socket client connect timeout')), 5000);
      clientSock.once('connect', () => { clearTimeout(timer); resolve(); });
      clientSock.once('connect_error', (err) => { clearTimeout(timer); reject(err); });
    }),
  ]);

  // Give adapter subscription join 150ms to propagate through Redis
  await new Promise((r) => setTimeout(r, 150));

  const received = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Cross-replica socket delivery timeout')), 5000);
    clientSock.once('cross:event', (payload) => { clearTimeout(timer); resolve(payload); });
  });
  io1.to('room:alpha').emit('cross:event', { ok: true, via: 'redis-adapter' });
  assert.deepEqual(await received, { ok: true, via: 'redis-adapter' });
});
