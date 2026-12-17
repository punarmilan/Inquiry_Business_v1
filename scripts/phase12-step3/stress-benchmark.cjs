process.env.NODE_ENV = 'test';
process.env.DISABLE_RATE_LIMIT = 'true';

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

const mobileEnv = require('../../mobile/backend/src/config/env');
const webEnv = require('../../website/backend/src/config/env');
const mobileDb = require('../../mobile/backend/src/config/db');
const webDb = require('../../website/backend/src/config/db');
const mobileApp = require('../../mobile/backend/src/app');
const webApp = require('../../website/backend/src/app');
const jwt = require('../../mobile/backend/node_modules/jsonwebtoken');
const mobileMongoose = require('../../mobile/backend/node_modules/mongoose');
const webMongoose = require('../../website/backend/node_modules/mongoose');

const root = path.resolve(__dirname, '../..');
const fixtures = JSON.parse(fs.readFileSync(path.join(root, 'tmp/phase12-step2/fixtures.json'), 'utf8'));
const fixture = fixtures[fixtures.length - 1]; // 100,000-record dataset

mobileEnv.jwtAccessSecret = 'synthetic-step3-only-signing-material-123456789';
webEnv.jwtAccessSecret = 'synthetic-step3-only-signing-material-123456789';

const percentile = (arr, p) => {
  const sorted = [...arr].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)] || 0;
};

const hit = (port, urlPath, token) =>
  new Promise((resolve) => {
    const t0 = performance.now();
    const req = http.get(
      {
        host: '127.0.0.1',
        port,
        path: urlPath,
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          resolve({ status: res.statusCode, ms: performance.now() - t0 });
        });
      }
    );
    req.setTimeout(30000, () => {
      req.destroy(new Error('HTTP client timeout'));
    });
    req.on('error', () => {
      resolve({ status: 0, ms: performance.now() - t0 });
    });
  });

