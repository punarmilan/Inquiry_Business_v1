// Runs Step 5B + Step 7 distributed verification + full 21-suite Phase 12 regression suite cleanly with full teardown.
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { execFileSync, spawn } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const outDir = path.join(root, 'tmp/phase12-step7');
const regOut = path.join(root, 'tmp/phase12-step5/regression-final');
const docker = 'E:/Docker/resources/bin/docker.exe';
const mongodBin = 'C:/Program Files/MongoDB/Server/8.3/bin/mongod.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const isPortOpen = (port) =>
  new Promise((resolve) => {
    const s = net.connect(port, '127.0.0.1');
    s.once('connect', () => { s.destroy(); resolve(true); });
    s.once('error', () => resolve(false));
  });

async function waitHttp(url) {
  for (let i = 0; i < 60; i++) {
    const ok = await fetch(url, { signal: AbortSignal.timeout(1000) }).then((r) => r.ok).catch(() => false);
    if (ok) return;
    await sleep(250);
  }
  throw new Error('Timed out waiting for ' + url);
}

async function startMongodIfNeeded(port, dbpath, cacheGiB, logName) {
  if (await isPortOpen(port)) return null;
  const child = spawn(
    mongodBin,
    [
      '--bind_ip', '127.0.0.1',
      '--port', String(port),
      '--dbpath', path.join(root, dbpath),
      '--wiredTigerCacheSizeGB', String(cacheGiB),
      '--quiet',
      '--logpath', path.join(outDir, logName),
      '--logappend',
    ],
    { cwd: root, windowsHide: true, stdio: 'ignore' }
  );
  for (let i = 0; i < 60; i++) {
    if (await isPortOpen(port)) return child;
    await sleep(250);
  }
  throw new Error(`Timed out starting mongod on ${port}`);
}

async function stopChild(child) {
  if (!child || child.exitCode !== null) return;
  child.kill('SIGTERM');
  await new Promise((r) => {
    child.once('exit', r);
    setTimeout(() => {
      if (child.exitCode === null) try { child.kill('SIGKILL'); } catch {}
      r();
    }, 8000).unref();
  });
}

async function main() {
  fs.mkdirSync(regOut, { recursive: true });
  fs.mkdirSync(outDir, { recursive: true });

  const started = [];
  let viteChild = null;
  try {
    console.log('=== Starting Isolated MongoDB (27038 & 27039), Redis (6395), and Admin Vite (5187) ===');
    started.push(await startMongodIfNeeded(27038, 'tmp/phase12-mongo', 0.25, 'mongod-27038-reg.log'));
    started.push(await startMongodIfNeeded(27039, 'tmp/phase12-step2-mongo', 0.5, 'mongod-27039-reg.log'));

    console.log('=== Step 5B Cache Coalescing Verification ===');
    execFileSync(process.execPath, ['--test', 'scripts/phase12-step5b/step5b.test.cjs'], {
      cwd: root,
      stdio: 'inherit',
      windowsHide: true,
    });

    console.log('=== Step 7 Distributed Rate-Limit Verification ===');
    execFileSync(process.execPath, ['--test', '--test-timeout=120000', 'scripts/phase12-step7/distributed-rate-limit.test.cjs'], {
      cwd: root,
      stdio: 'inherit',
      windowsHide: true,
    });

    // distributed-rate-limit tears down 6395/6397 on exit, so bring up 6395 for 21-suite regression
    execFileSync(docker, ['compose', '-f', 'tmp/phase12-step5/redis.compose.yml', 'up', '-d', '--wait'], {
      cwd: root,
      stdio: 'inherit',
      windowsHide: true,
    });

    const viteBin = path.join(root, 'website/admin-frontend/node_modules/vite/bin/vite.js');
    const viteLog = fs.openSync(path.join(outDir, 'admin-vite-dev.log'), 'w');
    viteChild = spawn(process.execPath, [viteBin, '--host', '127.0.0.1', '--port', '5187', '--strictPort'], {
      cwd: path.join(root, 'website/admin-frontend'),
      windowsHide: true,
      stdio: ['ignore', viteLog, viteLog],
    });
    fs.closeSync(viteLog);
    await waitHttp('http://127.0.0.1:5187');

    console.log('=== Running All 21 Phase 12 Regression Suites ===');
    execFileSync(process.execPath, ['scripts/phase12-step5/regression.cjs'], {
      cwd: root,
      stdio: 'inherit',
      windowsHide: true,
      env: {
        ...process.env,
        STEP5_REGRESSION_OUTPUT: 'tmp/phase12-step5/regression-final',
        ADMIN_DEV_URL: 'http://127.0.0.1:5187',
      },
    });
  } finally {
    await stopChild(viteChild);
    try {
      execFileSync(docker, ['compose', '-f', 'tmp/phase12-step5/redis.compose.yml', 'down', '--timeout', '3'], {
        cwd: root,
        windowsHide: true,
        timeout: 15000,
      });
    } catch {}
    for (const m of started) {
      await stopChild(m);
    }
  }

  const results = JSON.parse(fs.readFileSync(path.join(regOut, 'results.json'), 'utf8'));
  fs.writeFileSync(path.join(outDir, 'regression-results.json'), JSON.stringify(results, null, 2));
  const totalTests = results.reduce((s, r) => s + (r.tests || 0), 0);
  const totalPass = results.reduce((s, r) => s + (r.pass || 0), 0);
  const totalFail = results.reduce((s, r) => s + (r.fail || 0), 0);
  const totalSkip = results.reduce((s, r) => s + (r.skipped || 0), 0);
  const failedSuites = results.filter((r) => r.exitCode !== 0 || (r.fail || 0) > 0);
  console.log(JSON.stringify({
    suites: results.length,
    suitesPassed: results.filter((r) => r.exitCode === 0).length,
    totalTests,
    totalPass,
    totalFail,
    totalSkip,
    failedSuites: failedSuites.map((f) => f.name),
  }, null, 2));
  if (failedSuites.length > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error('STEP7_REGRESSION_ERROR:', err);
  process.exitCode = 1;
});
