// Step 9 Multi-Instance Load Harness:
// Tests 1 vs 2 vs 3 mobile replicas behind HTTP round-robin proxy + website backend,
// realistic distinct synthetic users (customer/business/admin) + abuse proof,
// cold-start/gradual/burst separation, progressive 100->1000 VUs, arrival rates,
// and sustained 30-minute soak with live cross-replica WebSocket probes.
const assert = require('node:assert/strict');
const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const jwt = require('../../mobile/backend/node_modules/jsonwebtoken');
const mongoose = require('../../mobile/backend/node_modules/mongoose');
const { io: ioClient } = require('../../mobile/frontend/node_modules/socket.io-client');

const root = path.resolve(__dirname, '../..');
const outDir = path.join(root, 'tmp/phase12-step9');
const privateDir = path.join(outDir, 'private');
const fixture = JSON.parse(fs.readFileSync(path.join(root, 'tmp/phase12-step4/private/fixture.json'), 'utf8'));
const k6Bin = path.join(root, 'tmp/phase12-step4/tools/k6-v2.4.0-windows-amd64/k6.exe');
const docker = 'E:/Docker/resources/bin/docker.exe';
const mongodBin = 'C:/Program Files/MongoDB/Server/8.3/bin/mongod.exe';

const modeArg = process.argv.find((a) => a.startsWith('--mode='))?.split('=')[1] || 'matrix';
const soakVusOverride = Number(process.env.SOAK_VUS || 0);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isPortOpen = (port) =>
  new Promise((resolve) => {
    const s = net.connect(port, '127.0.0.1');
    s.once('connect', () => { s.destroy(); resolve(true); });
    s.once('error', () => resolve(false));
  });

function sampleCpuTimes() {
  return os.cpus().reduce(
    (acc, c) => {
      acc.idle += c.times.idle;
      acc.total += c.times.user + c.times.nice + c.times.sys + c.times.irq + c.times.idle;
      return acc;
    },
    { idle: 0, total: 0 }
  );
}

async function prepareDistinctSyntheticIdentities() {
  fs.mkdirSync(privateDir, { recursive: true });
  await mongoose.connect(fixture.uri, { serverSelectionTimeoutMS: 5000 });
  try {
    const db = mongoose.connection.db;
    const usersColl = db.collection('users');
    const adminsColl = db.collection('adminusers');
    const bizColl = db.collection('businesses');
    const subsColl = db.collection('subscriptions');
    const templateAdmin = await adminsColl.findOne({ _id: new mongoose.Types.ObjectId(fixture.admin) });
    assert.ok(templateAdmin, 'Synthetic template admin missing in step4 fixture DB');

    const adminIds = [String(fixture.admin)];
    for (let i = 1; i < 40; i++) {
      const email = `step9-admin-${i}@example.test`;
      let doc = await adminsColl.findOne({ email });
      if (!doc) {
        const _id = new mongoose.Types.ObjectId();
        await adminsColl.insertOne({
          _id,
          name: `Step9 Synthetic Admin ${i}`,
          email,
          passwordHash: templateAdmin.passwordHash,
          role: 'admin',
          isActive: true,
        });
        doc = { _id };
      }
      adminIds.push(String(doc._id));
    }

    // Ensure 100 distinct synthetic business owner identities so 20% business load over 30m reflects realistic SMB distribution
    const bizActors = fixture.actors.slice(0, 100);
    for (let i = 1; i < bizActors.length; i++) {
      const ownerId = new mongoose.Types.ObjectId(bizActors[i].id);
      const exists = await bizColl.findOne({ owner: ownerId });
      if (!exists) {
        const bizId = new mongoose.Types.ObjectId();
        await bizColl.insertOne({
          _id: bizId,
          slug: `step9-biz-${i}`,
          name: `Step9 Synthetic Business ${i}`,
          category: 'Home',
          phone: `99990000${String(i).padStart(2, '0')}`,
          address: 'Pune Central',
          owner: ownerId,
          city: new mongoose.Types.ObjectId(fixture.city),
          isActive: true,
          verificationStatus: 'verified',
          location: { type: 'Point', coordinates: [73, 18] },
          createdAt: new Date(),
        });
        await subsColl.insertOne({
          _id: new mongoose.Types.ObjectId(),
          business: bizId,
          owner: ownerId,
          plan: new mongoose.Types.ObjectId(),
          payment: new mongoose.Types.ObjectId(),
          status: 'active',
          startsAt: new Date('2020-01-01'),
          endsAt: new Date('2030-01-01'),
          quota: { offerPostingLimit: 1000, maximumActiveOffers: 1000, featuredOfferAllowance: 0, imagesPerOffer: 1 },
          usage: { offersPosted: 0, featuredOffersUsed: 0 },
        });
      }
    }

    const customerActors = fixture.actors.slice(100);
    const adminTokens = adminIds.map((id) => jwt.sign({ sub: id, role: 'admin', type: 'access' }, fixture.signingKey, { expiresIn: '2h' }));
    const businessActorIds = bizActors.map((a) => a.id);
    const businessTokens = businessActorIds.map((id) => jwt.sign({ sub: id, type: 'access' }, fixture.signingKey, { expiresIn: '2h' }));
    const customerIds = customerActors.map((a) => a.id);
    const customerTokens = customerIds.map((id) => jwt.sign({ sub: id, type: 'access' }, fixture.signingKey, { expiresIn: '2h' }));

    fs.writeFileSync(
      path.join(privateDir, 'load-step9.json'),
      JSON.stringify({
        city: fixture.city,
        category: fixture.category,
        business: fixture.business,
        chat: fixture.chat,
        adminIds,
        adminTokens,
        businessActorIds,
        businessTokens,
        customerIds,
        customerTokens,
      })
    );
  } finally {
    await mongoose.disconnect();
  }
}

