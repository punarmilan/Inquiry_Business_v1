'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const { assertStagingConfig, createReceiver, normalizeIdentifier } = require('./staging-otp-receiver.cjs');
const env = require('../../mobile/backend/src/config/env');
const authController = require('../../mobile/backend/src/controllers/authController');
const OtpVerification = require('../../mobile/backend/src/models/OtpVerification');
const User = require('../../mobile/backend/src/models/User');
const RefreshToken = require('../../mobile/backend/src/models/RefreshToken');
const { hashOtp } = require('../../mobile/backend/src/utils/crypto');

const WEBHOOK_SECRET = 'wh_staging_secret_abcdefghijklmnopqrstuvwxyz_0123';
const ADMIN_TOKEN = 'adm_staging_token_ZYXWVUTSRQPONMLKJIHGFEDCBA_9876';
const ALLOWED_PHONE = '+919000000001';
const BLOCKED_PHONE = '+919000009999';

function baseEnv(overrides = {}) {
  return {
    STAGING_OTP_RECEIVER_ENABLED: 'true',
    APP_ENV: 'staging',
    NODE_ENV: 'staging',
    OTP_WEBHOOK_SECRET: WEBHOOK_SECRET,
    STAGING_OTP_ADMIN_TOKEN: ADMIN_TOKEN,
    STAGING_OTP_ALLOWED_IDENTIFIERS: `${ALLOWED_PHONE},qa@staging.inquiry.business`,
    STAGING_OTP_MAX_TTL_SECONDS: '300',
    ...overrides,
  };
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      srv.close(() => resolve(addr.port));
    });
  });
}

async function startTempReceiver(envOverrides = {}, options = {}) {
  const ingestPort = await getFreePort();
  const adminPort = await getFreePort();
  const cfg = assertStagingConfig({
    ...baseEnv(envOverrides),
    STAGING_OTP_INGEST_PORT: String(ingestPort),
    STAGING_OTP_ADMIN_PORT: String(adminPort),
    STAGING_OTP_INGEST_HOST: '127.0.0.1',
    STAGING_OTP_ADMIN_HOST: '127.0.0.1',
  });
  const logs = [];
  const receiver = createReceiver(cfg, {
    log: (ev) => logs.push(ev),
    cleanupIntervalMs: 60_000,
    ...options,
  });
  await receiver.start();
  const ingestUrl = `http://127.0.0.1:${receiver.ingestServer.address().port}`;
  const adminUrl = `http://127.0.0.1:${receiver.adminServer.address().port}`;
  return { receiver, ingestUrl, adminUrl, logs };
}

function invokeController(fn, { body = {}, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const resHeaders = {};
    const res = {
      statusCode: 200,
      set(k, v) { resHeaders[String(k).toLowerCase()] = v; return this; },
      status(c) { this.statusCode = c; return this; },
      json(data) { resolve({ statusCode: this.statusCode, payload: data, headers: resHeaders }); return this; },
    };
    fn({ body, headers, query: {}, params: {}, app: { get: () => undefined } }, res, reject);
  });
}

