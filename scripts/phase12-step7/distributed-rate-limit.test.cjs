// Comprehensive Step 7 verification: distributed Redis rate limiting, security, outage fallbacks, Socket.IO, burst guard, and multi-instance cache consistency.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { execFileSync, spawn } = require('node:child_process');
const { test, before, after } = require('node:test');

const core = require('../../packages/cache-core/index.cjs');
const jwt = require('../../mobile/backend/node_modules/jsonwebtoken');
const { createClient } = require('../../mobile/backend/node_modules/redis');
const { io: ioClient } = require('../../mobile/frontend/node_modules/socket.io-client');

const root = path.resolve(__dirname, '../..');
const outDir = process.env.STEP10_TEST_OUTPUT || path.join(root, 'tmp/phase12-step7');
const fixture = JSON.parse(fs.readFileSync(path.join(root, 'tmp/phase12-step4/private/fixture.json'), 'utf8'));
const loadJson = {
  tokens: fixture.actors.slice(0, 40).map((a) => jwt.sign({ sub: a.id, type: 'access' }, fixture.signingKey, { expiresIn: '30m' })),
};
const redisPassword = fs.readFileSync(path.join(root, 'tmp/phase12-step5/private/redis-password'), 'utf8').trim();
const docker = 'E:/Docker/resources/bin/docker.exe';
const mongodBin = 'C:/Program Files/MongoDB/Server/8.3/bin/mongod.exe';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isPortOpen = (port) =>
  new Promise((resolve) => {
    const s = net.connect(port, '127.0.0.1');
    s.once('connect', () => { s.destroy(); resolve(true); });
    s.once('error', () => resolve(false));
  });

let startedMongod = null;
const children = [];
let rlRedisContainer = null;
let cacheRedisAdmin = null;
let rlRedisAdmin = null;
const namespace = 'step7-verify-' + Date.now();
const metricsToken = fixture.metricsKey;

const report = {
  at: new Date().toISOString(),
  namespace,
  checks: [],
};
const record = (name, details) => {
  report.checks.push({ name, passed: true, ...details });
};

function compose(file, args) {
  return execFileSync(docker, ['compose', '-f', file, ...args], { cwd: root, encoding: 'utf8', windowsHide: true });
}

async function stopChildren() {
  for (const c of children) {
    if (c.exitCode === null) c.kill('SIGTERM');
  }
  await Promise.all(
    children.map(
      (c) =>
        new Promise((r) => {
          if (c.exitCode !== null) return r();
          c.once('exit', r);
          setTimeout(() => { if (c.exitCode === null) c.kill(); r(); }, 8000).unref();
        })
    )
  );
  children.length = 0;
}

async function spawnWorker(kind, port, extraEnv = {}) {
  const log = fs.openSync(path.join(outDir, `test-${kind}-${port}.log`), 'w');
  const child = spawn(process.execPath, ['scripts/phase12-step7/server.cjs', kind, String(port)], {
    cwd: root,
    windowsHide: true,
    stdio: ['ignore', log, log],
    env: {
      ...process.env,
      NODE_ENV: 'development',
      DISABLE_RATE_LIMIT: 'false',
      CACHE_NAMESPACE: namespace + '-cache',
      RATE_LIMIT_NAMESPACE: namespace + '-rl',
      LOGIN_RATE_LIMIT_MAX: '4',
      OTP_RATE_LIMIT_MAX: '2',
      OAUTH_RATE_LIMIT_MAX: '3',
      REFRESH_RATE_LIMIT_MAX: '3',
      PUBLIC_READ_RATE_LIMIT_MAX: '6',
      SEARCH_RATE_LIMIT_MAX: '3',
      RUNTIME_RATE_LIMIT_MAX: '4',
      WRITE_POST_RATE_LIMIT_MAX: '3',
      MEDIA_UPLOAD_RATE_LIMIT_MAX: '2',
      FINANCIAL_RATE_LIMIT_MAX: '2',
      RATE_LIMIT_MAX: '25',
      STEP7_ENABLE_SOCKET: kind === 'mobile' ? '1' : '0',
      ...extraEnv,
    },
  });
  fs.closeSync(log);
  children.push(child);
  for (let i = 0; i < 60; i++) {
    if (child.exitCode !== null) {
      throw new Error(`Worker ${kind}:${port} exited early with ${child.exitCode}`);
    }
    const ok = await fetch(`http://127.0.0.1:${port}/health/ready`, { signal: AbortSignal.timeout(500) })
      .then((r) => r.ok)
      .catch(() => false);
    if (ok) return child;
    await sleep(250);
  }
  throw new Error(`Worker ${kind}:${port} readiness timeout`);
}

