// Step 9 Socket.IO Redis Adapter, Separation, Failover, Readiness Gate, and Cross-Instance Sync Verification.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { execFileSync, spawn } = require('node:child_process');
const { test, before, after } = require('node:test');

const jwt = require('../../mobile/backend/node_modules/jsonwebtoken');
const mongoose = require('../../mobile/backend/node_modules/mongoose');
const { io: ioClient } = require('../../mobile/frontend/node_modules/socket.io-client');
const { socketRedisConfig } = require('../../mobile/backend/src/config/redisSocket');

const root = path.resolve(__dirname, '../..');
const outDir = process.env.STEP10_TEST_OUTPUT || path.join(root, 'tmp/phase12-step9');
const fixture = JSON.parse(fs.readFileSync(path.join(root, 'tmp/phase12-step4/private/fixture.json'), 'utf8'));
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

const tokenFor = (id) => jwt.sign({ sub: id, type: 'access' }, fixture.signingKey, { expiresIn: '30m' });

let startedMongod = null;
let cacheContainer = null;
const children = [];
const report = { at: new Date().toISOString(), checks: [] };
const namespace = 'step9-sock-' + Date.now();

async function spawnWorker(port, extraEnv = {}, waitForReady = true) {
  const log = fs.openSync(path.join(outDir, `sock-worker-${port}.log`), 'w');
  const child = spawn(process.execPath, ['scripts/phase12-step9/worker.cjs', 'mobile', String(port)], {
    cwd: root,
    windowsHide: true,
    stdio: ['ignore', log, log],
    env: {
      ...process.env,
      NODE_ENV: 'development',
      DISABLE_RATE_LIMIT: 'false',
      CACHE_NAMESPACE: namespace + '-cache',
      RATE_LIMIT_NAMESPACE: namespace + '-rl',
      SOCKET_REDIS_KEY: namespace + '-io',
      ...extraEnv,
    },
  });
  fs.closeSync(log);
  children.push(child);
  if (waitForReady) {
    for (let i = 0; i < 60; i++) {
      if (child.exitCode !== null) throw new Error(`Worker ${port} exited early (${child.exitCode})`);
      const ok = await fetch(`http://127.0.0.1:${port}/health/ready`, { signal: AbortSignal.timeout(500) })
        .then((r) => r.ok)
        .catch(() => false);
      if (ok) return child;
      await sleep(250);
    }
    throw new Error(`Worker ${port} readiness timeout`);
  }
  return child;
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
          setTimeout(() => { if (c.exitCode === null) try { c.kill('SIGKILL'); } catch {} r(); }, 8000).unref();
        })
    )
  );
  children.length = 0;
}

function connectSocket(port, token) {
  return new Promise((resolve, reject) => {
    const sock = ioClient(`http://127.0.0.1:${port}`, {
      auth: { token },
      transports: ['websocket'],
      reconnection: false,
    });
    const t = setTimeout(() => reject(new Error(`Socket connect timeout on ${port}`)), 5000);
    sock.once('connect', () => { clearTimeout(t); resolve(sock); });
    sock.once('connect_error', (err) => { clearTimeout(t); reject(err); });
  });
}

function emitAck(sock, event, payload) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`Ack timeout for ${event}`)), 5000);
    sock.emit(event, payload, (ack) => {
      clearTimeout(t);
      resolve(ack);
    });
  });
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
        '--logpath', path.join(outDir, 'mongod-sock.log'),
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

  execFileSync(docker, ['compose', '-f', 'tmp/phase12-step5/redis.compose.yml', 'up', '-d', '--wait'], { cwd: root, windowsHide: true });
  execFileSync(docker, ['compose', '-f', 'tmp/phase12-step7/redis-ratelimit.compose.yml', 'up', '-d', '--wait'], { cwd: root, windowsHide: true });
  cacheContainer = execFileSync(docker, ['compose', '-f', 'tmp/phase12-step5/redis.compose.yml', 'ps', '-q', 'redis'], { cwd: root, encoding: 'utf8', windowsHide: true }).trim();

  await spawnWorker(5262);
  await spawnWorker(5263);
}, { timeout: 60000 });

after(async () => {
  await stopChildren();
  await mongoose.disconnect().catch(() => {});
  if (cacheContainer) {
    try { execFileSync(docker, ['start', cacheContainer], { cwd: root, windowsHide: true, timeout: 10000 }); } catch {}
  }
  try { execFileSync(docker, ['compose', '-f', 'tmp/phase12-step7/redis-ratelimit.compose.yml', 'down', '--timeout', '3'], { cwd: root, windowsHide: true, timeout: 15000 }); } catch {}
  try { execFileSync(docker, ['compose', '-f', 'tmp/phase12-step5/redis.compose.yml', 'down', '--timeout', '3'], { cwd: root, windowsHide: true, timeout: 15000 }); } catch {}
  if (startedMongod && startedMongod.exitCode === null) {
    startedMongod.kill('SIGTERM');
    await new Promise((r) => {
      startedMongod.once('exit', r);
      setTimeout(() => { if (startedMongod.exitCode === null) try { startedMongod.kill('SIGKILL'); } catch {} r(); }, 6000).unref();
    });
  }
  fs.writeFileSync(path.join(outDir, 'socket-adapter-verification.json'), JSON.stringify(report, null, 2));
}, { timeout: 45000 });