let startedMongod = null;
const children = [];
let activeMobilePorts = [];

async function stopStack() {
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

async function waitReady(url, label) {
  for (let i = 0; i < 80; i++) {
    if (children.some((c) => c.exitCode !== null)) throw new Error(`Process exited early waiting for ${label}`);
    const ok = await fetch(url, { signal: AbortSignal.timeout(500) }).then((r) => r.ok).catch(() => false);
    if (ok) return;
    await sleep(250);
  }
  throw new Error(`Readiness timeout for ${label}`);
}

async function startStack(label, { replicas = 3, warmStartup = true, extraEnv = {} } = {}) {
  await stopStack();
  const basePorts = [5142, 5143, 5144].slice(0, replicas);
  activeMobilePorts = basePorts;
  const maxPoolPerMobile = replicas >= 3 ? '25' : '30';
  const minPoolPerMobile = replicas >= 3 ? '15' : '20';

  const envBase = {
    ...process.env,
    NODE_ENV: 'development',
    DISABLE_RATE_LIMIT: 'false',
    RATE_LIMIT_MAX: '100',
    PUBLIC_READ_RATE_LIMIT_MAX: '180',
    RUNTIME_RATE_LIMIT_MAX: '120',
    SEARCH_RATE_LIMIT_MAX: '60',
    OTP_RATE_LIMIT_MAX: '10',
    LOGIN_RATE_LIMIT_MAX: '10',
    BURST_MAX_INFLIGHT: '300',
    WARM_STARTUP_CACHE: warmStartup ? 'true' : 'false',
    RATE_LIMIT_NAMESPACE: ('step9-' + label).replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 56),
    CACHE_NAMESPACE: ('step9c-' + label).replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 56),
    SOCKET_REDIS_KEY: ('step9s-' + label).replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 56),
    ...extraEnv,
  };

  for (const port of basePorts) {
    const log = fs.openSync(path.join(outDir, `${label}-mobile-${port}.log`), 'w');
    const c = spawn(process.execPath, ['scripts/phase12-step9/worker.cjs', 'mobile', String(port)], {
      cwd: root,
      windowsHide: true,
      stdio: ['ignore', log, log],
      env: { ...envBase, MONGO_MAX_POOL_SIZE: maxPoolPerMobile, MONGO_MIN_POOL_SIZE: minPoolPerMobile },
    });
    fs.closeSync(log);
    children.push(c);
    await waitReady(`http://127.0.0.1:${port}/health/ready`, `mobile:${port}`);
  }

  const wLog = fs.openSync(path.join(outDir, `${label}-website-5141.log`), 'w');
  const w = spawn(process.execPath, ['scripts/phase12-step9/worker.cjs', 'website', '5141'], {
    cwd: root,
    windowsHide: true,
    stdio: ['ignore', wLog, wLog],
    env: { ...envBase, MONGO_MAX_POOL_SIZE: '15', MONGO_MIN_POOL_SIZE: '4' },
  });
  fs.closeSync(wLog);
  children.push(w);
  await waitReady('http://127.0.0.1:5141/health/ready', 'website:5141');

  const proxyLog = fs.openSync(path.join(outDir, `${label}-proxy.log`), 'w');
  const proxy = spawn(process.execPath, ['scripts/phase12-step7/proxy.cjs', '5140', basePorts.join(',')], {
    cwd: root,
    windowsHide: true,
    stdio: ['ignore', proxyLog, proxyLog],
    env: envBase,
  });
  fs.closeSync(proxyLog);
  children.push(proxy);
  await waitReady('http://127.0.0.1:5140/health/ready', 'proxy:5140');
}

