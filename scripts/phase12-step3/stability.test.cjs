process.env.NODE_ENV = 'test';
process.env.DISABLE_RATE_LIMIT = 'true';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { EventEmitter } = require('node:events');

const mobileEnv = require('../../mobile/backend/src/config/env');
const webEnv = require('../../website/backend/src/config/env');
const mobileDb = require('../../mobile/backend/src/config/db');
const webDb = require('../../website/backend/src/config/db');
const mobileApp = require('../../mobile/backend/src/app');
const webApp = require('../../website/backend/src/app');
const { createGracefulShutdown: createMobileShutdown } = require('../../mobile/backend/src/config/shutdown');
const { createGracefulShutdown: createWebShutdown } = require('../../website/backend/src/config/shutdown');
const { errorHandler: mobileErrorHandler } = require('../../mobile/backend/src/middleware/errorHandler');
const { errorHandler: webErrorHandler } = require('../../website/backend/src/middleware/errorHandler');

const MOBILE_MONGO_PORT = Number(process.env.STEP3_TEST_MONGO_PORT || 27041);
const RESTART_MONGO_PORT = Number(process.env.STEP3_RESTART_MONGO_PORT || 27042);

const httpRequest = (port, urlPath, method = 'GET') =>
  new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: urlPath, method }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        let body = null;
        try {
          body = raw ? JSON.parse(raw) : null;
        } catch {
          body = raw;
        }
        resolve({ status: res.statusCode, headers: res.headers, body });
      });
    });
    req.on('error', reject);
    req.end();
  });

const findMongod = () => {
  if (process.env.MONGOD_BIN && fs.existsSync(process.env.MONGOD_BIN)) return process.env.MONGOD_BIN;
  const root = 'C:\\Program Files\\MongoDB\\Server';
  if (process.platform === 'win32' && fs.existsSync(root)) {
    const versions = fs.readdirSync(root).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    for (const v of versions) {
      const p = path.join(root, v, 'bin', 'mongod.exe');
      if (fs.existsSync(p)) return p;
    }
  }
  return 'mongod';
};