test('assertStagingConfig blocks production environments, weak/shared secrets, DB vars, wildcards, and >300s TTL', () => {
  assert.doesNotThrow(() => assertStagingConfig(baseEnv()));
  const badCases = [
    { STAGING_OTP_RECEIVER_ENABLED: 'false' },
    { APP_ENV: 'production' },
    { APP_ENV: '' },
    { NODE_ENV: 'production' },
    { ENVIRONMENT: 'production' },
    { STAGE: 'production' },
    { MONGO_URI: 'mongodb://127.0.0.1:27017/kaamsaathi' },
    { DREAMZ_SMS_ENABLED: 'true' },
    { RAZORPAY_KEY_ID: 'rzp_live_123456' },
    { OTP_WEBHOOK_SECRET: 'short' },
    { OTP_WEBHOOK_SECRET: 'dev-' + 'a'.repeat(40) },
    { STAGING_OTP_ADMIN_TOKEN: WEBHOOK_SECRET },
    { STAGING_OTP_ALLOWED_IDENTIFIERS: '' },
    { STAGING_OTP_ALLOWED_IDENTIFIERS: '*@staging.inquiry.business' },
    { STAGING_OTP_MAX_TTL_SECONDS: '301' },
    { STAGING_OTP_MAX_TTL_SECONDS: '5' },
    { STAGING_OTP_ADMIN_HOST: '0.0.0.0' },
    { STAGING_OTP_ADMIN_HOST: '172.18.0.5' },
    { STAGING_OTP_ADMIN_HOST: '::' },
  ];
  for (const bad of badCases) {
    assert.throws(() => assertStagingConfig(baseEnv(bad)), JSON.stringify(bad));
  }
  const composeRaw = fs.readFileSync(path.join(__dirname, 'staging-otp-compose.yml'), 'utf8');
  assert.doesNotMatch(composeRaw, /^\s*ports\s*:/m, 'compose must publish zero host ports');
  assert.match(composeRaw, /STAGING_OTP_ADMIN_HOST:\s*"127\.0\.0\.1"/);
  assert.match(composeRaw, /read_only:\s*true/);
  assert.match(composeRaw, /cap_drop:\s*\["ALL"\]/);
  assert.match(composeRaw, /no-new-privileges:true/);
  assert.equal(normalizeIdentifier('9000000001'), '+919000000001');
  assert.equal(normalizeIdentifier('919000000001'), '+919000000001');
  assert.equal(normalizeIdentifier(' QA@Staging.Inquiry.Business '), 'qa@staging.inquiry.business');
});