async function warmupPublicCache() {
  for (const url of [
    'http://127.0.0.1:5140/ui/runtime?campaignVersion=1',
    'http://127.0.0.1:5140/cities',
    'http://127.0.0.1:5140/categories',
    'http://127.0.0.1:5140/plans',
    'http://127.0.0.1:5140/ads',
    `http://127.0.0.1:5140/offers/home-showcase?latitude=18&longitude=73&cityId=${fixture.city}`,
  ]) {
    const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
    assert.ok(r.ok, `Warmup failed for ${url}: ${r.status}`);
    await r.arrayBuffer();
  }
}

async function snapshotAllMetrics() {
  const urls = [...activeMobilePorts, 5141].map((p) =>
    fetch(`http://127.0.0.1:${p}/__internal/step9-metrics`, {
      headers: { Authorization: 'Bearer ' + fixture.metricsKey },
      signal: AbortSignal.timeout(3000),
    }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
  );
  return Promise.all(urls);
}

async function pollMetrics(stopFlag) {
  const samples = [];
  let prevCpu = sampleCpuTimes();
  while (!stopFlag.done) {
    const perNode = await snapshotAllMetrics();
    const nowCpu = sampleCpuTimes();
    const totalDelta = nowCpu.total - prevCpu.total;
    const idleDelta = nowCpu.idle - prevCpu.idle;
    const hostCpu = totalDelta > 0 ? Number((((totalDelta - idleDelta) / totalDelta) * 100).toFixed(2)) : 0;
    prevCpu = nowCpu;
    samples.push({ at: new Date().toISOString(), hostCpu, nodes: perNode.filter(Boolean) });
    await sleep(5000);
  }
  return samples;
}

async function runStage(spec) {
  const summaryFile = path.join(outDir, `${spec.label}-summary.json`);
  await startStack(spec.label, { replicas: spec.replicas ?? 3, warmStartup: spec.warmStartup ?? true });
  if (spec.warmExternal !== false) await warmupPublicCache();

  const stopFlag = { done: false };
  const monitorPromise = pollMetrics(stopFlag);

  // Optional live cross-replica Socket.IO probe loop for sustained soak
  let wsStats = null;
  let wsStop = false;
  let wsPromise = null;
  if (spec.withSocketProbe) {
    const loadDoc = JSON.parse(fs.readFileSync(path.join(privateDir, 'load-step9.json'), 'utf8'));
    wsStats = { sent: 0, receivedCrossReplica: 0, duplicates: 0, rejoinErrors: 0, errors: 0, disconnects: 0 };
    const sender = ioClient('http://127.0.0.1:5142', { auth: { token: jwt.sign({ sub: fixture.actors[0].id, type: 'access' }, fixture.signingKey, { expiresIn: '2h' }) }, transports: ['websocket'] });
    const receiver = ioClient(`http://127.0.0.1:${activeMobilePorts.at(-1)}`, { auth: { token: jwt.sign({ sub: fixture.actors[1].id, type: 'access' }, fixture.signingKey, { expiresIn: '2h' }) }, transports: ['websocket'] });
    sender.on('disconnect', () => { if (!wsStop) wsStats.disconnects++; });
    receiver.on('disconnect', () => { if (!wsStop) wsStats.disconnects++; });
    for (const socket of [sender, receiver]) {
      socket.on('connect', () => socket.timeout(5000).emit('join_thread', { chatId: loadDoc.chat }, (error, ack) => {
        if (error || !ack?.ok) wsStats.rejoinErrors++;
      }));
    }
    await Promise.all([
      new Promise((r) => sender.once('connect', r)),
      new Promise((r) => receiver.once('connect', r)),
    ]);
    await new Promise((r) => sender.emit('join_thread', { chatId: loadDoc.chat }, r));
    await new Promise((r) => receiver.emit('join_thread', { chatId: loadDoc.chat }, r));
    const expectedMarkers = new Set();
    const receivedMarkers = new Set();
    receiver.on('message:new', (m) => {
      if (!expectedMarkers.has(m?.text)) return;
      if (receivedMarkers.has(m.text)) wsStats.duplicates++;
      else { receivedMarkers.add(m.text); wsStats.receivedCrossReplica++; }
    });
    wsPromise = (async () => {
      while (!wsStop) {
        const text = `soak-ws-${Date.now()}-${wsStats.sent}`;
        expectedMarkers.add(text);
        wsStats.sent++;
        await new Promise((resolve) => {
          let done = false;
          const t = setTimeout(() => { if (!done) { done = true; wsStats.errors++; resolve(); } }, 5000);
          sender.emit('send_message', { chatId: loadDoc.chat, text }, (ack) => {
            if (!done) { done = true; clearTimeout(t); if (!ack?.ok) wsStats.errors++; resolve(); }
          });
        });
        await sleep(10000);
      }
      sender.disconnect();
      receiver.disconnect();
    })();
  }

  const k6Log = fs.openSync(path.join(outDir, `${spec.label}-k6.log`), 'w');
  const k6Args = [
    'run',
    '--local-ips', spec.ips,
    '-e', `SUMMARY=tmp/phase12-step9/${spec.label}-summary.json`,
    '-e', `SCENARIO_KIND=${spec.kind}`,
    '-e', `VUS=${spec.vus}`,
    ...(spec.peakVus ? ['-e', `PEAK_VUS=${spec.peakVus}`] : []),
    ...(spec.duration ? ['-e', `DURATION=${spec.duration}`] : []),
    ...(spec.holdDuration ? ['-e', `HOLD_DURATION=${spec.holdDuration}`] : []),
    ...(spec.rate ? ['-e', `RATE=${spec.rate}`] : []),
    ...(spec.maxVus ? ['-e', `MAX_VUS=${spec.maxVus}`] : []),
    ...(spec.thinkMin !== undefined ? ['-e', `THINK_MIN=${spec.thinkMin}`] : []),
    ...(spec.thinkSpread !== undefined ? ['-e', `THINK_SPREAD=${spec.thinkSpread}`] : []),
    ...(spec.testKind ? ['-e', `TEST_KIND=${spec.testKind}`] : []),
    path.join(root, 'scripts/phase12-step9/workload-step9.js'),
  ];

  const exit = await new Promise((resolve, reject) => {
    const child = spawn(k6Bin, k6Args, { cwd: root, windowsHide: true, stdio: ['ignore', k6Log, k6Log] });
    child.once('exit', resolve);
    child.once('error', reject);
  });
  fs.closeSync(k6Log);

  if (spec.withSocketProbe) {
    wsStop = true;
    await wsPromise;
  }

  stopFlag.done = true;
  const samples = await monitorPromise;
  const finalNodes = (await snapshotAllMetrics()).filter(Boolean);
  await stopStack();

  const summary = fs.existsSync(summaryFile) ? JSON.parse(fs.readFileSync(summaryFile, 'utf8')) : null;
  const m = summary?.metrics || {};
  const coreP95Ms = Number((m.core_latency?.values?.['p(95)'] || 0).toFixed(2));
  const coreP99Ms = Number((m.core_latency?.values?.['p(99)'] || 0).toFixed(2));
  const heavyP95Ms = Number((m.heavy_latency?.values?.['p(95)'] || 0).toFixed(2));
  const heavyP99Ms = Number((m.heavy_latency?.values?.['p(99)'] || 0).toFixed(2));
  const unexpectedRate = Number((m.unexpected_failure?.values?.rate || 0).toFixed(5));
  const semanticRate = Number((m.semantic_failure?.values?.rate || 0).toFixed(5));
  const legitimateRejectRate = Number((m.legitimate_rejection?.values?.rate || 0).toFixed(5));
  const rateLimitedCount = m.rate_limited?.values?.count || 0;
  const okCount = m.successful_requests?.values?.count || 0;
  const totalHttpReqs = m.http_reqs?.values?.count || 0;
  const totalRps = Number((m.http_reqs?.values?.rate || 0).toFixed(2));
  const successfulRps = Number(((totalRps * (totalHttpReqs > 0 ? okCount / totalHttpReqs : 0))).toFixed(2));
  const droppedIterations = m.dropped_iterations?.values?.count || 0;
  const hostMaxCpu = Math.max(0, ...samples.slice(1).map((s) => s.hostCpu || 0));

  const perReplica = finalNodes.map((n) => ({
    port: n.instancePort,
    requests: n.http?.total || 0,
    rssMiB: Number(((n.memory?.rss || 0) / 1048576).toFixed(1)),
    dbActive: n.db?.activeConnections || 0,
    dbMaxPool: n.db?.maxPoolSize || 0,
    eventLoopP99Ms: Number((n.eventLoop?.p99Ms || 0).toFixed(2)),
    cacheHitRatio: n.cache?.hitRatio ?? null,
    redisCacheMemBytes: n.cache?.server?.usedMemoryBytes ?? 0,
    rlMetrics: n.rateLimiter || {},
  }));

  const qualified =
    exit === 0 &&
    coreP95Ms < 500 &&
    heavyP95Ms < 2000 &&
    unexpectedRate < 0.01 &&
    semanticRate < 0.01 &&
    legitimateRejectRate < 0.01 &&
    droppedIterations === 0 &&
    hostMaxCpu < 90;

  const row = {
    label: spec.label,
    replicas: spec.replicas ?? 3,
    kind: spec.kind,
    vus: spec.peakVus || spec.vus,
    rateTarget: spec.rate || null,
    exit,
    okCount,
    totalHttpReqs,
    rateLimitedCount,
    legitimateRejectRate,
    unexpectedRate,
    semanticRate,
    droppedIterations,
    successfulRps,
    totalRps,
    coreP95Ms,
    coreP99Ms,
    heavyP95Ms,
    heavyP99Ms,
    hostMaxCpu,
    perReplica,
    wsStats,
    qualified,
  };
  console.log('STEP9_LOAD_ROW', JSON.stringify(row));
  return row;
}

async function runAbuseEffectivenessCheck() {
  await startStack('abuse-proof', { replicas: 3, warmStartup: true });
  try {
    // Abusive single IP blasting login attempts (limit = 10) + /ui/runtime flood (limit = 120)
    let loginBlocked = 0;
    for (let i = 0; i < 30; i++) {
      const r = await fetch('http://127.0.0.1:5140/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Real-IP': '198.51.100.250' },
        body: JSON.stringify({ email: 'abuser@example.test', password: 'wrongpass1' }),
      });
      if (r.status === 429) loginBlocked++;
    }
    let runtimeBlocked = 0;
    for (let i = 0; i < 160; i++) {
      const r = await fetch('http://127.0.0.1:5140/ui/runtime?campaignVersion=1', {
        headers: { 'X-Real-IP': '198.51.100.251' },
      });
      if (r.status === 429) runtimeBlocked++;
    }
    const proof = {
      loginAbuseTotal: 30,
      loginAbuseRejected429: loginBlocked,
      loginRejectionRate: Number((loginBlocked / 30).toFixed(4)),
      runtimeFloodTotal: 160,
      runtimeFloodRejected429: runtimeBlocked,
      runtimeRejectionRate: Number((runtimeBlocked / 160).toFixed(4)),
    };
    assert.equal(loginBlocked, 20, 'Login abuse over limit 10/30 must reject 20/30 cleanly');
    assert.equal(runtimeBlocked, 40, 'Runtime flood over limit 120/160 must reject 40/160 cleanly');
    fs.writeFileSync(path.join(outDir, 'abuse-effectiveness.json'), JSON.stringify(proof, null, 2));
    console.log('ABUSE_EFFECTIVENESS', JSON.stringify(proof));
  } finally {
    await stopStack();
  }
}

