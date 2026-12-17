// Step 7 Multi-Instance Load Harness: 2 mobile workers behind round-robin proxy + 1 website worker,
// isolated cache Redis (6395) + rate-limit Redis (6397) + MongoDB (27039), with real distributed rate limits enabled.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawn } = require('node:child_process');
const jwt = require('../../mobile/backend/node_modules/jsonwebtoken');

const root = path.resolve(__dirname, '../..');
const outDir = path.join(root, 'tmp/phase12-step7');
const fixture = JSON.parse(fs.readFileSync(path.join(root, 'tmp/phase12-step4/private/fixture.json'), 'utf8'));
const k6Bin = path.join(root, 'tmp/phase12-step4/tools/k6-v2.4.0-windows-amd64/k6.exe');
const docker = 'E:/Docker/resources/bin/docker.exe';
const mongodBin = 'C:/Program Files/MongoDB/Server/8.3/bin/mongod.exe';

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

function refreshLoadTokens() {
  const tokens = fixture.actors.map((a) => jwt.sign({ sub: a.id, type: 'access' }, fixture.signingKey, { expiresIn: '2h' }));
  const adminToken = jwt.sign({ sub: fixture.admin, role: 'admin', type: 'access' }, fixture.signingKey, { expiresIn: '2h' });
  const ownerToken = jwt.sign({ sub: fixture.owner, type: 'access' }, fixture.signingKey, { expiresIn: '2h' });
  fs.writeFileSync(
    path.join(root, 'tmp/phase12-step4/private/load.json'),
    JSON.stringify({ ...fixture, tokens, adminToken, ownerToken })
  );
}

let startedMongod = null;
const children = [];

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
          setTimeout(() => {
            if (c.exitCode === null) try { c.kill('SIGKILL'); } catch {}
            r();
          }, 8000).unref();
        })
    )
  );
  children.length = 0;
}

async function waitReady(url, label) {
  for (let i = 0; i < 80; i++) {
    if (children.some((c) => c.exitCode !== null)) {
      throw new Error(`Process exited early while waiting for ${label}`);
    }
    const ok = await fetch(url, { signal: AbortSignal.timeout(500) })
      .then((r) => r.ok)
      .catch(() => false);
    if (ok) return;
    await sleep(250);
  }
  throw new Error(`Readiness timeout for ${label}`);
}