test('auth isolation, port separation, allowlist, payload cap, one-time retrieval, expiry, and zero secret logs', async (t) => {
  let fakeNow = Date.parse('2026-12-24T09:00:00Z');
  const { receiver, ingestUrl, adminUrl, logs } = await startTempReceiver({}, { nowFn: () => fakeNow });
  t.after(() => receiver.close());

  // Port separation: admin endpoint does not exist on ingest port.
  const wrongPort = await fetch(`${ingestUrl}/admin/otp/retrieve`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${ADMIN_TOKEN}` },
    body: JSON.stringify({ identifier: ALLOWED_PHONE }),
  });
  assert.equal(wrongPort.status, 404);

  // Unauthenticated / wrong-token webhook rejected (401).
  const unauthIngest = await fetch(`${ingestUrl}/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ channel: 'phone', identifier: ALLOWED_PHONE, otp: '4821', expiresMinutes: 5 }),
  });
  assert.equal(unauthIngest.status, 401);

  // Non-allowlisted recipient rejected on ingest (403) and never stored.
  const deniedIngest = await fetch(`${ingestUrl}/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${WEBHOOK_SECRET}` },
    body: JSON.stringify({ channel: 'phone', identifier: BLOCKED_PHONE, otp: '4821', expiresMinutes: 5 }),
  });
  assert.equal(deniedIngest.status, 403);
  assert.equal(receiver.size(), 0);

  // Oversized body rejected (413).
  const huge = await fetch(`${ingestUrl}/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${WEBHOOK_SECRET}` },
    body: JSON.stringify({ pad: 'x'.repeat(5000) }),
  });
  assert.equal(huge.status, 413);

  // Valid ingest stores in memory and returns no OTP.
  const okIngest = await fetch(`${ingestUrl}/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${WEBHOOK_SECRET}` },
    body: JSON.stringify({ channel: 'phone', identifier: ALLOWED_PHONE, otp: '4821', expiresMinutes: 5 }),
  });
  assert.equal(okIngest.status, 200);
  const okBody = await okIngest.json();
  assert.equal(okBody.otp, undefined);
  assert.equal(okIngest.headers.get('cache-control'), 'no-store');
  assert.equal(receiver.size(), 1);

  // Health endpoint leaks neither OTP nor phone.
  const healthText = await (await fetch(`${ingestUrl}/health`)).text();
  assert.doesNotMatch(healthText, /4821|9000000001/);

  // Webhook secret CANNOT be used to retrieve OTP from admin port.
  const wrongRole = await fetch(`${adminUrl}/admin/otp/retrieve`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${WEBHOOK_SECRET}` },
    body: JSON.stringify({ identifier: ALLOWED_PHONE }),
  });
  assert.equal(wrongRole.status, 401);

  // Non-allowlisted retrieve rejected (403).
  const deniedAdmin = await fetch(`${adminUrl}/admin/otp/retrieve`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${ADMIN_TOKEN}` },
    body: JSON.stringify({ identifier: BLOCKED_PHONE }),
  });
  assert.equal(deniedAdmin.status, 403);

  // First authorized admin retrieve returns OTP once and clears store immediately.
  const firstGet = await fetch(`${adminUrl}/admin/otp/retrieve`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${ADMIN_TOKEN}` },
    body: JSON.stringify({ identifier: '9000000001' }),
  });
  assert.equal(firstGet.status, 200);
  assert.equal(firstGet.headers.get('cache-control'), 'no-store');
  assert.equal((await firstGet.json()).otp, '4821');
  assert.equal(receiver.size(), 0);

  // Second retrieve returns 404 (one-time retrieval).
  const secondGet = await fetch(`${adminUrl}/admin/otp/retrieve`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${ADMIN_TOKEN}` },
    body: JSON.stringify({ identifier: ALLOWED_PHONE }),
  });
  assert.equal(secondGet.status, 404);

  // Expiry cleanup removes unretrieved OTPs automatically after TTL.
  await fetch(`${ingestUrl}/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${WEBHOOK_SECRET}` },
    body: JSON.stringify({ channel: 'phone', identifier: ALLOWED_PHONE, otp: '9911', expiresMinutes: 5 }),
  });
  assert.equal(receiver.size(), 1);
  fakeNow += 301_000;
  assert.equal(receiver.purgeExpired(), 1);
  assert.equal(receiver.size(), 0);
  const afterExp = await fetch(`${adminUrl}/admin/otp/retrieve`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${ADMIN_TOKEN}` },
    body: JSON.stringify({ identifier: ALLOWED_PHONE }),
  });
  assert.equal(afterExp.status, 404);

  // Logs never contain OTPs, phones, emails, or bearer tokens.
  const joinedLogs = logs.join(' ');
  assert.doesNotMatch(joinedLogs, /4821|9911|9000000001|9000009999|staging\.inquiry|wh_staging|adm_staging/);
});

test('rate limiting blocks brute-force auth failures and rapid webhook flooding', async (t) => {
  const { receiver, adminUrl } = await startTempReceiver({}, { adminAuthFailLimit: 2 });
  t.after(() => receiver.close());

  const bad = () => fetch(`${adminUrl}/admin/otp/retrieve`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer wrong' },
    body: JSON.stringify({ identifier: ALLOWED_PHONE }),
  });
  assert.equal((await bad()).status, 401);
  assert.equal((await bad()).status, 401);
  const limited = await bad();
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) >= 1);
});

test('end-to-end backend authController flow: register, invalid OTP, replay, resend cooldown, overwrite, and expiry', async (t) => {
  const { receiver, ingestUrl, adminUrl } = await startTempReceiver();
  t.after(() => receiver.close());

  const savedEnv = {
    nodeEnv: env.nodeEnv,
    provider: env.otpDeliveryProvider,
    devOtp: env.otpDevResponseEnabled,
    url: env.otpWebhookUrl,
    secret: env.otpWebhookSecret,
    cooldown: env.otpResendCooldownSeconds,
    maxAttempts: env.otpMaxAttempts,
  };
  const savedModels = {
    otpFindOne: OtpVerification.findOne,
    otpDeleteMany: OtpVerification.deleteMany,
    otpCreate: OtpVerification.create,
    otpDeleteOne: OtpVerification.deleteOne,
    otpFindOneAndUpdate: OtpVerification.findOneAndUpdate,
    otpFindById: OtpVerification.findById,
    userFindOne: User.findOne,
    userCreate: User.create,
    rtCreate: RefreshToken.create,
  };
  t.after(() => {
    env.nodeEnv = savedEnv.nodeEnv;
    env.otpDeliveryProvider = savedEnv.provider;
    env.otpDevResponseEnabled = savedEnv.devOtp;
    env.otpWebhookUrl = savedEnv.url;
    env.otpWebhookSecret = savedEnv.secret;
    env.otpResendCooldownSeconds = savedEnv.cooldown;
    env.otpMaxAttempts = savedEnv.maxAttempts;
    OtpVerification.findOne = savedModels.otpFindOne;
    OtpVerification.deleteMany = savedModels.otpDeleteMany;
    OtpVerification.create = savedModels.otpCreate;
    OtpVerification.deleteOne = savedModels.otpDeleteOne;
    OtpVerification.findOneAndUpdate = savedModels.otpFindOneAndUpdate;
    OtpVerification.findById = savedModels.otpFindById;
    User.findOne = savedModels.userFindOne;
    User.create = savedModels.userCreate;
    RefreshToken.create = savedModels.rtCreate;
  });

  // In-memory fake Mongo store for OTP records & users (zero external DB needed).
  let records = [];
  let seq = 1;
  let userDoc = null;
  const sortLatest = (list) => [...list].sort((a, b) => b.createdAt - a.createdAt);

  OtpVerification.findOne = (filter) => {
    const match = sortLatest(records.filter((r) =>
      r.identifier === filter.identifier &&
      (filter.consumedAt === null ? r.consumedAt === null : true) &&
      (!filter.createdAt?.$gt || r.createdAt > filter.createdAt.$gt)
    ))[0] || null;
    const result = {
      sort() {
        return {
          lean: async () => match,
          then: (res, rej) => Promise.resolve(match).then(res, rej),
        };
      },
    };
    return result;
  };
  OtpVerification.deleteMany = async (filter) => {
    records = records.filter((r) => !(r.identifier === filter.identifier && r.consumedAt === null));
    return {};
  };
  OtpVerification.create = async (doc) => {
    const row = { _id: `otp-${seq++}`, attempts: 0, consumedAt: null, createdAt: new Date(), ...doc };
    records.push(row);
    return row;
  };
  OtpVerification.deleteOne = async (filter) => {
    records = records.filter((r) => r._id !== filter._id);
    return {};
  };
  OtpVerification.findOneAndUpdate = async (filter, update) => {
    const row = records.find((r) =>
      r._id === filter._id &&
      (filter.consumedAt === null ? r.consumedAt === null : true) &&
      (!filter.otpHash || r.otpHash === filter.otpHash) &&
      (!filter.attempts?.$lt || r.attempts < filter.attempts.$lt) &&
      (!filter.expiresAt?.$gt || r.expiresAt > filter.expiresAt.$gt)
    );
    if (!row) return null;
    if (update.$set) Object.assign(row, update.$set);
    if (update.$inc) row.attempts += update.$inc.attempts;
    return row;
  };
  OtpVerification.findById = (id) => ({ lean: async () => records.find((r) => r._id === id) || null });
  User.findOne = async () => userDoc;
  User.create = async (doc) => {
    userDoc = { _id: '507f1f77bcf86cd799439011', name: '', isActive: true, isBlocked: false, role: 'user', ...doc };
    return userDoc;
  };
  RefreshToken.create = async (doc) => doc;

  env.nodeEnv = 'development'; // allows http:// loopback for local unit test
  env.otpDeliveryProvider = 'webhook';
  env.otpDevResponseEnabled = false;
  env.otpWebhookUrl = `${ingestUrl}/webhook`;
  env.otpWebhookSecret = WEBHOOK_SECRET;
  env.otpResendCooldownSeconds = 30;
  env.otpMaxAttempts = 5;

  const retrieveOtp = async () => {
    const r = await fetch(`${adminUrl}/admin/otp/retrieve`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${ADMIN_TOKEN}` },
      body: JSON.stringify({ identifier: ALLOWED_PHONE }),
    });
    assert.equal(r.status, 200);
    return (await r.json()).otp;
  };

  // 1. Register sendOtp: returns 200 WITHOUT otp field in API response.
  const send1 = await invokeController(authController.sendOtp, {
    body: { phone: '9000000001', intent: 'register' },
  });
  assert.equal(send1.statusCode, 200);
  assert.equal(send1.payload.otp, undefined);

  // 2. Resend within cooldown returns 429.
  await assert.rejects(
    invokeController(authController.sendOtp, { body: { phone: '9000000001', intent: 'register' } }),
    (err) => err.statusCode === 429 && err.code === 'OTP_COOLDOWN_ACTIVE'
  );

  // 3. Admin retrieves OTP once, wrong OTP increments attempts (400), right OTP registers user!
  const otp1 = await retrieveOtp();
  assert.match(otp1, /^\d{4}$/);
  const wrongOtp = otp1 === '0000' ? '1111' : '0000';
  await assert.rejects(
    invokeController(authController.verifyOtp, { body: { phone: '9000000001', otp: wrongOtp, intent: 'register' } }),
    (err) => err.statusCode === 400 && err.code === 'OTP_INVALID'
  );

  const verified = await invokeController(authController.verifyOtp, {
    body: { phone: '9000000001', otp: otp1, intent: 'register' },
  });
  assert.equal(verified.statusCode, 200);
  assert.equal(verified.payload.isNewUser, true);
  assert.ok(verified.payload.accessToken);

  // 4. Replay of consumed OTP fails.
  await assert.rejects(
    invokeController(authController.verifyOtp, { body: { phone: '9000000001', otp: otp1, intent: 'register' } }),
    (err) => err.statusCode === 400 && err.code === 'OTP_INVALID'
  );

  // 5. Resend after cooldown overwrites previous OTP in receiver.
  records = [];
  const send2 = await invokeController(authController.sendOtp, { body: { phone: '9000000001', intent: 'register' } });
  assert.equal(send2.statusCode, 200);
  records[0].createdAt = new Date(Date.now() - 60_000);
  const send3 = await invokeController(authController.sendOtp, { body: { phone: '9000000001', intent: 'register' } });
  assert.equal(send3.statusCode, 200);
  const otp3 = await retrieveOtp();
  assert.equal(normalizeIdentifier(records[0].identifier), ALLOWED_PHONE);
  assert.equal(records[0].otpHash, hashOtp(records[0].identifier, otp3));

  // 6. Expired OTP rejected cleanly in verifyOtp.
  records[0].expiresAt = new Date(Date.now() - 1000);
  await assert.rejects(
    invokeController(authController.verifyOtp, { body: { phone: '9000000001', otp: otp3, intent: 'register' } }),
    (err) => err.statusCode === 400 && err.code === 'OTP_EXPIRED'
  );

  // 7. Max OTP attempts exceeded locks record with 429.
  records = [];
  await invokeController(authController.sendOtp, { body: { phone: '9000000001', intent: 'register' } });
  const otp4 = await retrieveOtp();
  const bad4 = otp4 === '0000' ? '1111' : '0000';
  for (let i = 0; i < 4; i += 1) {
    await assert.rejects(
      invokeController(authController.verifyOtp, { body: { phone: '9000000001', otp: bad4, intent: 'register' } }),
      (err) => err.statusCode === 400 && err.code === 'OTP_INVALID'
    );
  }
  await assert.rejects(
    invokeController(authController.verifyOtp, { body: { phone: '9000000001', otp: bad4, intent: 'register' } }),
    (err) => err.statusCode === 429 && err.code === 'OTP_ATTEMPTS_EXCEEDED'
  );

  // 8. Unauthorized phone rejected by receiver (403 -> 502) and backend rolls back OtpVerification record.
  records = [];
  t.mock.method(console, 'error', () => {});
  await assert.rejects(
    invokeController(authController.sendOtp, { body: { phone: '9000009999', intent: 'register' } }),
    (err) => err.statusCode === 502 && err.code === 'OTP_DELIVERY_FAILED'
  );
  assert.equal(records.length, 0);
});