const runConcurrentRound = async ({ label, mobilePool, webPool, concurrency, requestsPerBackend, includeHeavy = false }) => {
  await Promise.all([mobileDb.disconnectDB(), webDb.disconnectDB()]);
  await Promise.all([
    mobileDb.connectDB({ uri: fixture.uri, pool: mobilePool }),
    webDb.connectDB({ uri: fixture.uri, pool: webPool }),
  ]);

  const mServer = http.createServer(mobileApp);
  const wServer = http.createServer(webApp);
  await Promise.all([
    new Promise((r) => mServer.listen(0, '127.0.0.1', r)),
    new Promise((r) => wServer.listen(0, '127.0.0.1', r)),
  ]);
  const mPort = mServer.address().port;
  const wPort = wServer.address().port;

  const ownerToken = jwt.sign({ sub: fixture.owner, type: 'access' }, mobileEnv.jwtAccessSecret, { expiresIn: '1h' });
  const adminToken = jwt.sign({ sub: fixture.admin, type: 'access' }, webEnv.jwtAccessSecret, { expiresIn: '1h' });

  const mobileUrls = includeHeavy
    ? [`/offers/mine`, `/businesses/${fixture.business}`, `/offers/nearby?latitude=18&longitude=73&cityId=${fixture.city}&paginationMode=cursor`]
    : ['/offers/mine', '/payments/mine', '/services/bookings?paginationMode=cursor', '/ui/runtime?campaignVersion=1'];
  const webUrls = includeHeavy
    ? ['/dashboard/stats', '/users', '/hyperlocal/cities']
    : ['/users', '/hyperlocal/cities', '/ui/releases', '/reports'];

  // Warmup
  await Promise.all([
    hit(mPort, mobileUrls[0], ownerToken),
    hit(wPort, webUrls[0], adminToken),
  ]);

  const mStartMetrics = mobileDb.dbMonitor.getMetrics().pool;
  const wStartMetrics = webDb.dbMonitor.getMetrics().pool;
  const cpuBefore = process.cpuUsage();
  const wallStart = performance.now();

  const tasks = [];
  for (let i = 0; i < requestsPerBackend; i += 1) {
    tasks.push({ which: 'mobile', port: mPort, url: mobileUrls[i % mobileUrls.length], token: ownerToken });
    tasks.push({ which: 'website', port: wPort, url: webUrls[i % webUrls.length], token: adminToken });
  }

  let cursor = 0;
  const results = { mobile: [], website: [] };
  const worker = async () => {
    while (cursor < tasks.length) {
      const idx = cursor++;
      const item = tasks[idx];
      const r = await hit(item.port, item.url, item.token);
      results[item.which].push(r);
    }
  };
  await Promise.all(Array.from({ length: concurrency * 2 }, () => worker()));

  const wallMs = performance.now() - wallStart;
  const cpuDelta = process.cpuUsage(cpuBefore);
  const memAfter = process.memoryUsage();
  const status = await mobileMongoose.connection.db.admin().serverStatus();

  const mEnd = mobileDb.dbMonitor.getMetrics().pool;
  const wEnd = webDb.dbMonitor.getMetrics().pool;

  const avgWait = (end, start) => {
    const checkouts = (end.checkoutsTotal + end.checkoutFailuresTotal) - (start.checkoutsTotal + start.checkoutFailuresTotal);
    const waitMs = end.checkoutWaitMsTotal - start.checkoutWaitMsTotal;
    return checkouts > 0 ? Number((waitMs / checkouts).toFixed(3)) : 0;
  };

  await Promise.all([
    new Promise((r) => mServer.close(r)),
    new Promise((r) => wServer.close(r)),
  ]);

  const summarize = (list) => {
    const times = list.map((x) => x.ms);
    const errors = list.filter((x) => x.status !== 200).length;
    const timeouts503 = list.filter((x) => x.status === 503).length;
    return {
      count: list.length,
      p50Ms: Number(percentile(times, 0.5).toFixed(2)),
      p95Ms: Number(percentile(times, 0.95).toFixed(2)),
      errorRate: Number((errors / list.length).toFixed(4)),
      status503Count: timeouts503,
    };
  };

  return {
    label,
    concurrencyPerBackend: concurrency,
    totalSimultaneousOps: concurrency * 2,
    wallMs: Number(wallMs.toFixed(2)),
    throughputOpsPerSec: Number(((tasks.length / wallMs) * 1000).toFixed(1)),
    mobile: {
      maxPoolSize: mobilePool.maxPoolSize,
      ...summarize(results.mobile),
      activeConnections: mEnd.activeConnections,
      saturationDelta: mEnd.poolSaturationTotal - mStartMetrics.poolSaturationTotal,
      waitQueueTimeoutsDelta: mEnd.waitQueueTimeoutsTotal - mStartMetrics.waitQueueTimeoutsTotal,
      operationTimeoutsDelta: mEnd.operationTimeoutsTotal - mStartMetrics.operationTimeoutsTotal,
      avgPoolWaitMs: avgWait(mEnd, mStartMetrics),
      maxPoolWaitMs: mEnd.maxCheckoutWaitMs,
    },
    website: {
      maxPoolSize: webPool.maxPoolSize,
      ...summarize(results.website),
      activeConnections: wEnd.activeConnections,
      saturationDelta: wEnd.poolSaturationTotal - wStartMetrics.poolSaturationTotal,
      waitQueueTimeoutsDelta: wEnd.waitQueueTimeoutsTotal - wStartMetrics.waitQueueTimeoutsTotal,
      operationTimeoutsDelta: wEnd.operationTimeoutsTotal - wStartMetrics.operationTimeoutsTotal,
      avgPoolWaitMs: avgWait(wEnd, wStartMetrics),
      maxPoolWaitMs: wEnd.maxCheckoutWaitMs,
    },
    process: {
      cpuMs: Number(((cpuDelta.user + cpuDelta.system) / 1000).toFixed(1)),
      rssMiB: Number((memAfter.rss / 1048576).toFixed(1)),
      heapUsedMiB: Number((memAfter.heapUsed / 1048576).toFixed(1)),
    },
    mongoServer: {
      currentConnections: status.connections.current,
      availableConnections: status.connections.available,
      residentMiB: status.mem.resident,
    },
  };
};