async function ensureInfra() {
  fs.mkdirSync(outDir, { recursive: true });
  execFileSync(process.execPath, ['scripts/phase12-step7/setup.cjs'], { cwd: root, windowsHide: true });

  if (!(await isPortOpen(27039))) {
    startedMongod = spawn(
      mongodBin,
      [
        '--bind_ip', '127.0.0.1',
        '--port', '27039',
        '--dbpath', path.join(root, 'tmp/phase12-step2-mongo'),
        '--wiredTigerCacheSizeGB', '0.5',
        '--quiet',
        '--logpath', path.join(outDir, 'mongod-step9-load.log'),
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
  await prepareDistinctSyntheticIdentities();
}

async function teardownInfra() {
  await stopStack();
  try { execFileSync(docker, ['compose', '-f', 'tmp/phase12-step7/redis-ratelimit.compose.yml', 'down', '--timeout', '3'], { cwd: root, windowsHide: true, timeout: 15000 }); } catch {}
  try { execFileSync(docker, ['compose', '-f', 'tmp/phase12-step5/redis.compose.yml', 'down', '--timeout', '3'], { cwd: root, windowsHide: true, timeout: 15000 }); } catch {}
  if (startedMongod && startedMongod.exitCode === null) {
    startedMongod.kill('SIGTERM');
    await new Promise((r) => {
      startedMongod.once('exit', r);
      setTimeout(() => { if (startedMongod.exitCode === null) try { startedMongod.kill('SIGKILL'); } catch {} r(); }, 6000).unref();
    });
  }
}

async function main() {
  await ensureInfra();
  const resultsFile = path.join(outDir, 'load-results.json');
  const results = modeArg === 'soak' && fs.existsSync(resultsFile)
    ? JSON.parse(fs.readFileSync(resultsFile, 'utf8')).map((r) =>
        r.label === 'step9-soak-30m' ? { ...r, label: 'step9-soak-30m-500-20biz' } : r
      )
    : [];
  const save = (row) => {
    results.push(row);
    fs.writeFileSync(resultsFile, JSON.stringify(results, null, 2));
  };

  try {
    if (modeArg === 'matrix') {
      await runAbuseEffectivenessCheck();

      // Task 6: 1 vs 2 vs 3 replicas cold-start & warm comparison
      save(await runStage({ label: 'step9-cold-r1-100', replicas: 1, warmStartup: false, warmExternal: false, kind: 'normal', vus: 100, duration: '45s', ips: '127.0.1.2-127.0.1.120' }));
      save(await runStage({ label: 'step9-cold-r3-100', replicas: 3, warmStartup: true, warmExternal: false, kind: 'normal', vus: 100, duration: '45s', ips: '127.0.2.2-127.0.2.120' }));
      save(await runStage({ label: 'step9-cold-r3-150', replicas: 3, warmStartup: true, warmExternal: false, kind: 'normal', vus: 150, duration: '45s', ips: '127.0.3.2-127.0.3.180' }));
      save(await runStage({ label: 'step9-normal-r2-250', replicas: 2, warmStartup: true, warmExternal: true, kind: 'normal', vus: 250, duration: '60s', ips: '127.0.4.2-127.0.5.10' }));

      // Task 9: 3-replica gradual ramp progressive escalation (100 -> 150 -> 250 -> 500 -> 750 -> 1000 only if prior passes)
      let highestRampQualified = 0;
      for (const [idx, vus] of [100, 150, 250, 500, 750, 1000].entries()) {
        const startOctet = 10 + idx * 5;
        const row = await runStage({
          label: `step9-ramp-r3-${vus}`,
          replicas: 3,
          warmStartup: true,
          warmExternal: true,
          kind: 'ramp',
          vus,
          holdDuration: '40s',
          ips: `127.0.${startOctet}.2-127.0.${startOctet + 4}.250`,
        });
        save(row);
        if (row.qualified) highestRampQualified = vus;
        else break;
      }

      // Sudden 5s burst on 3 replicas
      save(await runStage({ label: 'step9-spike-r3-150', replicas: 3, warmStartup: true, warmExternal: true, kind: 'spike', vus: 25, peakVus: 150, testKind: 'spike', ips: '127.0.45.2-127.0.45.200' }));
      save(await runStage({ label: 'step9-spike-r3-250', replicas: 3, warmStartup: true, warmExternal: true, kind: 'spike', vus: 25, peakVus: 250, testKind: 'spike', ips: '127.0.47.2-127.0.48.20' }));

      // Constant arrival rates on 3 replicas (15, 25, 40, 60 RPS)
      for (const [idx, rate] of [15, 25, 40, 60].entries()) {
        const row = await runStage({
          label: `step9-arrival-r3-${rate}`,
          replicas: 3,
          warmStartup: true,
          warmExternal: true,
          kind: 'arrival',
          vus: Math.max(20, Math.min(80, rate * 2)),
          maxVus: 120,
          rate,
          duration: '60s',
          thinkMin: 0,
          thinkSpread: 0,
          ips: `127.0.${55 + idx * 2}.2-127.0.${55 + idx * 2}.200`,
        });
        save(row);
        if (!row.qualified) break;
      }
      console.log('HIGHEST_RAMP_QUALIFIED:', highestRampQualified);
    } else if (modeArg === 'soak') {
      const rampRows = results.filter((r) => r.kind === 'ramp' && r.qualified).map((r) => r.vus);
      const soakVus = soakVusOverride || (rampRows.length ? Math.min(500, Math.max(...rampRows)) : 250);
      save(await runStage({
        label: 'step9-soak-30m',
        replicas: 3,
        warmStartup: true,
        warmExternal: true,
        kind: 'normal',
        vus: soakVus,
        duration: '30m',
        thinkMin: 8,
        thinkSpread: 12,
        withSocketProbe: true,
        ips: '127.0.70.2-127.0.73.10',
      }));
    } else {
      throw new Error('Unknown --mode=' + modeArg);
    }
  } finally {
    await teardownInfra();
  }
}

main().catch((err) => {
  console.error('STEP9_LOAD_FAILED:', err);
  process.exitCode = 1;
});
