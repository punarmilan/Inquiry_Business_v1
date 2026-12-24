// Isolated live-MongoDB concurrency, DB-uniqueness, and E2E security verification for Step 12B (Tasks 5, 6, 7).
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { Readable } = require('node:stream');

const root = path.resolve(__dirname, '../..');
const defaultWorkspaceBase = fs.existsSync('C:/InquiryExperts-TestWorkspace') ? 'C:/InquiryExperts-TestWorkspace' : os.tmpdir();
const runDir = process.env.STEP12B_TEST_DIR || path.join(defaultWorkspaceBase, `step12b-sec-${Date.now()}`);
const mongoDir = path.join(runDir, 'mongo');
fs.mkdirSync(mongoDir, { recursive: true });
const resolveMongodBin = () => {
  const candidates = [
    process.env.MONGOD_BIN,
    path.join(root, '.local-mongo', 'bin', process.platform === 'win32' ? 'mongod.exe' : 'mongod'),
    'C:/Program Files/MongoDB/Server/8.3/bin/mongod.exe',
  ].filter(Boolean);
  return candidates.find((candidate) => fs.existsSync(candidate)) || 'mongod';
};
const mongodBin = resolveMongodBin();
const mongoPort = Number(process.env.STEP12B_MONGO_PORT || 27046);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isPortOpen = (port) =>
  new Promise((resolve) => {
    const s = net.connect(port, '127.0.0.1');
    s.once('connect', () => { s.destroy(); resolve(true); });
    s.once('error', () => resolve(false));
  });

const invokeApp = (expressApp, { method = 'GET', url = '/', headers = {}, body = undefined } = {}) =>
  new Promise((resolve, reject) => {
    const payload = typeof body === 'string' ? body : body === undefined ? '' : JSON.stringify(body);
    const req = Readable.from(payload ? [Buffer.from(payload)] : []);
    req.method = method;
    req.url = url;
    req.originalUrl = url;
    req.headers = {
      ...(payload ? { 'content-length': String(Buffer.byteLength(payload)), 'content-type': 'application/json' } : {}),
      ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])),
    };
    req.connection = { remoteAddress: '127.0.0.1' };
    req.socket = { remoteAddress: '127.0.0.1' };
    req.ip = '127.0.0.1';

    const chunks = [];
    const outHeaders = {};
    const res = {
      statusCode: 200,
      headersSent: false,
      locals: {},
      setHeader(name, value) { outHeaders[String(name).toLowerCase()] = value; },
      set(name, value) { this.setHeader(name, value); return this; },
      getHeader(name) { return outHeaders[String(name).toLowerCase()]; },
      getHeaders() { return outHeaders; },
      removeHeader(name) { delete outHeaders[String(name).toLowerCase()]; },
      writeHead(code, hdrs) {
        this.statusCode = code;
        if (hdrs) Object.entries(hdrs).forEach(([k, v]) => this.setHeader(k, v));
        return this;
      },
      write(chunk) {
        if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        return true;
      },
      end(chunk) {
        if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        this.headersSent = true;
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch {}
        resolve({ status: this.statusCode, headers: outHeaders, text, json });
      },
    };
    expressApp(req, res, reject);
  });

let mongod = null;
let mobileConn = null;
let webConn = null;

const validateIsolatedStep12bUri = (raw) => {
  const url = new URL(raw);
  if (
    url.protocol !== 'mongodb:' ||
    !['127.0.0.1', 'localhost'].includes(url.hostname) ||
    url.username ||
    url.password ||
    !/^\/inquiryexperts_step12b_[a-zA-Z0-9_]+$/.test(url.pathname)
  ) {
    throw new Error('STEP12B_MONGO_URI must target an isolated loopback inquiryexperts_step12b_* database');
  }
  return raw;
};

