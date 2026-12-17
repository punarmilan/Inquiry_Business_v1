// Authenticated end-to-end verification of System Monitoring UI against live Prometheus (9095) and Alertmanager (9096),
// using an isolated ephemeral C: MongoDB admin account (never touching dev/prod user records).
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');
const bcrypt = require('../../website/backend/node_modules/bcryptjs');
const { chromium } = require('../../website/admin-frontend/node_modules/@playwright/test');

const root = path.resolve(__dirname, '../..');
const outDir = 'C:/InquiryExperts-TestWorkspace/step10c-browser';
const mongoDir = path.join(outDir, 'mongo');
fs.mkdirSync(mongoDir, { recursive: true });

const mongodBin = 'C:/Program Files/MongoDB/Server/8.3/bin/mongod.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isPortOpen = (port) =>
  new Promise((resolve) => {
    const s = net.connect(port, '127.0.0.1');
    s.once('connect', () => { s.destroy(); resolve(true); });
    s.once('error', () => resolve(false));
  });

async function main() {
  const mongoPort = 27049;
  const mongoProc = spawn(
    mongodBin,
    ['--bind_ip', '127.0.0.1', '--port', String(mongoPort), '--dbpath', mongoDir, '--wiredTigerCacheSizeGB', '0.25', '--quiet', '--logpath', path.join(outDir, 'mongod.log'), '--logappend'],
    { cwd: root, windowsHide: true, stdio: 'ignore' }
  );
  let server = null;
  let browser = null;
  let webDb = null;

  try {
    for (let i = 0; i < 40; i++) {
      if (await isPortOpen(mongoPort)) break;
      await sleep(250);
    }
    assert.ok(await isPortOpen(mongoPort), 'Isolated C: mongod must start');

    // Configure isolated website backend instance wired to live Prometheus/Alertmanager
    const env = require('../../website/backend/src/config/env');
    env.nodeEnv = 'development';
    env.mongoUri = `mongodb://127.0.0.1:${mongoPort}/inquiryexperts_step10c_qa`;
    env.jwtAccessSecret = crypto.randomBytes(32).toString('hex');
    env.jwtRefreshSecret = crypto.randomBytes(32).toString('hex');
    env.rateLimitDisabled = true;

    webDb = require('../../website/backend/src/config/db');
    await webDb.connectDB({ uri: env.mongoUri, pool: { ...env.mongoPool, maxPoolSize: 5, minPoolSize: 1 } });

    const AdminUser = require('../../website/backend/src/models/AdminUser');
    const qaEmail = 'qa-monitoring@inquiry.business';
    const qaPassword = 'QaOnly!Monitoring2026';
    const passwordHash = await bcrypt.hash(qaPassword, 10);
    await AdminUser.deleteMany({ email: qaEmail });
    await AdminUser.create({ name: 'Step10C QA Admin', email: qaEmail, passwordHash, role: 'super-admin', isActive: true });

    const webApp = require('../../website/backend/src/app');
    server = http.createServer(webApp);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const apiPort = server.address().port;

    // Generate a few real read-only dev API hits so rate/latency series stay populated
    await Promise.all([
      fetch('http://127.0.0.1:5000/categories'),
      fetch('http://127.0.0.1:5000/cities'),
      fetch('http://127.0.0.1:5001/health/ready'),
    ]);

    // Check unauthenticated rejection on REAL dev backend (5001)
    assert.equal((await fetch('http://127.0.0.1:5001/monitoring/overview')).status, 401);
    assert.equal((await fetch('http://127.0.0.1:5001/monitoring/system')).status, 401);
    assert.equal((await fetch('http://127.0.0.1:5000/internal/metrics')).status, 404);
    assert.equal((await fetch('http://127.0.0.1:5001/internal/metrics')).status, 404);

    const installed = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright/chromium-1234/chrome-win64/chrome.exe');
    browser = await chromium.launch({ headless: true, ...(fs.existsSync(installed) ? { executablePath: installed } : {}) });
    const context = await browser.newContext({ viewport: { width: 1440, height: 1100 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    const pageErrors = [];
    const leakedSecrets = [];
    const secretNeedle = fs.readFileSync(path.join(root, 'tmp/phase12-step10/private/prometheus-password'), 'utf8').trim();
    page.on('pageerror', (e) => pageErrors.push(e.message));

    // Proxy API calls from live Vite http://localhost:5173 -> isolated real auth + live Prometheus backend
    await page.route('http://localhost:5001/**', async (route) => {
      const req = route.request();
      const targetUrl = req.url().replace('http://localhost:5001', `http://127.0.0.1:${apiPort}`);
      const headers = { ...req.headers() };
      delete headers.host;
      delete headers['content-length'];
      const res = await fetch(targetUrl, {
        method: req.method(),
        headers,
        body: ['GET', 'HEAD'].includes(req.method()) ? undefined : req.postData() || undefined,
      });
      const text = await res.text();
      if (secretNeedle && text.includes(secretNeedle)) leakedSecrets.push(targetUrl);
      const resHeaders = { 'access-control-allow-origin': 'http://localhost:5173', 'content-type': res.headers.get('content-type') || 'application/json' };
      await route.fulfill({ status: res.status, headers: resHeaders, body: text });
    });

    // 1. Unauthenticated access redirects to /login
    await page.goto('http://localhost:5173/monitoring', { waitUntil: 'domcontentloaded' });
    await page.waitForURL('**/login', { timeout: 10000 });

    // 2. Real admin login form submission
    await page.fill('input[type="email"], input[name="email"]', qaEmail);
    await page.fill('input[type="password"], input[name="password"]', qaPassword);
    await page.click('button[type="submit"]');
    await page.waitForFunction(() => !window.location.pathname.includes('/login'), { timeout: 10000 });

    // 3. Navigate to /monitoring
    await page.goto('http://localhost:5173/monitoring', { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'System Monitoring' }).waitFor({ state: 'visible', timeout: 15000 });
    await page.getByText('Live Application Users & Connections').waitFor({ state: 'visible', timeout: 15000 });
    await page.getByText('Alertmanager & Rule Status (22 rules)').waitFor({ state: 'visible', timeout: 15000 });

    // Toggle "Show all 22 rules" briefly and verify
    await page.getByRole('button', { name: 'Show all 22 rules' }).click();
    await page.getByText('BackendDown').waitFor({ state: 'visible', timeout: 5000 });
    await page.getByRole('button', { name: 'Hide all 22 rules' }).click();

    // Test time range filter & manual refresh
    await page.getByRole('button', { name: '15m', exact: true }).click();
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await page.waitForTimeout(600);
    await page.getByRole('button', { name: '30m', exact: true }).click();
    await page.waitForTimeout(600);

    const tabs = [
      ['system', 'System'],
      ['backend', 'Backend'],
      ['database', 'Database'],
      ['redis', 'Redis'],
      ['docker', 'Containers'],
      ['socket', 'Socket.IO'],
      ['capacity', 'Load & capacity'],
    ];

    const tabResults = [];
    for (const [id, label] of tabs) {
      await page.getByRole('tab', { name: label }).click();
      await page.waitForTimeout(900);
      const alertVisible = await page.getByText('Monitoring is unavailable').isVisible().catch(() => false);
      assert.equal(alertVisible, false, `Tab ${label} must not show unavailable alert`);
      const text = await page.locator('#main-content').innerText();
      assert.equal(text.includes(secretNeedle), false, 'Secret leaked into DOM');
      const file = path.join(outDir, `tab-${id}.png`);
      await page.screenshot({ path: file, fullPage: true });
      tabResults.push({ id, label, file, bytes: fs.statSync(file).size, hasNoDataOrDisabled: text.includes('No Data') || text.includes('Disabled') });
    }

    assert.deepEqual(pageErrors, [], 'Browser console pageErrors must be empty');
    assert.deepEqual(leakedSecrets, [], 'No monitoring secrets may leak');

    const summary = {
      at: new Date().toISOString(),
      unauthRedirectsToLogin: true,
      realBackend5001Unauth401: true,
      pageErrors: pageErrors.length,
      leakedSecrets: leakedSecrets.length,
      tabs: tabResults,
    };
    fs.writeFileSync(path.join(outDir, 'e2e-verification.json'), JSON.stringify(summary, null, 2));
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (server) await new Promise((r) => { server.closeAllConnections?.(); server.close(r); }).catch(() => {});
    if (webDb) await webDb.disconnectDB({ force: true }).catch(() => {});
    if (mongoProc.exitCode === null) {
      mongoProc.kill('SIGTERM');
      await sleep(800);
      if (mongoProc.exitCode === null) try { mongoProc.kill('SIGKILL'); } catch {}
    }
    fs.rmSync(mongoDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('STEP10C_E2E_ERROR:', err);
  process.exitCode = 1;
});