test('1. socketRedisConfig enforces password, production TLS, and separation from rate-limit Redis', { timeout: 15000 }, () => {
  assert.throws(() => socketRedisConfig({ SOCKET_REDIS_ENABLED: 'true', SOCKET_REDIS_PASSWORD: 'short' }));
  assert.throws(() => socketRedisConfig({
    NODE_ENV: 'production',
    SOCKET_REDIS_ENABLED: 'true',
    SOCKET_REDIS_HOST: 'pubsub.example.test',
    SOCKET_REDIS_PASSWORD: redisPassword,
  }));
  // Reject sharing the exact same host/port/DB as rate-limit Redis
  assert.throws(() => socketRedisConfig({
    SOCKET_REDIS_ENABLED: 'true',
    SOCKET_REDIS_HOST: '127.0.0.1',
    SOCKET_REDIS_PORT: '6397',
    SOCKET_REDIS_DB: '0',
    SOCKET_REDIS_PASSWORD: redisPassword,
    RATE_LIMIT_REDIS_ENABLED: 'true',
    RATE_LIMIT_REDIS_HOST: '127.0.0.1',
    RATE_LIMIT_REDIS_PORT: '6397',
    RATE_LIMIT_REDIS_DB: '0',
  }), /separate/);

  const valid = socketRedisConfig({
    REDIS_ENABLED: 'true',
    REDIS_HOST: '127.0.0.1',
    REDIS_PORT: '6395',
    REDIS_PASSWORD: redisPassword,
    RATE_LIMIT_REDIS_ENABLED: 'true',
    RATE_LIMIT_REDIS_HOST: '127.0.0.1',
    RATE_LIMIT_REDIS_PORT: '6397',
  });
  assert.equal(valid.enabled, true);
  assert.equal(valid.port, 6395);
  report.checks.push({ name: 'socket_redis_config_separation', passed: true });
});

test('2. Startup readiness gate blocks 503 while starting and flips 200 only once initialized', { timeout: 30000 }, async () => {
  await spawnWorker(5264, { STEP9_BIND_EARLY: '1', STEP9_HOLD_READY_MS: '1200' }, false);
  let sawStarting503 = false;
  let ready200 = false;
  for (let i = 0; i < 40; i++) {
    const r = await fetch('http://127.0.0.1:5264/health/ready', { signal: AbortSignal.timeout(500) }).catch(() => null);
    if (r) {
      const j = await r.json().catch(() => null);
      if (r.status === 503 && j?.status === 'starting') sawStarting503 = true;
      if (r.status === 200 && j?.status === 'ready') { ready200 = true; break; }
    }
    await sleep(150);
  }
  assert.ok(sawStarting503, 'Replicas must respond 503 starting during initialization before DB/adapter attach');
  assert.ok(ready200, 'Replicas must transition to 200 ready after initialization completes');
  report.checks.push({ name: 'startup_readiness_gate', passed: true, sawStarting503, ready200 });
});

test('3. Cross-instance chat synchronization, auth isolation, Mongo persistence, and zero duplicates', { timeout: 30000 }, async () => {
  const poster = fixture.actors[0].id;
  const applicant = fixture.actors[1].id;
  const outsider = fixture.actors[2].id;
  const sockA = await connectSocket(5262, tokenFor(poster));
  const sockB = await connectSocket(5263, tokenFor(applicant));
  const sockC = await connectSocket(5263, tokenFor(outsider));

  try {
    assert.equal((await emitAck(sockA, 'join_thread', { chatId: fixture.chat })).ok, true);
    assert.equal((await emitAck(sockB, 'join_thread', { chatId: fixture.chat })).ok, true);
    const outsiderJoin = await emitAck(sockC, 'join_thread', { chatId: fixture.chat });
    assert.equal(outsiderJoin.ok, false, 'Unauthorized user must be blocked from joining private chat thread');

    const receivedB = [];
    const threadUpdatedB = [];
    const receivedC = [];
    sockB.on('message:new', (msg) => receivedB.push(msg));
    sockB.on('thread:updated', (evt) => threadUpdatedB.push(evt));
    sockC.on('message:new', (msg) => receivedC.push(msg));
    sockC.on('thread:updated', (evt) => receivedC.push(evt));

    const marker = 'step9-cross-replica-' + Date.now();
    const sent = await emitAck(sockA, 'send_message', { chatId: fixture.chat, text: marker });
    assert.equal(sent.ok, true);
    assert.equal(sent.message.text, marker);

    await sleep(400);
    assert.equal(receivedB.filter((m) => m.text === marker).length, 1, 'Receiver on Replica B must get message exactly once');
    assert.ok(threadUpdatedB.some((u) => u.chatId === fixture.chat), 'User room thread:updated must propagate across replicas');
    assert.equal(receivedC.length, 0, 'Unauthorized user must receive zero cross-replica messages');

    // Verify MongoDB persistence
    await mongoose.connect(fixture.uri, { serverSelectionTimeoutMS: 5000 });
    const count = await mongoose.connection.db.collection('messages').countDocuments({ text: marker });
    assert.equal(count, 1, 'Authoritative message must be persisted once in MongoDB');
    report.checks.push({ name: 'cross_instance_chat_and_isolation', passed: true, deliveredCount: 1, leakedCount: 0, mongoPersisted: count });
  } finally {
    sockA.disconnect();
    sockB.disconnect();
    sockC.disconnect();
  }
});