test.before(async () => {
  process.env.NODE_ENV = 'test';
  process.env.REDIS_ENABLED = 'false';
  process.env.RATE_LIMIT_REDIS_ENABLED = 'false';
  process.env.SOCKET_REDIS_ENABLED = 'false';
  process.env.MONITORING_ENABLED = 'false';
  process.env.DISABLE_RATE_LIMIT = 'true';

  let dbUri = `mongodb://127.0.0.1:${mongoPort}/inquiryexperts_step12b_sec`;
  if (process.env.STEP12B_MONGO_URI) {
    dbUri = validateIsolatedStep12bUri(process.env.STEP12B_MONGO_URI);
  } else {
    mongod = spawn(
      mongodBin,
      ['--bind_ip', '127.0.0.1', '--port', String(mongoPort), '--dbpath', mongoDir, '--wiredTigerCacheSizeGB', '0.25', '--quiet', '--logpath', path.join(runDir, 'mongod.log'), '--logappend'],
      { cwd: root, windowsHide: true, stdio: 'ignore' }
    );
    for (let i = 0; i < 60; i++) {
      if (await isPortOpen(mongoPort)) break;
      await sleep(250);
    }
    assert.ok(await isPortOpen(mongoPort), 'Isolated C: mongod on 27046 must start');
  }

  const mobileMongoose = require('../../mobile/backend/node_modules/mongoose');
  const webMongoose = require('../../website/backend/node_modules/mongoose');
  mobileConn = await mobileMongoose.connect(dbUri, { autoIndex: true });
  webConn = await webMongoose.connect(dbUri, { autoIndex: true });

  const Payment = require('../../mobile/backend/src/models/Payment');
  const WalletTransaction = require('../../mobile/backend/src/models/WalletTransaction');
  await Promise.all([Payment.syncIndexes(), WalletTransaction.syncIndexes()]);
});

test.after(async () => {
  const mobileMongoose = require('../../mobile/backend/node_modules/mongoose');
  const webMongoose = require('../../website/backend/node_modules/mongoose');
  await Promise.allSettled([mobileMongoose.disconnect(), webMongoose.disconnect()]);
  if (mongod && mongod.exitCode === null) {
    mongod.kill('SIGTERM');
    await new Promise((r) => {
      mongod.once('exit', r);
      setTimeout(() => { if (mongod.exitCode === null) try { mongod.kill('SIGKILL'); } catch {} r(); }, 5000).unref();
    });
  }
});