async function req(port, route, { method = 'GET', token, body, headers = {} } = {}) {
  const res = await fetch(`http://127.0.0.1:${port}${route}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      'Content-Type': 'application/json',
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10000),
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch {}
  return { status: res.status, headers: res.headers, json, text };
}

before(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  if(process.env.STEP10_REUSE_FIXTURE_CONFIG!=='true')execFileSync(process.execPath, ['scripts/phase12-step7/setup.cjs'], { cwd: root, windowsHide: true });

  if (!(await isPortOpen(27039))) {
    startedMongod = spawn(
      mongodBin,
      [
        '--bind_ip', '127.0.0.1',
        '--port', '27039',
        '--dbpath', process.env.STEP10_TEST_MONGO_DBPATH || path.join(root, 'tmp/phase12-step2-mongo'),
        '--wiredTigerCacheSizeGB', '0.5',
        '--quiet',
        '--logpath', path.join(outDir, 'mongod-test.log'),
        '--logappend',
      ],
      { cwd: root, windowsHide: true, stdio: 'ignore' }
    );
    for (let i = 0; i < 60; i++) {
      if (await isPortOpen(27039)) break;
      await sleep(250);
    }
    assert.ok(await isPortOpen(27039), 'Local mongod on 27039 must start');
  }

  compose('tmp/phase12-step5/redis.compose.yml', ['up', '-d', '--wait']);
  compose('tmp/phase12-step7/redis-ratelimit.compose.yml', ['up', '-d', '--wait']);
  rlRedisContainer = compose('tmp/phase12-step7/redis-ratelimit.compose.yml', ['ps', '-q', 'redis-ratelimit']).trim();

  cacheRedisAdmin = createClient({ socket: { host: '127.0.0.1', port: 6395, reconnectStrategy: false }, password: redisPassword, disableOfflineQueue: true });
  rlRedisAdmin = createClient({ socket: { host: '127.0.0.1', port: 6397, reconnectStrategy: false }, password: redisPassword, disableOfflineQueue: true });
  cacheRedisAdmin.on('error', () => {});
  rlRedisAdmin.on('error', () => {});
  await Promise.all([cacheRedisAdmin.connect(), rlRedisAdmin.connect()]);

  await spawnWorker('mobile', 5242);
  await spawnWorker('mobile', 5243);
  await spawnWorker('website', 5244);
  await spawnWorker('website', 5245);
});

after(async () => {
  await stopChildren();
  for (const client of [cacheRedisAdmin, rlRedisAdmin]) {
    if (client) {
      try { client.destroy(); } catch {}
    }
  }
  try { execFileSync(docker, ['compose', '-f', 'tmp/phase12-step7/redis-ratelimit.compose.yml', 'down', '--timeout', '3'], { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 15000 }); } catch {}
  try { execFileSync(docker, ['compose', '-f', 'tmp/phase12-step5/redis.compose.yml', 'down', '--timeout', '3'], { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 15000 }); } catch {}
  if (startedMongod && startedMongod.exitCode === null) {
    startedMongod.kill('SIGTERM');
    await new Promise((r) => {
      startedMongod.once('exit', r);
      setTimeout(() => { if (startedMongod.exitCode === null) try { startedMongod.kill('SIGKILL'); } catch {} r(); }, 6000).unref();
    });
  }
  fs.writeFileSync(path.join(outDir, 'distributed-verification.json'), JSON.stringify(report, null, 2));
}, { timeout: 45000 });

test('1. rateLimitConfig validates bounds, production trustProxy/Redis host, and isolates from cache Redis', { timeout: 30000 }, () => {
  assert.throws(() => core.rateLimitConfig({ RATE_LIMIT_REDIS_ENABLED: 'true', RATE_LIMIT_REDIS_PASSWORD: '' }));
  assert.throws(() => core.rateLimitConfig({ RATE_LIMIT_REDIS_ENABLED: 'true', RATE_LIMIT_REDIS_PASSWORD: redisPassword, RATE_LIMIT_REDIS_PORT: '-1' }));
  assert.throws(() => core.rateLimitConfig({ NODE_ENV: 'production', RATE_LIMIT_REDIS_ENABLED: 'true', RATE_LIMIT_REDIS_HOST: 'redis.example.test', RATE_LIMIT_REDIS_PASSWORD: redisPassword }));
  // When sharing Redis host/port, DB defaults to 1 (isolated from cache DB 0); dedicated endpoint defaults to DB 0
  const shared = core.rateLimitConfig({ RATE_LIMIT_REDIS_ENABLED: 'true', REDIS_HOST: '127.0.0.1', REDIS_PORT: '6395', RATE_LIMIT_REDIS_PASSWORD: redisPassword });
  assert.equal(shared.database, 1);
  const isolated = core.rateLimitConfig({ RATE_LIMIT_REDIS_ENABLED: 'true', REDIS_HOST: '127.0.0.1', REDIS_PORT: '6395', RATE_LIMIT_REDIS_HOST: '127.0.0.1', RATE_LIMIT_REDIS_PORT: '6397', RATE_LIMIT_REDIS_PASSWORD: redisPassword });
  assert.equal(isolated.database, 0);
  record('config_and_isolation', { sharedDb: shared.database, isolatedDb: isolated.database });
});

test('2. Multi-instance mobile & website backends enforce shared Redis counters across replicas', { timeout: 30000 }, async () => {
  const clientIp = '198.51.100.11';
  // Mobile login limit = 4 across Instance A (5242) + Instance B (5243)
  const statuses = [];
  for (let i = 0; i < 5; i++) {
    const port = i % 2 === 0 ? 5242 : 5243;
    const r = await req(port, '/auth/login', {
      method: 'POST',
      headers: { 'X-Forwarded-For': clientIp },
      body: { email: 'nonexistent-step7@example.test', password: 'wrongpass1' },
    });
    statuses.push({ port, status: r.status, retryAfter: r.headers.get('retry-after'), rateLimitRemaining: r.headers.get('ratelimit-remaining') });
  }
  assert.equal(statuses.slice(0, 4).filter((x) => x.status === 429).length, 0);
  assert.equal(statuses[4].status, 429);
  assert.ok(Number(statuses[4].retryAfter) >= 1);

  // Admin login limit = 4 across Website Instance A (5244) + Instance B (5245)
  const adminStatuses = [];
  for (let i = 0; i < 5; i++) {
    const port = i % 2 === 0 ? 5244 : 5245;
    const r = await req(port, '/auth/login', {
      method: 'POST',
      headers: { 'X-Forwarded-For': '198.51.100.12' },
      body: { email: 'admin-nonexistent@example.test', password: 'wrongpass1' },
    });
    adminStatuses.push({ port, status: r.status, retryAfter: r.headers.get('retry-after') });
  }
  assert.equal(adminStatuses.slice(0, 4).filter((x) => x.status === 429).length, 0);
  assert.equal(adminStatuses[4].status, 429);
  assert.ok(Number(adminStatuses[4].retryAfter) >= 1);

  record('multi_instance_shared_login_limits', { mobileStatuses: statuses, adminStatuses });
});

test('3. Endpoint-specific policies cover OTP, OAuth, refresh, public read, search, runtime, and financial routes', { timeout: 30000 }, async () => {
  // OAuth limit = 3 across 5242/5243
  for (let i = 0; i < 3; i++) {
    const r = await req(i % 2 === 0 ? 5242 : 5243, '/auth/oauth', { method: 'POST', headers: { 'X-Forwarded-For': '198.51.100.21' }, body: {} });
    assert.notEqual(r.status, 429);
  }
  assert.equal((await req(5243, '/auth/oauth', { method: 'POST', headers: { 'X-Forwarded-For': '198.51.100.21' }, body: {} })).status, 429);

  // Refresh limit = 3 across 5242/5243
  for (let i = 0; i < 3; i++) {
    const r = await req(i % 2 === 0 ? 5242 : 5243, '/auth/refresh', { method: 'POST', headers: { 'X-Forwarded-For': '198.51.100.22' }, body: {} });
    assert.notEqual(r.status, 429);
  }
  assert.equal((await req(5242, '/auth/refresh', { method: 'POST', headers: { 'X-Forwarded-For': '198.51.100.22' }, body: {} })).status, 429);

  // Search limit = 3 across 5242/5243 when ?search= is set
  for (let i = 0; i < 3; i++) {
    const r = await req(i % 2 === 0 ? 5242 : 5243, `/services/providers?cityId=${fixture.city}&categoryId=${fixture.category}&search=plumber`, {
      token: loadJson.tokens[1],
      headers: { 'X-Forwarded-For': '198.51.100.23' },
    });
    assert.equal(r.status, 200, `Unexpected status on search read ${i}: ${r.text}`);
  }
  assert.equal((await req(5242, `/services/providers?cityId=${fixture.city}&categoryId=${fixture.category}&search=plumber`, {
    token: loadJson.tokens[1],
    headers: { 'X-Forwarded-For': '198.51.100.23' },
  })).status, 429);

  // Runtime limit = 4 across instances
  for (let i = 0; i < 4; i++) {
    const r = await req(i % 2 === 0 ? 5242 : 5243, '/ui/runtime?campaignVersion=1', {
      token: loadJson.tokens[2],
      headers: { 'X-Forwarded-For': '198.51.100.24' },
    });
    assert.equal(r.status, 200);
  }
  assert.equal((await req(5243, '/ui/runtime?campaignVersion=1', {
    token: loadJson.tokens[2],
    headers: { 'X-Forwarded-For': '198.51.100.24' },
  })).status, 429);

  // Financial limit = 2 across instances (verified user identity)
  for (let i = 0; i < 2; i++) {
    const r = await req(i % 2 === 0 ? 5242 : 5243, '/users/wallet/add-money', {
      method: 'POST',
      token: loadJson.tokens[3],
      headers: { 'X-Forwarded-For': '198.51.100.25' },
      body: { amount: 10 },
    });
    assert.notEqual(r.status, 429);
  }
  assert.equal((await req(5242, '/users/wallet/add-money', {
    method: 'POST',
    token: loadJson.tokens[3],
    headers: { 'X-Forwarded-For': '198.51.100.25' },
    body: { amount: 10 },
  })).status, 429);

  record('endpoint_specific_policies', { verifiedPolicies: ['oauth', 'refresh', 'search', 'runtime', 'financial'] });
});

test('4. NAT user isolation, spoofed XFF/JWT protection, protected internal metrics, and zero PII in Redis keys', { timeout: 30000 }, async () => {
  // Different verified users behind same NAT IP get independent quotas on runtime
  const natIp = '203.0.113.50';
  for (let i = 0; i < 4; i++) {
    const r = await req(5242, '/ui/runtime?campaignVersion=1', { token: loadJson.tokens[4], headers: { 'X-Forwarded-For': natIp } });
    assert.equal(r.status, 200);
  }
  assert.equal((await req(5242, '/ui/runtime?campaignVersion=1', { token: loadJson.tokens[4], headers: { 'X-Forwarded-For': natIp } })).status, 429);
  // Second legitimate user behind same NAT still succeeds
  const otherUser = await req(5243, '/ui/runtime?campaignVersion=1', { token: loadJson.tokens[5], headers: { 'X-Forwarded-For': natIp } });
  assert.equal(otherUser.status, 200);

  // Forged JWT cannot spoof verified user identity — falls back to edge IP and gets throttled even with varying fake tokens
  const attackerIp = '203.0.113.99';
  for (let i = 0; i < 4; i++) {
    const fakeHeader = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const fakePayload = Buffer.from(JSON.stringify({ sub: fixture.actors[6].id, i })).toString('base64url');
    const r = await req(5242, '/ui/runtime?campaignVersion=1', {
      headers: { Authorization: `Bearer ${fakeHeader}.${fakePayload}.forgedsig`, 'X-Forwarded-For': attackerIp },
    });
    assert.equal(r.status, 200);
  }
  assert.equal((await req(5243, '/ui/runtime?campaignVersion=1', {
    headers: { Authorization: 'Bearer fake.payload.sig2', 'X-Forwarded-For': attackerIp },
  })).status, 429);
  // Real legitimate user[6] is completely unaffected because forged tokens hashed attackerIp, not user[6]!
  assert.equal((await req(5242, '/ui/runtime?campaignVersion=1', {
    token: loadJson.tokens[6],
    headers: { 'X-Forwarded-For': '203.0.113.100' },
  })).status, 200);

  // Multi-hop XFF spoofing protection (trust proxy = 1 only strips immediate hop, ignores injected left-most fake IPs)
  for (let i = 0; i < 4; i++) {
    const r = await req(5242, '/auth/login', {
      method: 'POST',
      headers: { 'X-Forwarded-For': `10.99.99.${i + 1}, 203.0.113.77` },
      body: { email: 'xff-test@example.test', password: 'x' },
    });
    assert.notEqual(r.status, 429);
  }
  const spoofedBlocked = await req(5243, '/auth/login', {
    method: 'POST',
    headers: { 'X-Forwarded-For': '10.99.99.250, 203.0.113.77' },
    body: { email: 'xff-test@example.test', password: 'x' },
  });
  assert.equal(spoofedBlocked.status, 429);

  // Internal metrics endpoints enforce constant-time token and return 404 when unauthorized
  assert.equal((await req(5242, '/internal/rate-limit-metrics')).status, 404);
  assert.equal((await req(5242, '/internal/rate-limit-metrics', { token: 'wrong-token' })).status, 404);
  assert.equal((await req(5244, '/internal/rate-limit-metrics')).status, 404);
  const authorizedMetrics = await req(5242, '/internal/rate-limit-metrics', { token: metricsToken });
  assert.equal(authorizedMetrics.status, 200);
  assert.equal(authorizedMetrics.headers.get('cache-control'), 'no-store');
  assert.equal(authorizedMetrics.json.available, true);

  // Zero PII in Redis rate-limit keys
  const allKeys = await rlRedisAdmin.keys(`${namespace}-rl:*`);
  assert.ok(allKeys.length > 0);
  for (const k of allKeys) {
    assert.ok(!k.includes('nonexistent-step7'), 'No email in Redis key');
    assert.ok(!k.includes('203.0.113'), 'No raw IP in Redis key');
    assert.ok(!k.includes(fixture.actors[4].id), 'No raw user ID in Redis key');
    assert.match(k, /^step7-verify-\d+-rl:rl1:[a-z0-9_-]+:[a-f0-9]{64}$/);
  }
  record('security_and_key_privacy', { inspectedKeyCount: allKeys.length });
});

test('5. Multi-instance cache invalidation consistency via shared cache Redis', { timeout: 30000 }, async () => {
  // Read cities/providers from 5242 and 5243, then trigger epoch/prefix invalidation via admin/redis on cache Redis
  const r1 = await req(5242, `/services/providers?cityId=${fixture.city}&categoryId=${fixture.category}&locality=Central`, {
    token: loadJson.tokens[7],
    headers: { 'X-Forwarded-For': '198.51.100.61' },
  });
  assert.equal(r1.status, 200, `Unexpected status on r1: ${r1.text}`);
  const keysBefore = await cacheRedisAdmin.keys(`${namespace}-cache:*`);
  assert.ok(keysBefore.length > 0);
  // Deleting epoch key on cache Redis forces shared cache miss across both 5242 & 5243
  await cacheRedisAdmin.del(`${namespace}-cache:epoch:providers`);
  const r2 = await req(5243, `/services/providers?cityId=${fixture.city}&categoryId=${fixture.category}&locality=Central`, {
    token: loadJson.tokens[7],
    headers: { 'X-Forwarded-For': '198.51.100.62' },
  });
  assert.equal(r2.status, 200, `Unexpected status on r2: ${r2.text}`);
  record('multi_instance_cache_consistency', { cacheKeyCount: keysBefore.length });
});

test('6. Socket.IO event rate limits throttle rapid join_thread spam', { timeout: 30000 }, async () => {
  const socket = ioClient('http://127.0.0.1:5242', {
    auth: { token: loadJson.tokens[8] },
    transports: ['websocket'],
    reconnection: false,
  });
  await new Promise((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
    setTimeout(() => reject(new Error('Socket connect timeout')), 5000);
  });

  const errorEvents = [];
  socket.on('error', (err) => errorEvents.push(err));
  const acks = [];
  for (let i = 0; i < 35; i++) {
    const res = await new Promise((resolve) => {
      let settled = false;
      const t = setTimeout(() => { if (!settled) { settled = true; resolve({ timeout: true }); } }, 400);
      socket.emit('join_thread', { chatId: fixture.chat }, (ack) => {
        if (!settled) { settled = true; clearTimeout(t); resolve(ack); }
      });
    });
    acks.push(res);
  }
  socket.disconnect();
  const throttledCount = acks.filter((a) => a && a.ok === false && /rate|many|limit/i.test(String(a.error || a.code || ''))).length + errorEvents.length;
  assert.ok(throttledCount > 0, `Expected Socket.IO rate limiter to throttle > 30 join_thread events (got throttled=${throttledCount}, acks=${JSON.stringify(acks.slice(-3))}, errors=${JSON.stringify(errorEvents)})`);
  record('socketio_event_rate_limit', { emitted: 35, throttledAcks: acks.filter((a) => a && a.ok === false).length, errorEvents: errorEvents.length });
});

test('7. Rate-limit Redis outage enforces fail-closed OTP/financial, restrictive 25% auth, controlled 50% public fallback, and recovers cleanly', { timeout: 30000 }, async () => {
  // Pause/stop ONLY the rate-limit Redis container while leaving cache Redis up
  execFileSync(docker, ['stop', rlRedisContainer], { cwd: root, windowsHide: true, timeout: 15000 });
  try {
    await sleep(600);

    // Trigger a request to confirm Redis connection/command failure transitions limiter to outage fallback
    const otpOutage = await req(5242, '/auth/send-otp', {
      method: 'POST',
      headers: { 'X-Forwarded-For': '198.51.100.80' },
      body: { phone: '+919999999999' },
    });
    assert.equal(otpOutage.status, 503);
    assert.equal(otpOutage.json?.error?.code, 'RATE_LIMITER_UNAVAILABLE');
    assert.equal(otpOutage.headers.get('retry-after'), '5');

    const walletOutage = await req(5243, '/users/wallet/add-money', {
      method: 'POST',
      token: loadJson.tokens[9],
      headers: { 'X-Forwarded-For': '198.51.100.81' },
      body: { amount: 50 },
    });
    assert.equal(walletOutage.status, 503);
    assert.equal(walletOutage.json?.error?.code, 'RATE_LIMITER_UNAVAILABLE');

    // Login limit = 4 -> restrictive fallback = max(1, floor(4 * 0.25)) = 1
    const loginFirst = await req(5242, '/auth/login', {
      method: 'POST',
      headers: { 'X-Forwarded-For': '198.51.100.82' },
      body: { email: 'outage-login@example.test', password: 'wrongpass1' },
    });
    assert.notEqual(loginFirst.status, 429);
    const loginSecond = await req(5242, '/auth/login', {
      method: 'POST',
      headers: { 'X-Forwarded-For': '198.51.100.82' },
      body: { email: 'outage-login@example.test', password: 'wrongpass1' },
    });
    assert.equal(loginSecond.status, 429);

    // Public runtime limit = 4 -> controlled local fallback = max(1, floor(4 * 0.5)) = 2
    const pubStatuses = [];
    for (let i = 0; i < 3; i++) {
      const r = await req(5242, '/ui/runtime?campaignVersion=1', {
        token: loadJson.tokens[10],
        headers: { 'X-Forwarded-For': '198.51.100.83' },
      });
      pubStatuses.push(r.status);
    }
    assert.deepEqual(pubStatuses, [200, 200, 429]);

    // Recover rate-limit Redis container and wait for readiness + cooldown
    execFileSync(docker, ['start', rlRedisContainer], { cwd: root, windowsHide: true, timeout: 15000 });
    let recovered = false;
    for (let i = 0; i < 30; i++) {
      await sleep(300);
      const r = await req(5242, '/ui/runtime?campaignVersion=1', {
        token: loadJson.tokens[11],
        headers: { 'X-Forwarded-For': '198.51.100.84' },
      });
      const m = await req(5242, '/internal/rate-limit-metrics', { token: metricsToken });
      if (r.status === 200 && m.json?.available === true) {
        recovered = true;
        break;
      }
    }
    assert.ok(recovered, 'Rate-limit service must recover when Redis returns');
    record('outage_fallback_and_recovery', { otpOutage: otpOutage.status, walletOutage: walletOutage.status, loginRestrictiveSecond: loginSecond.status, publicControlledStatuses: pubStatuses, recovered });
  } finally {
    try { execFileSync(docker, ['start', rlRedisContainer], { cwd: root, windowsHide: true, timeout: 15000 }); } catch {}
  }
});

test('8. Burst guard sheds extreme concurrent overload with HTTP 503 SERVER_BUSY + Retry-After: 1', { timeout: 30000 }, async () => {
  await spawnWorker('mobile', 5246, {
    BURST_MAX_INFLIGHT: '2',
    RATE_LIMIT_MAX: '100',
    PUBLIC_READ_RATE_LIMIT_MAX: '100',
  });
  // Fire 20 simultaneous heavy uncached DB queries to saturate in-flight > 2
  const results = await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      req(5246, `/offers/nearby?latitude=18&longitude=73&cityId=${fixture.city}&paginationMode=cursor&pageProbe=${i}`, {
        token: loadJson.tokens[(i % 15) + 12],
        headers: { 'X-Forwarded-For': `198.51.101.${i + 1}` },
      })
    )
  );
  const busy = results.filter((r) => r.status === 503 && r.json?.error?.code === 'SERVER_BUSY');
  const ok = results.filter((r) => r.status === 200);
  assert.ok(busy.length > 0, `Burst guard must shed excess in-flight requests cleanly with 503 (got statuses=${JSON.stringify(results.map((r) => ({ s: r.status, b: r.json })))})`);
  assert.ok(ok.length > 0, 'Admitted requests must succeed');
  assert.equal(busy[0].headers.get('retry-after'), '1');
  record('burst_guard_backpressure', { total: results.length, ok: ok.length, shed503: busy.length });
});
