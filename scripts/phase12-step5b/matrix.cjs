const fs = require('node:fs'), path = require('node:path');
const { runStage, outDir } = require('./runner.cjs');

async function runTuning() {
  const resultsFile = path.join(outDir, 'tuning-results.json');
  const results = [];
  const save = (row) => {
    results.push(row);
    fs.writeFileSync(resultsFile, JSON.stringify(results, null, 2));
    console.log('TUNING_ROW', JSON.stringify(row));
  };

  // All tuning stages use sudden 250-VU cold-API bursts (30s) without external warmups unless flagged,
  // isolating the startup/burst variable under test.
  const specs = [
    // Matrix 1: minPoolSize comparison (maxPool=30, maxConnecting=2, redisTimeoutMs=100)
    { label: 'm-min5-c2-rt100', vus: 250, duration: '30s', prepareAuth: true, mobileMaxPool: 30, mobileMinPool: 5, mobileMaxConnecting: 2, redisTimeoutMs: 100, prewarmPool: false, warmCache: false },
    { label: 'm-min10-c2-rt100', vus: 250, duration: '30s', mobileMaxPool: 30, mobileMinPool: 10, mobileMaxConnecting: 2, redisTimeoutMs: 100, prewarmPool: false, warmCache: false },
    { label: 'm-min15-c2-rt100', vus: 250, duration: '30s', mobileMaxPool: 30, mobileMinPool: 15, mobileMaxConnecting: 2, redisTimeoutMs: 100, prewarmPool: false, warmCache: false },
    { label: 'm-min20-c2-rt100', vus: 250, duration: '30s', mobileMaxPool: 30, mobileMinPool: 20, mobileMaxConnecting: 2, redisTimeoutMs: 100, prewarmPool: false, warmCache: false },
    // Matrix 2: maxConnecting comparison (isolates socket ramp rate with minPool=5)
    { label: 'm-min5-c4-rt100', vus: 250, duration: '30s', mobileMaxPool: 30, mobileMinPool: 5, mobileMaxConnecting: 4, redisTimeoutMs: 100, prewarmPool: false, warmCache: false },
    { label: 'm-min5-c6-rt100', vus: 250, duration: '30s', mobileMaxPool: 30, mobileMinPool: 5, mobileMaxConnecting: 6, redisTimeoutMs: 100, prewarmPool: false, warmCache: false },
    // Matrix 3: Redis command timeout comparison (minPool=5, maxConnecting=2)
    { label: 'm-min5-c2-rt150', vus: 250, duration: '30s', mobileMaxPool: 30, mobileMinPool: 5, mobileMaxConnecting: 2, redisTimeoutMs: 150, prewarmPool: false, warmCache: false },
    { label: 'm-min5-c2-rt200', vus: 250, duration: '30s', mobileMaxPool: 30, mobileMinPool: 5, mobileMaxConnecting: 2, redisTimeoutMs: 200, prewarmPool: false, warmCache: false },
    { label: 'm-min5-c2-rt250', vus: 250, duration: '30s', mobileMaxPool: 30, mobileMinPool: 5, mobileMaxConnecting: 2, redisTimeoutMs: 250, prewarmPool: false, warmCache: false },
    // Matrix 4: Connection pool max comparison (with pool+cache prewarmed using minPool=15, maxConnecting=4, rt=200)
    { label: 'm-pool-30-20-prewarm', vus: 250, duration: '30s', mobileMaxPool: 30, mobileMinPool: 15, mobileMaxConnecting: 4, websiteMaxPool: 20, websiteMinPool: 4, redisTimeoutMs: 200, prewarmPool: true, warmCache: true },
    { label: 'm-pool-40-20-prewarm', vus: 250, duration: '30s', mobileMaxPool: 40, mobileMinPool: 15, mobileMaxConnecting: 4, websiteMaxPool: 20, websiteMinPool: 4, redisTimeoutMs: 200, prewarmPool: true, warmCache: true },
    { label: 'm-pool-50-30-prewarm', vus: 250, duration: '30s', mobileMaxPool: 50, mobileMinPool: 20, mobileMaxConnecting: 6, websiteMaxPool: 30, websiteMinPool: 6, redisTimeoutMs: 200, prewarmPool: true, warmCache: true },
  ];

  for (const spec of specs) {
    save(await runStage({ ...spec, ips: '127.0.2.2-127.0.4.1' }));
  }
}

runTuning().catch(err => {
  console.error('TUNING_FAILED:', err);
  process.exitCode = 1;
});
