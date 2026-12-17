const fs = require('node:fs'), path = require('node:path');
const { runStage, outDir } = require('./runner.cjs');

async function main() {
  const resultsFile = path.join(outDir, 'progressive-results.json');
  const existing = JSON.parse(fs.readFileSync(resultsFile, 'utf8')).filter(r => !r.label.startsWith('opt-arrival-'));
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
  for (const [idx, rate] of [8, 15, 20, 25].entries()) {
    const row = await runStage({
      ...tuned,
      label: `opt-arrival-${rate}`,
      scenario: 'arrival',
      vus: 5,
      maxVus: 25,
      rate,
      duration: '60s',
      thinkMin: 0,
      thinkSpread: 0,
      ips: `127.0.${70 + idx}.2-127.0.${70 + idx}.101`,
    });
    existing.push(row);
    fs.writeFileSync(resultsFile, JSON.stringify(existing, null, 2));
    console.log('ARRIVAL_ROW', JSON.stringify(row));
    if (!row.qualified) break;
  }
}

main().catch(err => {
  console.error('ARRIVAL_FAILED:', err);
  process.exitCode = 1;
});
