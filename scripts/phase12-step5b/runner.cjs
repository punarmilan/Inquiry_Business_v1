// Runs one isolated Step 5B load stage and summarizes k6 + monitor telemetry.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { spawn, execFile, execFileSync } = require('node:child_process');
const { promisify } = require('node:util');
const { localUrl, step4Uri } = require('../phase12-step4/guards.cjs');
const exec = promisify(execFile);
const root = path.resolve(__dirname, '../..');
const outDir = path.join(root, 'tmp/phase12-step5b');
fs.mkdirSync(outDir, { recursive: true });

function percentile(arr, p) {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  const idx = (s.length - 1) * p;
  const lo = Math.floor(idx), hi = Math.ceil(idx);
  return s[lo] + (s[hi] - s[lo]) * (idx - lo);
}

async function startApis(cfg) {
  const children = [];
  const envBase = {
    ...process.env,
    STEP5_MODE: cfg.mode || 'warm',
    STEP5_RUN: cfg.label,
    STEP5B_MOBILE_MAX_POOL: String(cfg.mobileMaxPool ?? 30),
    STEP5B_MOBILE_MIN_POOL: String(cfg.mobileMinPool ?? 5),
    STEP5B_MOBILE_MAX_CONNECTING: String(cfg.mobileMaxConnecting ?? 2),
    STEP5B_WEBSITE_MAX_POOL: String(cfg.websiteMaxPool ?? 20),
    STEP5B_WEBSITE_MIN_POOL: String(cfg.websiteMinPool ?? 2),
    STEP5B_REDIS_TIMEOUT_MS: String(cfg.redisTimeoutMs ?? 100),
    STEP5B_PREWARM_POOL: cfg.prewarmPool ? 'true' : 'false',
  };
  for (const kind of ['mobile', 'website']) {
    const log = fs.openSync(path.join(outDir, `${cfg.label}-${kind}.log`), 'w');
    const child = spawn(process.execPath, ['scripts/phase12-step5b/server.cjs', kind], {
      cwd: root, windowsHide: true, env: envBase, stdio: ['ignore', log, log],
    });
    fs.closeSync(log);
    children.push(child);
  }
  for (let i = 0; i < 80; i++) {
    if (children.some(c => c.exitCode !== null)) throw Error('Step5B local API startup failed');
    const ready = await Promise.all([5140, 5141].map(p =>
      fetch('http://127.0.0.1:' + p + '/health/ready', { signal: AbortSignal.timeout(500) }).then(r => r.ok).catch(() => false)
    ));
    if (ready.every(Boolean)) return children;
    await new Promise(r => setTimeout(r, 250));
  }
  throw Error('Step5B API readiness deadline');
}

async function stopApis(children) {
  for (const c of children) c.kill('SIGTERM');
  await Promise.all(children.map(c => new Promise(r => {
    if (c.exitCode !== null) return r();
    c.once('exit', r);
    setTimeout(() => { try { c.kill(); } catch {} r(); }, 10000).unref();
  })));
}