async function startMultiInstanceStack(label, extraEnv = {}) {
  await stopStack();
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
    RATE_LIMIT_NAMESPACE: label.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 60),
    ...extraEnv,
  };

  for (const [kind, port] of [['mobile', 5142], ['mobile', 5143], ['website', 5141]]) {
    const log = fs.openSync(path.join(outDir, `${label}-${kind}-${port}.log`), 'w');
    const child = spawn(process.execPath, ['scripts/phase12-step7/server.cjs', kind, String(port)], {
      cwd: root,
      windowsHide: true,
      stdio: ['ignore', log, log],
      env: envBase,
    });
    fs.closeSync(log);
    children.push(child);
    await waitReady(`http://127.0.0.1:${port}/health/ready`, `${kind}:${port}`);
  }

  const proxyLog = fs.openSync(path.join(outDir, `${label}-proxy.log`), 'w');
  const proxy = spawn(process.execPath, ['scripts/phase12-step7/proxy.cjs', '5140', '5142,5143'], {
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

async function pollMetrics(intervalStop) {
  const samples = [];
  let prevCpu = sampleCpuTimes();
  while (!intervalStop.done) {
    const [mRes, wRes] = await Promise.all([
      fetch('http://127.0.0.1:5140/__internal/metrics', { headers: { Authorization: 'Bearer ' + fixture.metricsKey }, signal: AbortSignal.timeout(3000) })
        .then((r) => r.json())
        .catch(() => null),
      fetch('http://127.0.0.1:5141/__internal/metrics', { headers: { Authorization: 'Bearer ' + fixture.metricsKey }, signal: AbortSignal.timeout(3000) })
        .then((r) => r.json())
        .catch(() => null),
    ]);
    const nowCpu = sampleCpuTimes();
    const totalDelta = nowCpu.total - prevCpu.total;
    const idleDelta = nowCpu.idle - prevCpu.idle;
    const hostCpu = totalDelta > 0 ? Number((((totalDelta - idleDelta) / totalDelta) * 100).toFixed(2)) : 0;
    prevCpu = nowCpu;
    samples.push({ at: new Date().toISOString(), hostCpu, mobileProxy: mRes, website: wRes });
    await sleep(2000);
  }
  return samples;
}

async function runStage(spec) {
  const summaryFile = path.join(outDir, `${spec.label}-summary.json`);
  const scriptPath = path.join(root, spec.script);
  await startMultiInstanceStack(spec.label, spec.extraEnv);
  await warmupPublicCache();

  const stopFlag = { done: false };
  const monitorPromise = pollMetrics(stopFlag);

  const k6Log = fs.openSync(path.join(outDir, `${spec.label}-k6.log`), 'w');
  const k6Args = [
    'run',
    '--local-ips', spec.ips,
    '-e', `SUMMARY=tmp/phase12-step7/${spec.label}-summary.json`,
    '-e', `VUS=${spec.vus}`,
    ...(spec.peakVus ? ['-e', `PEAK_VUS=${spec.peakVus}`] : []),
    ...(spec.duration ? ['-e', `DURATION=${spec.duration}`] : []),
    ...(spec.holdDuration ? ['-e', `HOLD_DURATION=${spec.holdDuration}`] : []),
    ...(spec.rate ? ['-e', `RATE=${spec.rate}`] : []),
    ...(spec.maxVus ? ['-e', `MAX_VUS=${spec.maxVus}`] : []),
    ...(spec.thinkMin !== undefined ? ['-e', `THINK_MIN=${spec.thinkMin}`] : []),
    ...(spec.thinkSpread !== undefined ? ['-e', `THINK_SPREAD=${spec.thinkSpread}`] : []),
    ...(spec.testKind ? ['-e', `TEST_KIND=${spec.testKind}`] : []),
    scriptPath,
  ];

  const exit = await new Promise((resolve, reject) => {
    const child = spawn(k6Bin, k6Args, { cwd: root, windowsHide: true, stdio: ['ignore', k6Log, k6Log] });
    child.once('exit', resolve);
    child.once('error', reject);
  });
  fs.closeSync(k6Log);

  // Grab final metrics snapshot right before stopping stack
  stopFlag.done = true;
  const samples = await monitorPromise;
  const finalMobile = await fetch('http://127.0.0.1:5140/__internal/metrics', {
    headers: { Authorization: 'Bearer ' + fixture.metricsKey },
    signal: AbortSignal.timeout(3000),
  }).then((r) => r.json()).catch(() => null);

  await stopStack();

  const summary = fs.existsSync(summaryFile) ? JSON.parse(fs.readFileSync(summaryFile, 'utf8')) : null;
  const m = summary?.metrics || {};
  const coreP95Ms = Number((m.core_latency?.values?.['p(95)'] || 0).toFixed(2));
  const heavyP95Ms = Number((m.heavy_latency?.values?.['p(95)'] || 0).toFixed(2));
  const unexpectedRate = Number((m.unexpected_failure?.values?.rate || 0).toFixed(4));
  const semanticRate = Number((m.semantic_failure?.values?.rate || 0).toFixed(4));
  const rateLimitedCount = m.rate_limited?.values?.count || 0;
  const okCount = m.successful_requests?.values?.count || 0;
  const droppedIterations = m.dropped_iterations?.values?.count || 0;
  const rps = Number((m.http_reqs?.values?.rate || 0).toFixed(2));
  const hostMaxCpu = Math.max(0, ...samples.slice(1).map((s) => s.hostCpu || 0));

  const perInstanceTotals = (finalMobile?.instances || []).map((inst) => ({
    port: inst.instancePort,
    requests: inst.http?.total || 0,
    activeDb: inst.db?.activeConnections || 0,
    maxPool: inst.db?.maxPoolSize || 0,
    eventLoopP99Ms: Number((inst.eventLoop?.p99Ms || 0).toFixed(2)),
    rateLimiterTotals: inst.rateLimiter?.totals || {},
  }));

  const row = {
    label: spec.label,
    kind: spec.kind,
    vus: spec.peakVus || spec.vus,
    rateTarget: spec.rate || null,
    exit,
    coreP95Ms,
    heavyP95Ms,
    unexpectedRate,
    semanticRate,
    okCount,
    rateLimitedCount,
    droppedIterations,
    rps,
    hostMaxCpu,
    perInstanceTotals,
    qualifiedLatencyAndErrors: exit === 0 && coreP95Ms < 500 && heavyP95Ms < 2000 && unexpectedRate < 0.01 && semanticRate < 0.01,
    qualifiedZero429: exit === 0 && rateLimitedCount === 0 && droppedIterations === 0 && coreP95Ms < 500 && heavyP95Ms < 2000 && unexpectedRate < 0.01 && semanticRate < 0.01,
  };
  console.log('STEP7_LOAD_ROW', JSON.stringify(row));
  return row;
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  execFileSync(process.execPath, ['scripts/phase12-step7/setup.cjs'], { cwd: root, windowsHide: true });
  refreshLoadTokens();

  if (!(await isPortOpen(27039))) {
    startedMongod = spawn(
      mongodBin,
      [
        '--bind_ip', '127.0.0.1',
        '--port', '27039',
        '--dbpath', path.join(root, 'tmp/phase12-step2-mongo'),
        '--wiredTigerCacheSizeGB', '0.5',
        '--quiet',
        '--logpath', path.join(outDir, 'mongod-load.log'),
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

  const results = [];
  const save = (row) => {
    results.push(row);
    fs.writeFileSync(path.join(outDir, 'load-results.json'), JSON.stringify(results, null, 2));
  };

  try {
    // 1. Progressive 2-replica normal stages with distributed Redis rate limiting
    let maxNormalPassed = 0;
    for (const [idx, vus] of [100, 150, 200, 250].entries()) {
      const row = await runStage({
        label: `step7-normal-${vus}`,
        kind: 'normal',
        script: 'scripts/phase12-step4/normal.js',
        vus,
        duration: '60s',
        ips: `127.0.${10 + idx * 3}.2-127.0.${11 + idx * 3}.50`,
      });
      save(row);
      if (row.qualifiedLatencyAndErrors) maxNormalPassed = vus;
      else break;
    }

    if (maxNormalPassed >= 250) {
      const row500 = await runStage({
        label: 'step7-normal-500',
        kind: 'normal',
        script: 'scripts/phase12-step4/normal.js',
        vus: 500,
        duration: '60s',
        ips: '127.0.20.2-127.0.22.10',
      });
      save(row500);
    }

    // 2. Gradual ramp-up vs Sudden bursts
    const ramp250 = await runStage({
      label: 'step7-ramp-250',
      kind: 'ramp',
      script: 'scripts/phase12-step5b/ramp.js',
      vus: 250,
      holdDuration: '40s',
      ips: '127.0.30.2-127.0.31.10',
    });
    save(ramp250);

    if (ramp250.qualifiedLatencyAndErrors) {
      const ramp500 = await runStage({
        label: 'step7-ramp-500',
        kind: 'ramp',
        script: 'scripts/phase12-step5b/ramp.js',
        vus: 500,
        holdDuration: '40s',
        ips: '127.0.35.2-127.0.37.10',
      });
      save(ramp500);
    }

    const spike150 = await runStage({
      label: 'step7-spike-150',
      kind: 'spike',
      script: 'scripts/phase12-step4/spike.js',
      vus: 25,
      peakVus: 150,
      testKind: 'spike',
      ips: '127.0.40.2-127.0.40.200',
    });
    save(spike150);

    const spike250 = await runStage({
      label: 'step7-spike-250',
      kind: 'spike',
      script: 'scripts/phase12-step4/spike.js',
      vus: 25,
      peakVus: 250,
      testKind: 'spike',
      ips: '127.0.45.2-127.0.46.10',
    });
    save(spike250);

    // 3. Arrival-rate tests distinguishing 429 vs unexpected errors
    for (const [idx, rate] of [8, 15, 20, 25].entries()) {
      const row = await runStage({
        label: `step7-arrival-${rate}`,
        kind: 'arrival',
        script: 'scripts/phase12-step4/arrival.js',
        vus: 20,
        maxVus: 60,
        rate,
        duration: '60s',
        thinkMin: 0,
        thinkSpread: 0,
        ips: `127.0.${60 + idx * 2}.2-127.0.${60 + idx * 2}.101`,
      });
      save(row);
      if (row.unexpectedRate >= 0.01 || row.coreP95Ms >= 500) break;
    }
  } finally {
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
}

main().catch((err) => {
  console.error('STEP7_LOAD_FAILED:', err);
  process.exitCode = 1;
});