async function main() {
  const poolProfiles = [
    {
      name: 'conservative_30_20',
      mobile: { ...mobileEnv.mongoPool, maxPoolSize: 30, minPoolSize: 5 },
      web: { ...webEnv.mongoPool, maxPoolSize: 20, minPoolSize: 2 },
    },
    {
      name: 'baseline_driver_100_100',
      mobile: { ...mobileEnv.mongoPool, maxPoolSize: 100, minPoolSize: 0 },
      web: { ...webEnv.mongoPool, maxPoolSize: 100, minPoolSize: 0 },
    },
    {
      name: 'tight_10_5',
      mobile: { ...mobileEnv.mongoPool, maxPoolSize: 10, minPoolSize: 2, waitQueueTimeoutMS: 5000 },
      web: { ...webEnv.mongoPool, maxPoolSize: 5, minPoolSize: 1, waitQueueTimeoutMS: 5000 },
    },
    {
      name: 'elevated_50_30',
      mobile: { ...mobileEnv.mongoPool, maxPoolSize: 50, minPoolSize: 5 },
      web: { ...webEnv.mongoPool, maxPoolSize: 30, minPoolSize: 5 },
    },
  ];

  const concurrencyLevels = [10, 50, 100, 250];
  const report = { dataset: { n: fixture.n, dataSizeBytes: fixture.dataSizeBytes }, matrix: [], bottleneckConcurrency: [] };

  for (const profile of poolProfiles) {
    for (const c of concurrencyLevels) {
      const requestsPerBackend = Math.max(c * 2, 100);
      const row = await runConcurrentRound({
        label: profile.name,
        mobilePool: profile.mobile,
        webPool: profile.web,
        concurrency: c,
        requestsPerBackend,
      });
      report.matrix.push(row);
      console.log(
        `[${profile.name}] conc=${c}/svc (${c * 2} total) | tput=${row.throughputOpsPerSec}/s | ` +
        `mobile p50=${row.mobile.p50Ms}ms p95=${row.mobile.p95Ms}ms err=${row.mobile.errorRate} | ` +
        `web p50=${row.website.p50Ms}ms p95=${row.website.p95Ms}ms err=${row.website.errorRate} | ` +
        `mongoConns=${row.mongoServer.currentConnections}`
      );
    }
  }

  // Task 9: Check heavy bottleneck endpoints under conservative 30/20 pool at 10 and 25 concurrent requests per backend.
  for (const c of [10, 25]) {
    const row = await runConcurrentRound({
      label: 'bottlenecks_30_20',
      mobilePool: poolProfiles[0].mobile,
      webPool: poolProfiles[0].web,
      concurrency: c,
      requestsPerBackend: c * 2,
      includeHeavy: true,
    });
    report.bottleneckConcurrency.push(row);
    console.log(
      `[bottlenecks_30_20] conc=${c}/svc | tput=${row.throughputOpsPerSec}/s | ` +
      `mobile p50=${row.mobile.p50Ms}ms p95=${row.mobile.p95Ms}ms err=${row.mobile.errorRate} | ` +
      `web p50=${row.website.p50Ms}ms p95=${row.website.p95Ms}ms err=${row.website.errorRate}`
    );
  }

  fs.mkdirSync(path.join(root, 'tmp/phase12-step3'), { recursive: true });
  fs.writeFileSync(path.join(root, 'tmp/phase12-step3/stress-results.json'), JSON.stringify(report, null, 2));
  await Promise.all([mobileDb.disconnectDB(), webDb.disconnectDB(), webMongoose.disconnect().catch(() => {})]);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