async function warmPublicCaches(includeShowcase = false) {
  const f = JSON.parse(fs.readFileSync(path.join(root, 'tmp/phase12-step4/private/load.json')));
  const paths = ['ui/runtime?campaignVersion=1', 'cities', 'categories', 'plans', 'ads'];
  if (includeShowcase) {
    paths.push(`offers/home-showcase?latitude=18&longitude=73&cityId=${f.city}`);
    paths.push(`services/categories?cityId=${f.city}`);
  }
  for (const p of paths) {
    const r = await fetch('http://127.0.0.1:5140/' + p, { signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw Error('Warmup failed on ' + p);
    await r.arrayBuffer();
  }
}

async function runStage(cfg) {
  const f = JSON.parse(fs.readFileSync(path.join(root, 'tmp/phase12-step4/private/load.json')));
  step4Uri(f.uri);
  const k6Bin = fs.readdirSync(path.join(root, 'tmp/phase12-step4/tools'), { withFileTypes: true })
    .filter(d => d.isDirectory())
    .map(d => path.join(root, 'tmp/phase12-step4/tools', d.name, 'k6.exe'))
    .find(p => fs.existsSync(p));
  if (!k6Bin) throw Error('k6 binary missing');

  const outBase = path.join(outDir, cfg.label);
  const children = await startApis(cfg);
  let exitCode = 1;
  try {
    if (cfg.prepareAuth) {
      execFileSync(process.execPath, ['scripts/phase12-step4/prepare-auth.cjs'], { cwd: root, stdio: 'pipe', windowsHide: true });
    }
    if (cfg.warmCache) {
      await warmPublicCaches(cfg.warmShowcase);
    }

    const m = require('../../mobile/backend/node_modules/mongoose');
    await m.connect(step4Uri(f.uri), { autoIndex: false, maxPoolSize: 2, minPoolSize: 0, serverSelectionTimeoutMS: 3000 });
    const mdb = m.connection.db;
    const cpuSnap = () => os.cpus().reduce((a, c) => { a.idle += c.times.idle; a.total += Object.values(c.times).reduce((x, y) => x + y, 0); return a; }, { idle: 0, total: 0 });
    let priorCpu = cpuSnap();
    const samples = [];
    const sampleFile = fs.createWriteStream(outBase + '-monitor.ndjson');
    let child;

    async function sample() {
      const nowCpu = cpuSnap();
      const hostCpuPercent = (1 - (nowCpu.idle - priorCpu.idle) / Math.max(1, nowCpu.total - priorCpu.total)) * 100;
      priorCpu = nowCpu;
      const backends = {};
      for (const [name, port] of [['mobile', 5140], ['website', 5141]]) {
        try {
          const r = await fetch(localUrl('http://127.0.0.1:' + port) + '/__internal/metrics', { headers: { authorization: 'Bearer ' + f.metricsKey }, signal: AbortSignal.timeout(5000) });
          backends[name] = r.ok ? await r.json() : { unavailable: true };
        } catch {
          backends[name] = { unavailable: true };
        }
      }
      let mongo = {};
      try {
        const s = await mdb.admin().serverStatus();
        mongo = { connections: s.connections, mem: s.mem, opcounters: s.opcounters };
      } catch {
        mongo = { unavailable: true };
      }
      const row = { at: new Date().toISOString(), host: { cpuPercent: hostCpuPercent, freeBytes: os.freemem(), totalBytes: os.totalmem() }, backends, mongo };
      samples.push(row);
      sampleFile.write(JSON.stringify(row) + '\n');
    }

    await sample();
    const scriptPath = cfg.script || path.join('scripts/phase12-step4', (cfg.scenario || 'normal') + '.js');
    const ips = cfg.ips || '127.0.2.2-127.0.2.250';
    const k6Log = fs.openSync(outBase + '.log', 'w');
    const startedAt = Date.now();
    child = spawn(k6Bin, ['run', '--address', '127.0.0.1:6565', '--local-ips', ips, '--no-color', scriptPath], {
      cwd: root,
      windowsHide: true,
      env: {
        ...process.env,
        K6_NO_USAGE_REPORT: 'true',
        TEST_KIND: cfg.scenario || 'normal',
        VUS: String(cfg.vus || 5),
        MAX_VUS: String(cfg.maxVus || 50),
        RATE: String(cfg.rate || 8),
        DURATION: cfg.duration || '30s',
        HOLD_DURATION: cfg.holdDuration || '40s',
        THINK_MIN: String(cfg.thinkMin ?? ((cfg.scenario || 'normal') === 'arrival' ? 0 : 3)),
        THINK_SPREAD: String(cfg.thinkSpread ?? ((cfg.scenario || 'normal') === 'arrival' ? 0 : 4)),
        SUMMARY: outBase + '-summary.json',
      },
      stdio: ['ignore', k6Log, k6Log],
    });
    let busy = false;
    const timer = setInterval(async () => { if (busy) return; busy = true; try { await sample(); } finally { busy = false; } }, 2500);
    exitCode = await new Promise((resolve, reject) => { child.once('exit', resolve); child.once('error', reject); });
    clearInterval(timer);
    while (busy) await new Promise(r => setTimeout(r, 50));
    await sample();
    sampleFile.end();
    fs.closeSync(k6Log);
    await m.disconnect();

    const s = fs.existsSync(outBase + '-summary.json') ? JSON.parse(fs.readFileSync(outBase + '-summary.json')) : null;
    const post = samples.slice(1);
    const mobPools = post.map(x => x.backends?.mobile?.db?.pool).filter(Boolean);
    const first5s = samples[2] || samples[1] || samples[0];
    const last = samples[samples.length - 1];
    const mobLastPool = last?.backends?.mobile?.db?.pool || {};
    const mobLastCache = last?.backends?.mobile?.db?.cache || {};
    const webLastPool = last?.backends?.website?.db?.pool || {};
    const hostMaxCpu = Math.max(...post.map(x => x.host.cpuPercent || 0), 0);
    const maxLoopMs = Math.max(...post.map(x => x.backends?.mobile?.eventLoop?.maxMs || 0), 0);
    const maxMongoConn = Math.max(...post.map(x => x.mongo?.connections?.current || 0), 0);
    const mobRssMaxMiB = Math.round(Math.max(...post.map(x => x.backends?.mobile?.db?.process?.rssBytes || 0), 0) / 1048576);
    const core = s?.metrics?.core_latency?.values || {};
    const heavy = s?.metrics?.heavy_latency?.values || {};
    const rl = s?.metrics?.rate_limited?.values?.count || 0;
    const drops = s?.metrics?.dropped_iterations?.values?.count || 0;
    const unexpRate = s?.metrics?.unexpected_failure?.values?.rate || 0;
    const semRate = s?.metrics?.semantic_failure?.values?.rate || 0;
    const reqs = s?.metrics?.http_reqs?.values?.count || 0;
    const rps = +(reqs / Math.max(1, (Date.now() - startedAt) / 1000)).toFixed(2);
    const qualified = exitCode === 0 && s && (core['p(95)'] || 0) < 500 && (heavy['p(95)'] || 0) < 2000 && unexpRate < 0.01 && semRate < 0.01 && rl === 0 && drops === 0 && hostMaxCpu < 90;

    return {
      label: cfg.label,
      scenario: cfg.scenario || 'normal',
      vus: cfg.vus,
      duration: cfg.duration || '30s',
      config: {
        mobileMaxPool: cfg.mobileMaxPool ?? 30,
        mobileMinPool: cfg.mobileMinPool ?? 5,
        mobileMaxConnecting: cfg.mobileMaxConnecting ?? 2,
        websiteMaxPool: cfg.websiteMaxPool ?? 20,
        websiteMinPool: cfg.websiteMinPool ?? 2,
        redisTimeoutMs: cfg.redisTimeoutMs ?? 100,
        prewarmPool: !!cfg.prewarmPool,
        warmCache: !!cfg.warmCache,
      },
      exitCode,
      qualified,
      reqs,
      rps,
      coreP50Ms: +(core.med || 0).toFixed(2),
      coreP95Ms: +(core['p(95)'] || 0).toFixed(2),
      coreP99Ms: +(core['p(99)'] || 0).toFixed(2),
      heavyP95Ms: +(heavy['p(95)'] || 0).toFixed(2),
      unexpRate,
      semRate,
      rl,
      drops,
      hostMaxCpu: +hostMaxCpu.toFixed(1),
      mobRssMaxMiB,
      maxLoopMs: +maxLoopMs.toFixed(1),
      maxMongoConn,
      initialActiveConns: samples[0]?.backends?.mobile?.db?.pool?.activeConnections || 0,
      mobPeakPoolActive: Math.max(...mobPools.map(p => p.activeConnections || 0), 0),
      mobPeakWaitQ: Math.max(...mobPools.map(p => p.waitQueueDepth || 0), 0),
      mobAvgCheckoutWaitMs: +(mobLastPool.avgCheckoutWaitMs || 0).toFixed(2),
      mobMaxCheckoutWaitMs: +(mobLastPool.maxCheckoutWaitMs || 0).toFixed(2),
      mobCheckoutWaitTotalMs: Math.round(mobLastPool.checkoutWaitMsTotal || 0),
      mobPoolSatTotal: mobLastPool.poolSaturationTotal || 0,
      first5sWaitTotalMs: Math.round(first5s?.backends?.mobile?.db?.pool?.checkoutWaitMsTotal || 0),
      webAvgWaitMs: +(webLastPool.avgCheckoutWaitMs || 0).toFixed(2),
      redisHits: mobLastCache.hits || 0,
      redisMisses: mobLastCache.misses || 0,
      redisErrors: mobLastCache.errors || 0,
      redisFallbacks: mobLastCache.fallbacks || 0,
      redisBackpressure: mobLastCache.backpressure || 0,
      redisHitRatio: +(mobLastCache.hitRatio || 0).toFixed(4),
      redisAvgReadMs: mobLastCache.readCalls ? +(mobLastCache.readMs / mobLastCache.readCalls).toFixed(3) : 0,
    };
  } finally {
    await stopApis(children);
  }
}

module.exports = { runStage, percentile, outDir };