test('4. Shared Redis socket rate limiting works independently of adapter Redis', { timeout: 30000 }, async () => {
  const actor = fixture.actors[15].id;
  const sock1 = await connectSocket(5262, tokenFor(actor));
  const sock2 = await connectSocket(5263, tokenFor(actor));
  try {
    // Emit 18 on 5262 + 18 on 5263 => 36 total > 30 join_thread/min limit across replicas
    const acks = [];
    for (let i = 0; i < 36; i++) {
      acks.push(await emitAck(i % 2 === 0 ? sock1 : sock2, 'join_thread', { chatId: fixture.chat }));
    }
    const throttled = acks.filter((a) => a && a.ok === false && a.error === 'RATE_LIMITED');
    assert.ok(throttled.length >= 5, `Expected cross-replica Socket.IO throttling on 36 events (got ${throttled.length})`);
    report.checks.push({ name: 'socket_cross_replica_rate_limit', passed: true, total: acks.length, throttled: throttled.length });
  } finally {
    sock1.disconnect();
    sock2.disconnect();
  }
});

test('5. Redis adapter outage degrades without crash, preserves Mongo writes, and recovers cross-replica sync', { timeout: 30000 }, async () => {
  const poster = fixture.actors[0].id;
  const applicant = fixture.actors[1].id;
  const sockA = await connectSocket(5262, tokenFor(poster));
  const sockB = await connectSocket(5263, tokenFor(applicant));

  try {
    assert.equal((await emitAck(sockA, 'join_thread', { chatId: fixture.chat })).ok, true);
    assert.equal((await emitAck(sockB, 'join_thread', { chatId: fixture.chat })).ok, true);

    execFileSync(docker, ['stop', cacheContainer], { cwd: root, windowsHide: true, timeout: 15000 });
    await sleep(500);

    // Send during Redis pub/sub outage: processes must stay alive and persist message in MongoDB
    const outageText = 'step9-outage-msg-' + Date.now();
    const sentDuringOutage = await emitAck(sockA, 'send_message', { chatId: fixture.chat, text: outageText });
    assert.equal(sentDuringOutage.ok, true, 'MongoDB persistent write must still succeed during adapter Redis outage');
    const persisted = await mongoose.connection.db.collection('messages').countDocuments({ text: outageText });
    assert.equal(persisted, 1);

    // Restart Redis and wait for both workers' adapter clients to report available=true
    execFileSync(docker, ['start', cacheContainer], { cwd: root, windowsHide: true, timeout: 15000 });
    let bothRecovered = false;
    let lastStates = null;
    for (let i = 0; i < 60; i++) {
      await sleep(300);
      const [m1, m2] = await Promise.all([
        fetch('http://127.0.0.1:5262/__internal/step9-metrics', { headers: { Authorization: 'Bearer ' + fixture.metricsKey } }).then((r) => r.json()).catch(() => null),
        fetch('http://127.0.0.1:5263/__internal/step9-metrics', { headers: { Authorization: 'Bearer ' + fixture.metricsKey } }).then((r) => r.json()).catch(() => null),
      ]);
      lastStates = { m1: m1?.socketAdapter, m2: m2?.socketAdapter };
      if (m1?.socketAdapter?.available && m2?.socketAdapter?.available) {
        bothRecovered = true;
        break;
      }
    }
    assert.ok(bothRecovered, `Socket.IO Redis adapter must recover automatically after Redis restarts (last=${JSON.stringify(lastStates)})`);

    // Confirm cross-replica broadcast works again cleanly
    await sleep(300);
    const receivedAfterRecovery = [];
    sockB.on('message:new', (msg) => receivedAfterRecovery.push(msg));
    const recoveryText = 'step9-recovery-msg-' + Date.now();
    const sentAfter = await emitAck(sockA, 'send_message', { chatId: fixture.chat, text: recoveryText });
    assert.equal(sentAfter.ok, true);
    await sleep(400);
    assert.equal(receivedAfterRecovery.filter((m) => m.text === recoveryText).length, 1);
    report.checks.push({ name: 'socket_redis_outage_and_recovery', passed: true, persistedDuringOutage: persisted, bothRecovered });
  } finally {
    try { execFileSync(docker, ['start', cacheContainer], { cwd: root, windowsHide: true, timeout: 10000 }); } catch {}
    sockA.disconnect();
    sockB.disconnect();
  }
});