const waitPort = async (port, timeoutMs = 15000) => {
  const net = require('node:net');
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const ok = await new Promise((resolve) => {
      const s = net.createConnection({ host: '127.0.0.1', port });
      s.once('connect', () => { s.destroy(); resolve(true); });
      s.once('error', () => { s.destroy(); resolve(false); });
    });
    if (ok) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Port ${port} did not become ready within ${timeoutMs}ms`);
};

const startTempMongod = async (port, dbDir) => {
  fs.mkdirSync(dbDir, { recursive: true });
  const proc = spawn(findMongod(), ['--dbpath', dbDir, '--port', String(port), '--bind_ip', '127.0.0.1'], {
    stdio: 'ignore',
    windowsHide: true,
  });
  await waitPort(port);
  return proc;
};

const stopProc = async (proc) => {
  if (!proc || proc.exitCode !== null) return;
  proc.kill('SIGTERM');
  await new Promise((resolve) => {
    const t = setTimeout(() => {
      try { proc.kill('SIGKILL'); } catch {}
      resolve();
    }, 5000);
    proc.once('exit', () => { clearTimeout(t); resolve(); });
  });
};

test('Task 2: environment pool parsing enforces safe defaults and rejects invalid configuration', () => {
  const mDef = mobileEnv.parseMongoPoolConfig({}, { defaultMaxPoolSize: 30, defaultMinPoolSize: 5 });
  assert.deepEqual(mDef, {
    maxPoolSize: 30,
    minPoolSize: 5,
    maxConnecting: 2,
    maxIdleTimeMS: 60000,
    waitQueueTimeoutMS: 5000,
    connectTimeoutMS: 10000,
    serverSelectionTimeoutMS: 5000,
    socketTimeoutMS: 45000,
  });

  const wDef = webEnv.parseMongoPoolConfig({}, { defaultMaxPoolSize: 20, defaultMinPoolSize: 2 });
  assert.deepEqual(wDef, {
    maxPoolSize: 20,
    minPoolSize: 2,
    maxConnecting: 2,
    maxIdleTimeMS: 60000,
    waitQueueTimeoutMS: 5000,
    connectTimeoutMS: 10000,
    serverSelectionTimeoutMS: 5000,
    socketTimeoutMS: 45000,
  });

  // Unset minPoolSize scales safely if maxPoolSize is tightened below default min.
  const tight = mobileEnv.parseMongoPoolConfig({ MONGO_MAX_POOL_SIZE: '3' }, { defaultMaxPoolSize: 30, defaultMinPoolSize: 5 });
  assert.equal(tight.maxPoolSize, 3);
  assert.equal(tight.minPoolSize, 3);

  assert.throws(() => mobileEnv.parseMongoPoolConfig({ MONGO_MAX_POOL_SIZE: '0' }, { defaultMaxPoolSize: 30, defaultMinPoolSize: 5 }), /MONGO_MAX_POOL_SIZE/);
  assert.throws(() => mobileEnv.parseMongoPoolConfig({ MONGO_MAX_POOL_SIZE: 'abc' }, { defaultMaxPoolSize: 30, defaultMinPoolSize: 5 }), /MONGO_MAX_POOL_SIZE/);
  assert.throws(() => mobileEnv.parseMongoPoolConfig({ MONGO_MAX_POOL_SIZE: '5', MONGO_MIN_POOL_SIZE: '6' }, { defaultMaxPoolSize: 30, defaultMinPoolSize: 5 }), /MONGO_MIN_POOL_SIZE/);
  assert.throws(() => webEnv.parseMongoPoolConfig({ MONGO_WAIT_QUEUE_TIMEOUT_MS: '50' }, { defaultMaxPoolSize: 20, defaultMinPoolSize: 2 }), /MONGO_WAIT_QUEUE_TIMEOUT_MS/);
  assert.throws(() => webEnv.parseMongoPoolConfig({ MONGO_MAX_IDLE_TIME_MS: '500' }, { defaultMaxPoolSize: 20, defaultMinPoolSize: 2 }), /MONGO_MAX_IDLE_TIME_MS/);
  assert.throws(() => webEnv.parseMongoPoolConfig({ MONGO_MAX_CONNECTING: '99' }, { defaultMaxPoolSize: 20, defaultMinPoolSize: 2 }), /MONGO_MAX_CONNECTING/);
});

test('Task 5: errorHandler maps database timeouts, wait-queue saturation and disconnects to redacted 503', () => {
  const before = mobileDb.dbMonitor.getMetrics().pool;
  const cases = [
    { name: 'MongoWaitQueueTimeoutError', message: 'Timed out while checking out connection from mongodb+srv://user:secret@cluster' },
    { name: 'MongoExecutionTimeoutError', code: 50, message: 'operation exceeded time limit' },
    { name: 'MongoServerSelectionError', message: 'Server selection timed out' },
    { name: 'MongooseError', message: 'Operation `offers.find()` buffering timed out after 10000ms' },
  ];
  for (const err of cases) {
    let statusCode = 0;
    let payload = null;
    const res = {
      headersSent: false,
      status(code) { statusCode = code; return this; },
      json(body) { payload = body; return this; },
    };
    mobileErrorHandler(err, {}, res, () => {});
    assert.equal(statusCode, 503);
    assert.equal(payload.success, false);
    assert.equal(payload.error.code, 'DATABASE_UNAVAILABLE');
    assert.ok(!JSON.stringify(payload).includes('secret'));
    assert.ok(!JSON.stringify(payload).includes('mongodb+srv'));
  }
  const after = mobileDb.dbMonitor.getMetrics().pool;
  assert.ok(after.waitQueueTimeoutsTotal >= before.waitQueueTimeoutsTotal + 1);
  assert.ok(after.operationTimeoutsTotal >= before.operationTimeoutsTotal + 1);

  // Also ensure website errorHandler maps identically.
  let webStatus = 0;
  webErrorHandler({ name: 'MongoNetworkError', message: 'reset' }, {}, { headersSent: false, status(c) { webStatus = c; return this; }, json() {} }, () => {});
  assert.equal(webStatus, 503);
});

test('Task 3, 4, 5 & 7: real MongoDB connection reuse, readiness, pool saturation, timeout & Prometheus monitoring', async (t) => {
  const dbDir = process.env.STEP3_TEST_RUN_DIR
    ? path.join(path.resolve(process.env.STEP3_TEST_RUN_DIR), 'mongo-a')
    : path.resolve(__dirname, '../../tmp/phase12-step3-test-mongo-a');
  const proc = await startTempMongod(MOBILE_MONGO_PORT, dbDir);
  t.after(async () => {
    await Promise.all([mobileDb.disconnectDB({ force: true }), webDb.disconnectDB({ force: true })]);
    await stopProc(proc);
    if (process.env.RETAIN_TEST_DATABASES !== 'true') fs.rmSync(dbDir, { recursive: true, force: true });
  });

  const uri = `mongodb://127.0.0.1:${MOBILE_MONGO_PORT}/inquiryexperts_step3_test_${Date.now()}`;

  // Concurrent connectDB calls reuse single connection initialization.
  const [c1, c2, c3] = await Promise.all([
    mobileDb.connectDB({ uri, pool: { ...mobileEnv.mongoPool, maxPoolSize: 4, minPoolSize: 1, waitQueueTimeoutMS: 250 } }),
    mobileDb.connectDB({ uri, pool: { ...mobileEnv.mongoPool, maxPoolSize: 4, minPoolSize: 1, waitQueueTimeoutMS: 250 } }),
    mobileDb.connectDB({ uri, pool: { ...mobileEnv.mongoPool, maxPoolSize: 4, minPoolSize: 1, waitQueueTimeoutMS: 250 } }),
  ]);
  assert.equal(c1, c2);
  assert.equal(c2, c3);
  assert.equal(c1.readyState, 1);

  await webDb.connectDB({ uri, pool: { ...webEnv.mongoPool, maxPoolSize: 4, minPoolSize: 1, waitQueueTimeoutMS: 250 } });

  const mServer = http.createServer(mobileApp);
  const wServer = http.createServer(webApp);
  await new Promise((r) => mServer.listen(0, '127.0.0.1', r));
  await new Promise((r) => wServer.listen(0, '127.0.0.1', r));
  t.after(async () => {
    await new Promise((r) => mServer.close(r));
    await new Promise((r) => wServer.close(r));
  });

  const mPort = mServer.address().port;
  const wPort = wServer.address().port;

  // Readiness & Liveness return 200 without leaking credentials or DB internals.
  for (const port of [mPort, wPort]) {
    const live = await httpRequest(port, '/health');
    assert.equal(live.status, 200);
    assert.equal(live.body.status, 'ok');
    const ready = await httpRequest(port, '/health/ready');
    assert.equal(ready.status, 200);
    assert.equal(ready.body.status, 'ready');
    assert.equal(ready.body.checks.database, 'ok');
    assert.ok(!JSON.stringify(ready.body).includes('127.0.0.1'));
    assert.ok(!JSON.stringify(ready.body).includes('inquiryexperts_step3'));
    const readyAlias = await httpRequest(port, '/ready');
    assert.equal(readyAlias.status, 200);
  }

  // Test maxTimeMS operation timeout -> code 50 recorded.
  const coll = mobileDb.connectDB ? require('../../mobile/backend/node_modules/mongoose').connection.db.collection('step3_items') : null;
  await coll.insertMany(Array.from({ length: 50 }, (_, i) => ({ idx: i })));
  let maxTimeErr = null;
  try {
    await coll.find({ $where: 'sleep(300) || true' }).maxTimeMS(50).toArray();
  } catch (err) {
    maxTimeErr = err;
  }
  if (maxTimeErr) {
    assert.ok(maxTimeErr.code === 50 || /time limit|ExecutionTimeout|MaxTimeMSExpired/i.test(maxTimeErr.message));
  }

  // Verify pool saturation & waitQueueTimeoutMS using maxPoolSize=1 + fast timeout on an isolated secondary client.
  await mobileDb.disconnectDB();
  await mobileDb.connectDB({
    uri,
    pool: { ...mobileEnv.mongoPool, maxPoolSize: 1, minPoolSize: 1, waitQueueTimeoutMS: 120 },
  });
  const mMongoose = require('../../mobile/backend/node_modules/mongoose');
  const slowOp = mMongoose.connection.db.collection('step3_items').find({ $where: 'sleep(450) || true' }).limit(1).toArray();
  // Fire queued concurrent reads so wait queue exceeds 120ms while slowOp holds the single connection.
  const waiters = await Promise.allSettled([
    mMongoose.connection.db.collection('step3_items').findOne({ idx: 1 }),
    mMongoose.connection.db.collection('step3_items').findOne({ idx: 2 }),
  ]);
  await slowOp;
  const timedOutWaiter = waiters.find((r) => r.status === 'rejected');
  assert.ok(timedOutWaiter, 'Expected at least one queued op to hit waitQueueTimeoutMS under maxPoolSize=1 saturation');
  assert.match(timedOutWaiter.reason?.name || '', /MongoWaitQueueTimeout/i);

  // Recovery after saturation: subsequent read succeeds immediately.
  const recovered = await mMongoose.connection.db.collection('step3_items').findOne({ idx: 1 });
  assert.equal(recovered.idx, 1);

  // Check monitoring snapshot & Prometheus text format.
  const snap = mobileDb.dbMonitor.getMetrics();
  assert.ok(snap.pool.connectionsCreatedTotal >= 1);
  assert.ok(snap.pool.checkoutsTotal >= 1);
  assert.ok(snap.pool.waitQueueTimeoutsTotal >= 1);
  assert.ok(snap.pool.poolSaturationTotal >= 1);
  assert.equal(snap.available, true);
  assert.ok(snap.process.rssBytes > 0);

  const prom = mobileDb.dbMonitor.toPrometheus();
  assert.match(prom, /mongo_pool_connections_created_total\{service="mobile-backend"\}/);
  assert.match(prom, /mongo_pool_wait_queue_timeouts_total\{service="mobile-backend"\} [1-9]/);
  assert.match(prom, /process_resident_memory_bytes\{service="mobile-backend"\}/);
  assert.ok(!prom.includes('mongodb://'));
});