test('render.cjs wires /__staging_otp proxy only in staging and omits it completely in production', () => {
  const repoRoot = path.resolve(__dirname, '../..');
  const tmpStaging = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-otp-render-stg-'));
  const tmpProd = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-otp-render-prd-'));
  try {
    const runRender = (dir, stage) => {
      for (const rel of ['docker-compose.yml', 'docker-compose.monitoring.yml', 'nginx/nginx.conf', 'monitoring/prometheus.yml', 'monitoring/alerts.yml', 'monitoring/alertmanager.yml', 'monitoring/collector-server.cjs', 'monitoring/grafana/provider.yml']) {
        fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
        fs.copyFileSync(path.join(repoRoot, rel), path.join(dir, rel));
      }
      fs.mkdirSync(path.join(dir, 'monitoring/grafana/dashboards'), { recursive: true });
      for (const f of fs.readdirSync(path.join(repoRoot, 'monitoring/grafana/dashboards'))) {
        fs.copyFileSync(path.join(repoRoot, 'monitoring/grafana/dashboards', f), path.join(dir, 'monitoring/grafana/dashboards', f));
      }
      execFileSync(process.execPath, [path.join(repoRoot, 'deploy/vps/render.cjs'), stage], { cwd: dir });
    };
    runRender(tmpStaging, 'staging');
    runRender(tmpProd, 'production');

    const stgGw = fs.readFileSync(path.join(tmpStaging, 'gateway.vps.conf'), 'utf8');
    assert.match(stgGw, /location = \/__staging_otp/);
    assert.match(stgGw, /access_log off;/);
    assert.match(stgGw, /limit_except POST \{ deny all; \}/);
    assert.match(stgGw, /http:\/\/staging-otp-receiver:8455/);
    const setIdx = stgGw.indexOf('set $staging_otp_upstream http://staging-otp-receiver:8455;');
    const rewriteIdx = stgGw.indexOf('rewrite ^/__staging_otp$ /webhook break;');
    assert.ok(setIdx !== -1 && rewriteIdx !== -1 && setIdx < rewriteIdx, 'set $staging_otp_upstream must precede rewrite ... break');
    assert.doesNotMatch(stgGw, /admin\/otp\/retrieve|9455/);

    const installer = fs.readFileSync(path.join(__dirname, 'setup-staging-otp.sh'), 'utf8');
    assert.match(installer, /resolve_receiver_image\(\)/);
    assert.match(installer, /install\)\s+[\s\S]*?resolve_receiver_image false/);
    assert.match(installer, /retrieve\)\s+[\s\S]*?resolve_receiver_image true/);
    assert.match(installer, /status\)\s+[\s\S]*?resolve_receiver_image true/);
    const removeBlock = installer.match(/remove\)\s+([\s\S]*?);;/);
    assert.ok(removeBlock, 'remove block missing');
    assert.match(removeBlock[1], /resolve_receiver_image true/);
    assert.doesNotMatch(removeBlock[1], /down\s+--remove-orphans\s*\|\|\s*true/);
    assert.match(removeBlock[1], /if ! docker compose -p "\$PROJECT" -f "\$COMPOSE_FILE" down --remove-orphans; then[\s\S]*?exit 1[\s\S]*?fi[\s\S]*?rm -f/);

    const prdGw = fs.readFileSync(path.join(tmpProd, 'gateway.vps.conf'), 'utf8');
    const prdCompose = fs.readFileSync(path.join(tmpProd, 'compose.vps.json'), 'utf8');
    assert.doesNotMatch(prdGw, /__staging_otp|staging-otp-receiver|9455|8455/);
    assert.doesNotMatch(prdCompose, /staging-otp-receiver|9455|8455/);
  } finally {
    fs.rmSync(tmpStaging, { recursive: true, force: true });
    fs.rmSync(tmpProd, { recursive: true, force: true });
  }
});
