const fs = require('node:fs'), path = require('node:path');
const { runStage, outDir } = require('./runner.cjs');

async function main() {
  const resultsFile = path.join(outDir, 'progressive-results.json');
  const results = [];
  const save = (row) => {
    results.push(row);
    fs.writeFileSync(resultsFile, JSON.stringify(results, null, 2));
    console.log('PROG_ROW', JSON.stringify(row));
  };

  // Base Step 5B evidence-selected configuration
  const tuned = {
    mobileMaxPool: 30,
    mobileMinPool: 20,
    mobileMaxConnecting: 2,
    websiteMaxPool: 20,
    websiteMinPool: 4,
    redisTimeoutMs: 250,
    prewarmPool: true,
    warmCache: true,
    warmShowcase: true,
  };

  // 1. Cold-start performance (no external warmup, no prewarm vs with prewarm)
  save(await runStage({
    ...tuned,
    label: 'cold-no-prewarm-100',
    vus: 100,
    duration: '60s',
    prepareAuth: true,
    prewarmPool: false,
    warmCache: false,
    warmShowcase: false,
    ips: '127.0.2.2-127.0.3.1',
  }));
  save(await runStage({
    ...tuned,
    label: 'cold-poolprewarm-100',
    vus: 100,
    duration: '60s',
    warmCache: false,
    warmShowcase: false,
    ips: '127.0.3.2-127.0.4.1',
  }));

  // 2. Progressive warm VU qualification: 100 -> 150 -> 200 -> 250 -> (500 only if 250 qualifies)
  let highestQualified = 0;
  for (const [idx, vus] of [100, 150, 200, 250, 500].entries()) {
    if (vus === 500 && highestQualified < 250) {
      console.log('GATING 500 VUs: 250 VUs did not qualify');
      break;
    }
    const row = await runStage({
      ...tuned,
      label: `opt-warm-normal-${vus}`,
      vus,
      duration: '60s',
      ips: `127.0.${10 + idx * 3}.2-127.0.${12 + idx * 3}.250`,
    });
    save(row);
    if (row.qualified) {
      highestQualified = vus;
    } else if (vus >= 100) {
      // Stop further VU escalation when acceptance fails
      break;
    }
  }

  // 3. Gradual traffic ramp-up vs sudden 250-VU cold-start spike (all startup calls included)
  save(await runStage({
    ...tuned,
    label: 'opt-gradual-ramp-250',
    scenario: 'normal',
    script: 'scripts/phase12-step5b/ramp.js',
    vus: 250,
    duration: '80s',
    holdDuration: '40s',
    ips: '127.0.30.2-127.0.32.1',
  }));
  save(await runStage({
    ...tuned,
    label: 'opt-sudden-spike-250-cold',
    vus: 250,
    duration: '60s',
    warmCache: false,
    warmShowcase: false,
    ips: '127.0.33.2-127.0.35.1',
  }));

  // 4. Pool max re-evaluation on post-optimization sudden 250 VUs (30/20 vs 40/20 vs 50/30)
  for (const [mMax, mMin, wMax, wMin] of [[40, 20, 20, 4], [50, 20, 30, 6]]) {
    save(await runStage({
      ...tuned,
      mobileMaxPool: mMax,
      mobileMinPool: mMin,
      websiteMaxPool: wMax,
      websiteMinPool: wMin,
      label: `opt-pool-${mMax}-${wMax}-250`,
      vus: 250,
      duration: '60s',
      ips: `127.0.${40 + mMax}.2-127.0.${42 + mMax}.1`,
    }));
  }

  // 5. Progressive arrival-rate testing (zero think time, maxVUs=25, multi-IP loopback range matching existing tests)
  for (const [idx, rate] of [8, 15, 20, 25].entries()) {
    const row = await runStage({
      ...tuned,
      label: `opt-arrival-${rate}`,
      scenario: 'arrival',
      vus: 5,
      maxVus: 25,
      rate,
      duration: '60s',
      ips: `127.0.${60 + idx}.2-127.0.${60 + idx}.101`,
    });
    save(row);
    if (!row.qualified) break;
  }
}

main().catch(err => {
  console.error('PROGRESSIVE_FAILED:', err);
  process.exitCode = 1;
});