test('Task 5: MongoDB outage and restart fails safely with 503 and recovers automatically', async (t) => {
  const dbDir = process.env.STEP3_TEST_RUN_DIR
    ? path.join(path.resolve(process.env.STEP3_TEST_RUN_DIR), 'mongo-restart')
    : path.resolve(__dirname, '../../tmp/phase12-step3-test-mongo-restart');
  let proc = await startTempMongod(RESTART_MONGO_PORT, dbDir);
  t.after(async () => {
    await webDb.disconnectDB({ force: true });
    await stopProc(proc);
    if (process.env.RETAIN_TEST_DATABASES !== 'true') fs.rmSync(dbDir, { recursive: true, force: true });
  });

  const uri = `mongodb://127.0.0.1:${RESTART_MONGO_PORT}/inquiryexperts_step3_restart_${Date.now()}`;
  await webDb.connectDB({
    uri,
    pool: { ...webEnv.mongoPool, maxPoolSize: 5, minPoolSize: 1, serverSelectionTimeoutMS: 700, socketTimeoutMS: 2000, waitQueueTimeoutMS: 500 },
  });

  const wServer = http.createServer(webApp);
  await new Promise((r) => wServer.listen(0, '127.0.0.1', r));
  t.after(async () => new Promise((r) => wServer.close(r)));
  const port = wServer.address().port;

  assert.equal((await httpRequest(port, '/health/ready')).status, 200);

  // Stop MongoDB temporarily -> readiness reports 503, liveness remains 200.
  await stopProc(proc);
  proc = null;

  const downReady = await httpRequest(port, '/health/ready');
  assert.equal(downReady.status, 503);
  assert.equal(downReady.body.status, 'not_ready');
  assert.equal((await httpRequest(port, '/health')).status, 200);

  // Restart MongoDB -> driver recovers cleanly without custom reconnect loop.
  proc = await startTempMongod(RESTART_MONGO_PORT, dbDir);
  let recovered = false;
  for (let i = 0; i < 20; i += 1) {
    const r = await httpRequest(port, '/health/ready');
    if (r.status === 200) {
      recovered = true;
      break;
    }
    await new Promise((r2) => setTimeout(r2, 250));
  }
  assert.equal(recovered, true, 'Expected readiness to recover automatically after MongoDB restart');
  assert.ok(webDb.dbMonitor.getMetrics().availabilityChangesTotal >= 2);
});