test('Task 5 (MongoDB): OTP hashing, cooldown, provider rollback, expiry, max-attempts, and 8x concurrent single-use verification', async (t) => {
  const env = require('../../mobile/backend/src/config/env');
  const app = require('../../mobile/backend/src/app');
  const User = require('../../mobile/backend/src/models/User');
  const OtpVerification = require('../../mobile/backend/src/models/OtpVerification');

  const orig = {
    provider: env.otpDeliveryProvider,
    url: env.otpWebhookUrl,
    cooldown: env.otpResendCooldownSeconds,
    maxAttempts: env.otpMaxAttempts,
    fetch: global.fetch,
  };
  t.after(() => {
    env.otpDeliveryProvider = orig.provider;
    env.otpWebhookUrl = orig.url;
    env.otpResendCooldownSeconds = orig.cooldown;
    env.otpMaxAttempts = orig.maxAttempts;
    global.fetch = orig.fetch;
  });

  const phone = '9811112233';
  await User.create({ name: 'OTP QA User', phone: '+919811112233', passwordHash: 'x', isActive: true });

  env.otpDeliveryProvider = 'webhook';
  env.otpWebhookUrl = 'https://otp-qa.example.test/send';
  env.otpResendCooldownSeconds = 30;
  env.otpMaxAttempts = 5;

  // 1. Provider failure rolls back persisted OTP record and returns 502
  global.fetch = async () => new Response('gateway down', { status: 500 });
  const failSend = await invokeApp(app, {
    method: 'POST',
    url: '/auth/send-otp',
    body: { phone, intent: 'login' },
  });
  assert.equal(failSend.status, 502);
  assert.equal(await OtpVerification.countDocuments({ identifier: '+919811112233' }), 0);

  // 2. Successful delivery omits OTP from response and stores hashed OTP only
  let deliveredOtp = null;
  global.fetch = async (_u, init) => {
    deliveredOtp = JSON.parse(init.body).otp;
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  const okSend = await invokeApp(app, {
    method: 'POST',
    url: '/auth/send-otp',
    body: { phone, intent: 'login' },
  });
  assert.equal(okSend.status, 200);
  assert.equal(okSend.json.otp, undefined);
  assert.match(String(deliveredOtp), /^\d{4}$/);

  const stored = await OtpVerification.findOne({ identifier: '+919811112233', consumedAt: null }).lean();
  assert.ok(stored && stored.otpHash && !JSON.stringify(stored).includes(deliveredOtp));

  // 3. Immediate resend hits cooldown 429 + Retry-After
  const cooldownHit = await invokeApp(app, {
    method: 'POST',
    url: '/auth/send-otp',
    body: { phone, intent: 'login' },
  });
  assert.equal(cooldownHit.status, 429);
  assert.equal(cooldownHit.json?.error?.code, 'OTP_COOLDOWN_ACTIVE');
  assert.ok(Number(cooldownHit.headers['retry-after']) >= 1);

  // 4. Max attempts lockout
  for (let i = 0; i < 4; i++) {
    const wrong = await invokeApp(app, {
      method: 'POST',
      url: '/auth/verify-otp',
      body: { phone, otp: '0000', intent: 'login' },
    });
    assert.equal(wrong.status, 400);
  }
  const locked = await invokeApp(app, {
    method: 'POST',
    url: '/auth/verify-otp',
    body: { phone, otp: '0000', intent: 'login' },
  });
  assert.equal(locked.status, 429);
  assert.equal(locked.json?.error?.code, 'OTP_ATTEMPTS_EXCEEDED');
  // Valid OTP also blocked once max attempts exhausted
  const afterLock = await invokeApp(app, {
    method: 'POST',
    url: '/auth/verify-otp',
    body: { phone, otp: deliveredOtp, intent: 'login' },
  });
  assert.equal(afterLock.status, 429);

  // 5. Expired OTP check
  await OtpVerification.updateOne({ _id: stored._id }, { $set: { attempts: 0, expiresAt: new Date(Date.now() - 10000) } });
  const expired = await invokeApp(app, {
    method: 'POST',
    url: '/auth/verify-otp',
    body: { phone, otp: deliveredOtp, intent: 'login' },
  });
  assert.equal(expired.status, 400);
  assert.equal(expired.json?.error?.code, 'OTP_EXPIRED');

  // 6. 8x concurrent valid verifyOtp calls -> exactly ONE succeeds, single-use enforced
  await OtpVerification.updateOne({ _id: stored._id }, { $set: { attempts: 0, expiresAt: new Date(Date.now() + 120000) } });
  const race = await Promise.all(
    Array.from({ length: 8 }, () =>
      invokeApp(app, { method: 'POST', url: '/auth/verify-otp', body: { phone, otp: deliveredOtp, intent: 'login' } })
    )
  );
  assert.equal(race.filter((r) => r.status === 200).length, 1, 'Exactly one concurrent verifyOtp may succeed');
  assert.equal(race.filter((r) => r.status === 400).length, 7);

  const replay = await invokeApp(app, {
    method: 'POST',
    url: '/auth/verify-otp',
    body: { phone, otp: deliveredOtp, intent: 'login' },
  });
  assert.equal(replay.status, 400);
});

test('Task 6 (MongoDB): Razorpay wallet top-up, DB uniqueness, concurrent settlement/withdrawal races & atomic admin refund ledger consistency', async (t) => {
  const env = require('../../mobile/backend/src/config/env');
  const mobileApp = require('../../mobile/backend/src/app');
  const webApp = require('../../website/backend/src/app');
  const User = require('../../mobile/backend/src/models/User');
  const Payment = require('../../mobile/backend/src/models/Payment');
  const WalletTransaction = require('../../mobile/backend/src/models/WalletTransaction');
  const AdminUser = require('../../website/backend/src/models/AdminUser');
  const { issueTokenPair: issueMobileTokens } = require('../../mobile/backend/src/utils/tokens');
  const { issueTokenPair: issueAdminTokens } = require('../../website/backend/src/utils/tokens');

  const orig = {
    onlinePay: env.onlinePaymentsEnabled,
    rzpId: env.razorpayKeyId,
    rzpSecret: env.razorpayKeySecret,
    rzpWebhook: env.razorpayWebhookSecret,
    fetch: global.fetch,
  };
  t.after(() => {
    env.onlinePaymentsEnabled = orig.onlinePay;
    env.razorpayKeyId = orig.rzpId;
    env.razorpayKeySecret = orig.rzpSecret;
    env.razorpayWebhookSecret = orig.rzpWebhook;
    global.fetch = orig.fetch;
  });

  env.onlinePaymentsEnabled = true;
  env.razorpayKeyId = 'rzp_test_step12b';
  env.razorpayKeySecret = 'rzp_secret_step12b_123456';
  env.razorpayWebhookSecret = 'whsec_step12b_123456';

  const user = await User.create({
    name: 'Wallet QA User',
    phone: '+919822223344',
    passwordHash: 'x',
    isActive: true,
    wallet: { status: 'verified', balance: 0, upiId: 'qa@upi' },
  });
  const admin = await AdminUser.create({
    name: 'Finance Admin',
    email: 'finance-admin@inquiry.business',
    passwordHash: 'x',
    role: 'admin',
    isActive: true,
  });
  const { accessToken: userToken } = await issueMobileTokens(user);
  const { accessToken: adminToken } = await issueAdminTokens(admin);

  // Direct add-money remains forbidden (403)
  const directAdd = await invokeApp(mobileApp, {
    method: 'POST',
    url: '/users/wallet/add-money',
    headers: { authorization: `Bearer ${userToken}` },
    body: { amount: 500 },
  });
  assert.equal(directAdd.status, 403);
  assert.equal(directAdd.json?.error?.code, 'WALLET_CREDIT_VERIFICATION_REQUIRED');

  // Mock Razorpay server-to-server API
  let orderCounter = 0;
  const orderAmountsPaise = new Map();
  global.fetch = async (url, init) => {
    const u = String(url);
    if (u.endsWith('/orders')) {
      orderCounter += 1;
      const body = JSON.parse(init.body);
      const id = `order_wlt_${orderCounter}`;
      orderAmountsPaise.set(id, body.amount);
      return new Response(JSON.stringify({ id, amount: body.amount, currency: 'INR', status: 'created' }), { status: 200 });
    }
    const payMatch = u.match(/\/payments\/([^/]+)$/);
    if (payMatch) {
      const pid = decodeURIComponent(payMatch[1]);
      return new Response(
        JSON.stringify({ id: pid, order_id: 'order_wlt_1', amount: orderAmountsPaise.get('order_wlt_1'), currency: 'INR', status: 'captured' }),
        { status: 200 }
      );
    }
    const ordPayMatch = u.match(/\/orders\/([^/]+)\/payments$/);
    if (ordPayMatch) {
      const oid = decodeURIComponent(ordPayMatch[1]);
      return new Response(
        JSON.stringify({ items: [{ id: 'pay_wlt_101', order_id: oid, amount: orderAmountsPaise.get(oid), currency: 'INR', status: 'captured' }] }),
        { status: 200 }
      );
    }
    throw new Error('Unexpected fetch URL: ' + u);
  };

  // Create wallet top-up order (250 INR)
  const orderRes = await invokeApp(mobileApp, {
    method: 'POST',
    url: '/payments/wallet-topup-orders',
    headers: { authorization: `Bearer ${userToken}` },
    body: { amount: 250, method: 'upi' },
  });
  assert.equal(orderRes.status, 201);
  const paymentId = orderRes.json.payment._id;
  const rzpOrderId = orderRes.json.payment.providerOrderId;
  const rzpPaymentId = 'pay_wlt_101';
  const rzpSignature = crypto.createHmac('sha256', env.razorpayKeySecret).update(`${rzpOrderId}|${rzpPaymentId}`).digest('hex');

  const webhookBody = JSON.stringify({
    event: 'payment.captured',
    payload: { payment: { entity: { id: rzpPaymentId, order_id: rzpOrderId, amount: 25000, currency: 'INR', status: 'captured' } } },
  });
  const webhookSig = crypto.createHmac('sha256', env.razorpayWebhookSecret).update(webhookBody).digest('hex');

  // Concurrent settlement across native verify + sync + duplicate webhook events (6 parallel)
  const settleRace = await Promise.all([
    invokeApp(mobileApp, {
      method: 'POST',
      url: `/payments/${paymentId}/razorpay-verify`,
      headers: { authorization: `Bearer ${userToken}` },
      body: { razorpayOrderId: rzpOrderId, razorpayPaymentId: rzpPaymentId, razorpaySignature: rzpSignature },
    }),
    invokeApp(mobileApp, {
      method: 'POST',
      url: `/payments/${paymentId}/razorpay-verify`,
      headers: { authorization: `Bearer ${userToken}` },
      body: { razorpayOrderId: rzpOrderId, razorpayPaymentId: rzpPaymentId, razorpaySignature: rzpSignature },
    }),
    invokeApp(mobileApp, {
      method: 'POST',
      url: `/payments/${paymentId}/sync`,
      headers: { authorization: `Bearer ${userToken}` },
    }),
    invokeApp(mobileApp, {
      method: 'POST',
      url: '/payments/webhook',
      headers: { 'content-type': 'application/json', 'x-razorpay-signature': webhookSig },
      body: webhookBody,
    }),
    invokeApp(mobileApp, {
      method: 'POST',
      url: '/payments/webhook',
      headers: { 'content-type': 'application/json', 'x-razorpay-signature': webhookSig },
      body: webhookBody,
    }),
  ]);
  assert.ok(settleRace.every((r) => r.status === 200));

  const userAfterTopup = await User.findById(user._id).lean();
  const topupTxs = await WalletTransaction.find({ user: user._id, payment: paymentId }).lean();
  assert.equal(userAfterTopup.wallet.balance, 250);
  assert.equal(topupTxs.length, 1, 'Exactly ONE wallet ledger credit must exist per top-up Payment');
  assert.equal(topupTxs[0].balanceAfter, 250);

  // DB-enforced uniqueness checks (Payment.providerPaymentId + WalletTransaction.payment)
  await assert.rejects(
    Payment.create({
      orderId: 'WLT-DUP-DB-CHECK',
      user: user._id,
      type: 'wallet_topup',
      amount: 100,
      provider: 'razorpay',
      providerOrderId: 'order_dup_db',
      providerPaymentId: rzpPaymentId,
      status: 'verified',
    }),
    (err) => err.code === 11000
  );
  await assert.rejects(
    WalletTransaction.create({
      user: user._id,
      payment: paymentId,
      type: 'credit',
      source: 'add_money',
      amount: 250,
      status: 'completed',
      balanceAfter: 500,
    }),
    (err) => err.code === 11000
  );

  // 5x concurrent withdrawals of 150 against 250 -> only 1 succeeds
  const withdrawRace = await Promise.all(
    Array.from({ length: 5 }, () =>
      invokeApp(mobileApp, {
        method: 'POST',
        url: '/users/wallet/withdraw',
        headers: { authorization: `Bearer ${userToken}` },
        body: { amount: 150 },
      })
    )
  );
  assert.equal(withdrawRace.filter((r) => r.status === 200).length, 1);
  assert.equal(withdrawRace.filter((r) => r.status === 422).length, 4);
  const winningWithdrawal = withdrawRace.find((r) => r.status === 200).json.transaction._id;
  assert.equal((await User.findById(user._id).lean()).wallet.balance, 100);

  // 3x concurrent admin rejectWithdrawal -> only 1 refunds 150 -> final balance === 250
  const rejectRace = await Promise.all(
    Array.from({ length: 3 }, () =>
      invokeApp(webApp, {
        method: 'PUT',
        url: `/wallet/withdrawals/${winningWithdrawal}/reject`,
        headers: { authorization: `Bearer ${adminToken}` },
        body: { reason: 'Concurrent reject verification' },
      })
    )
  );
  assert.equal(rejectRace.filter((r) => r.status === 200).length, 1);
  assert.equal(rejectRace.filter((r) => r.status === 404).length, 2);
  assert.equal((await User.findById(user._id).lean()).wallet.balance, 250);
});

test('Task 7 (MongoDB): Concurrent refresh rotation, token-reuse revocation & RBAC role isolation', async () => {
  const mobileApp = require('../../mobile/backend/src/app');
  const webApp = require('../../website/backend/src/app');
  const User = require('../../mobile/backend/src/models/User');
  const RefreshToken = require('../../mobile/backend/src/models/RefreshToken');
  const AdminUser = require('../../website/backend/src/models/AdminUser');
  const { issueTokenPair: issueMobileTokens } = require('../../mobile/backend/src/utils/tokens');
  const { issueTokenPair: issueAdminTokens } = require('../../website/backend/src/utils/tokens');

  const user = await User.create({ name: 'Refresh QA User', phone: '+919833334455', passwordHash: 'x', isActive: true });
  const pair1 = await issueMobileTokens(user);

  // 6x concurrent refresh with identical refresh token -> at most ONE succeeds!
  const refreshRace = await Promise.all(
    Array.from({ length: 6 }, () =>
      invokeApp(mobileApp, { method: 'POST', url: '/auth/refresh', body: { refreshToken: pair1.refreshToken } })
    )
  );
  const successes = refreshRace.filter((r) => r.status === 200);
  const failures = refreshRace.filter((r) => r.status === 401);
  assert.equal(
    successes.length,
    1,
    `Only one concurrent refresh call may succeed; got: ${JSON.stringify(refreshRace.map((r) => ({ status: r.status, err: r.json?.error })))}`
  );
  assert.equal(failures.length, 5);

  // Explicit replay of revoked pair1.refreshToken MUST revoke pair2's active session too
  const pair2 = successes[0].json;
  const replay = await invokeApp(mobileApp, { method: 'POST', url: '/auth/refresh', body: { refreshToken: pair1.refreshToken } });
  assert.equal(replay.status, 401);
  assert.equal(await RefreshToken.countDocuments({ user: user._id, revokedAt: null }), 0);

  const compromisedChild = await invokeApp(mobileApp, { method: 'POST', url: '/auth/refresh', body: { refreshToken: pair2.refreshToken } });
  assert.equal(compromisedChild.status, 401);

  // Admin RBAC live check: staff vs admin on sensitive route
  const staff = await AdminUser.create({ name: 'Staff QA', email: 'staff-rbac@inquiry.business', passwordHash: 'x', role: 'staff', isActive: true });
  const { accessToken: staffToken } = await issueAdminTokens(staff);
  const staffSettings = await invokeApp(webApp, {
    method: 'PUT',
    url: '/settings/commission_rate',
    headers: { authorization: `Bearer ${staffToken}` },
    body: { value: 0.1 },
  });
  assert.equal(staffSettings.status, 403);
  assert.equal(staffSettings.json?.error?.code, 'ADMIN_ROLE_FORBIDDEN');
});