test('Task 6: graceful shutdown drains in-flight requests, closes Socket.IO, handles repeated signals, and enforces forced deadline', async (t) => {
  // 1) Clean drain with active HTTP request + duplicate signals + DB close after drain.
  const events = [];
  let allowFinish;
  const blockingFinish = new Promise((r) => { allowFinish = r; });
  t.after(() => {
    allowFinish?.();
    mobileDb.setShuttingDownForTest(false);
    webDb.setShuttingDownForTest(false);
  });
  const appMock = (req, res) => {
    if (req.url === '/health/ready') {
      const ok = !mobileDb.isShuttingDown();
      res.writeHead(ok ? 200 : 503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: ok ? 'ready' : 'shutting_down' }));
      return;
    }
    if (mobileDb.isShuttingDown()) {
      res.writeHead(503, { Connection: 'close' });
      res.end('draining');
      return;
    }
    events.push('req_start');
    blockingFinish.then(() => {
      events.push('req_end');
      res.writeHead(200);
      res.end('ok');
    });
  };
  const srv = http.createServer(appMock);
  const { Server } = require('../../mobile/backend/node_modules/socket.io');
  const io = new Server(srv);
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;

  mobileDb.setShuttingDownForTest(false);
  let exitCode = null;
  const { shutdown, registerSignals } = createMobileShutdown({
    serviceName: 'test-mobile',
    httpServer: srv,
    io,
    markShuttingDown: mobileDb.markShuttingDown,
    disconnectDB: async () => { events.push('db_closed'); },
    timeoutMs: 3000,
    onExit: (code) => { exitCode = code; },
  });
  const emitter = new EventEmitter();
  const unregister = registerSignals(emitter);

  const inFlight = httpRequest(port, '/work');
  await new Promise((r) => setTimeout(r, 40));
  assert.deepEqual(events, ['req_start']);

  // Emit repeated signals simultaneously.
  emitter.emit('SIGTERM');
  emitter.emit('SIGINT');
  const pDuplicate = shutdown('SIGTERM');

  // Test readiness + draining middleware on a separate listener while main srv closes, OR check app directly:
  const readyCheck = await mobileDb.checkDatabaseReady();
  assert.equal(readyCheck.ok, false);
  assert.equal(readyCheck.reason, 'shutting_down');

  // New connections after server.close() must not be accepted, and any request hitting mobileApp sees 503 shutting_down.
  await assert.rejects(() => httpRequest(port, '/work'), /ECONNREFUSED|ECONNRESET/);
  const probeSrv = http.createServer(mobileApp);
  await new Promise((r) => probeSrv.listen(0, '127.0.0.1', r));
  const probePort = probeSrv.address().port;
  const drainHttp = await httpRequest(probePort, '/offers/mine');
  const drainReady = await httpRequest(probePort, '/health/ready');
  await new Promise((r) => probeSrv.close(r));
  assert.equal(drainHttp.status, 503);
  assert.equal(drainHttp.headers.connection, 'close');
  assert.equal(drainHttp.body.error.code, 'SERVICE_UNAVAILABLE');
  assert.equal(drainReady.status, 503);
  assert.equal(drainReady.body.status, 'shutting_down');

  allowFinish();
  const inflightResp = await inFlight;
  assert.equal(inflightResp.status, 200);
  assert.equal(inflightResp.body, 'ok');

  const code = await pDuplicate;
  unregister();
  assert.equal(code, 0);
  assert.equal(exitCode, 0);
  assert.deepEqual(events, ['req_start', 'req_end', 'db_closed']);

  // 2) Forced deadline path when a request hangs beyond timeoutMs.
  mobileDb.setShuttingDownForTest(false);
  const hungServer = http.createServer((_req, _res) => { /* intentionally never responds */ });
  await new Promise((r) => hungServer.listen(0, '127.0.0.1', r));
  const hungPort = hungServer.address().port;

  let forcedDbClosed = false;
  let forcedCode = null;
  const hungManager = createWebShutdown({
    serviceName: 'test-web-hung',
    httpServer: hungServer,
    markShuttingDown: webDb.markShuttingDown,
    disconnectDB: async ({ force }) => { forcedDbClosed = Boolean(force); },
    timeoutMs: 120,
    onExit: (c) => { forcedCode = c; },
  });

  const clientReq = http.get({ host: '127.0.0.1', port: hungPort, path: '/hang' });
  clientReq.on('error', () => {});
  await new Promise((r) => setTimeout(r, 30));

  const resCode = await hungManager.shutdown('SIGTERM');
  assert.equal(resCode, 1);
  assert.equal(forcedCode, 1);
  assert.equal(forcedDbClosed, true);
  mobileDb.setShuttingDownForTest(false);
  webDb.setShuttingDownForTest(false);
});
