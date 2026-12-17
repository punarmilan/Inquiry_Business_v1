const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const jwt = require('jsonwebtoken');

const env = require('../src/config/env');
const AdminUser = require('../src/models/AdminUser');
const AdminRefreshToken = require('../src/models/AdminRefreshToken');
const User = require('../src/models/User');
const WalletTransaction = require('../src/models/WalletTransaction');
const Payment = require('../src/models/Payment');
const authController = require('../src/controllers/authController');
const walletTransactionController = require('../src/controllers/walletTransactionController');
const hyperlocalController = require('../src/controllers/hyperlocalController');
const monitoringService = require('../src/services/monitoringService');
const { hashToken } = require('../src/utils/crypto');
const app = require('../src/app');

const root = path.resolve(__dirname, '../../..');

const invokeController = (fn, { body = {}, query = {}, params = {}, headers = {}, admin = null } = {}) =>
  new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      payload: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(data) {
        this.payload = data;
        resolve(this);
        return this;
      },
    };
    fn({ body, query, params, headers, admin }, res, (err) => {
      if (err) reject(err);
      else resolve(res);
    });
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
      setHeader(name, value) {
        outHeaders[String(name).toLowerCase()] = value;
      },
      getHeader(name) {
        return outHeaders[String(name).toLowerCase()];
      },
      getHeaders() {
        return outHeaders;
      },
      removeHeader(name) {
        delete outHeaders[String(name).toLowerCase()];
      },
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
        try {
          json = JSON.parse(text);
        } catch {}
        resolve({ status: this.statusCode, headers: outHeaders, text, json });
      },
    };
    expressApp(req, res, reject);
  });

test('Tracked configuration and monitoring docs contain zero exposed credentials or legacy personal usernames', () => {
  const files = [
    'monitoring/prometheus.yml',
    'monitoring/generate.cjs',
    'monitoring/setup.cjs',
    'docker-compose.yml',
    'docker-compose.monitoring.yml',
    '.github/workflows/deploy.yml',
    'docs/PHASE12A_STEP10C_LIVE_MONITORING_REPORT.md',
    'docs/PHASE12A_STEP10_MONITORING_OPERATIONS.md',
    'website/backend/src/services/monitoringService.js',
  ];
  for (const rel of files) {
    const content = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.doesNotMatch(content, /surajkurrey08|Suraj@2001|hospital123|-prod-2026/, `${rel} leaked sensitive or hardcoded defaults`);
  }
});

test('monitoringService sends separate Alertmanager credentials when configured', async () => {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({ url: String(url), auth: init?.headers?.authorization || '' });
    if (String(url).includes('/api/v2/alerts')) {
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (String(url).includes('/api/v1/rules')) {
      return new Response(JSON.stringify({ status: 'success', data: { groups: [] } }), { status: 200 });
    }
    return new Response(JSON.stringify({ status: 'success', data: { resultType: 'vector', result: [] } }), { status: 200 });
  };

  await monitoringService.readOverview({
    config: () => ({
      url: 'http://127.0.0.1:9095',
      alertmanagerUrl: 'http://127.0.0.1:9096',
      user: 'monitoring-prom',
      password: 'prom-secret-value',
      alertUser: 'monitoring-alert',
      alertPassword: 'alert-secret-value',
    }),
    fetcher,
  });

  const amCall = calls.find((c) => c.url.includes('9096/api/v2/alerts'));
  assert.ok(amCall);
  assert.equal(amCall.auth, 'Basic ' + Buffer.from('monitoring-alert:alert-secret-value').toString('base64'));
  const promCall = calls.find((c) => c.url.includes('9095/api/v1/query'));
  assert.ok(promCall);
  assert.equal(promCall.auth, 'Basic ' + Buffer.from('monitoring-prom:prom-secret-value').toString('base64'));
});

test('Admin RBAC rejects staff role from financial, monitoring, settings, and hard-delete routes', async (t) => {
  const origAdminFindById = AdminUser.findById;
  t.after(() => {
    AdminUser.findById = origAdminFindById;
  });

  const staffId = '507f1f77bcf86cd799439021';
  AdminUser.findById = async (id) =>
    String(id) === staffId ? { _id: staffId, role: 'staff', isActive: true, email: 'staff@inquiry.business' } : null;

  const staffToken = jwt.sign({ sub: staffId, role: 'staff', type: 'access' }, env.jwtAccessSecret, { expiresIn: '15m' });

  const unauthMonitoring = await invokeApp(app, { method: 'GET', url: '/monitoring/overview' });
  assert.equal(unauthMonitoring.status, 401);

  const corsRejected = await invokeApp(app, {
    method: 'GET',
    url: '/health',
    headers: { origin: 'https://evil-attacker.example' },
  });
  assert.equal(corsRejected.status, 403);
  assert.equal(corsRejected.headers['access-control-allow-origin'], undefined);

  const sensitiveRoutes = [
    ['GET', '/monitoring/overview'],
    ['PUT', '/payouts/507f1f77bcf86cd799439011/pay'],
    ['PUT', '/wallet/withdrawals/507f1f77bcf86cd799439011/approve'],
    ['PUT', '/wallet/withdrawals/507f1f77bcf86cd799439011/reject'],
    ['PUT', '/settings/commission_rate'],
    ['DELETE', '/users/507f1f77bcf86cd799439011'],
    ['POST', '/hyperlocal/commerce-payments/507f1f77bcf86cd799439011/verify'],
    ['POST', '/hyperlocal/commerce-payments/507f1f77bcf86cd799439011/refund'],
  ];

  for (const [method, urlPath] of sensitiveRoutes) {
    const res = await invokeApp(app, {
      method,
      url: urlPath,
      headers: {
        authorization: `Bearer ${staffToken}`,
      },
      body: method === 'GET' || method === 'DELETE' ? undefined : {},
    });
    assert.equal(res.status, 403, `${method} ${urlPath} should return 403 for staff role, got ${res.status}`);
  }

  const nosqliRes = await invokeApp(app, {
    method: 'POST',
    url: '/auth/login',
    body: { email: { $ne: '' }, password: 'x' },
  });
  assert.equal(nosqliRes.status, 400);
});

test('Atomic rejectWithdrawal and atomic payment verify/refund prevent double refunds and duplicate activations', async (t) => {
  const origTxUpdate = WalletTransaction.findOneAndUpdate;
  const origUserUpdate = User.findByIdAndUpdate;
  const origPaymentFindOne = Payment.findOne;
  const origPaymentExists = Payment.exists;
  const origPaymentUpdate = Payment.findOneAndUpdate;

  t.after(() => {
    WalletTransaction.findOneAndUpdate = origTxUpdate;
    User.findByIdAndUpdate = origUserUpdate;
    Payment.findOne = origPaymentFindOne;
    Payment.exists = origPaymentExists;
    Payment.findOneAndUpdate = origPaymentUpdate;
  });

  // Withdrawal already rejected -> atomic update returns null -> zero balance refund
  let refunded = 0;
  let pending = true;
  WalletTransaction.findOneAndUpdate = async () => {
    if (!pending) return null;
    pending = false;
    return { _id: 'w-1', user: 'u-1', amount: 250, status: 'rejected' };
  };
  User.findByIdAndUpdate = async (_id, update) => {
    refunded += update.$inc['wallet.balance'];
    return { _id: 'u-1', wallet: { balance: refunded } };
  };

  await invokeController(walletTransactionController.rejectWithdrawal, {
    params: { id: 'w-1' },
    body: { reason: 'Invalid bank' },
  });
  await assert.rejects(
    invokeController(walletTransactionController.rejectWithdrawal, {
      params: { id: 'w-1' },
      body: { reason: 'Retry' },
    }),
    (err) => err.statusCode === 404 && err.code === 'WITHDRAWAL_NOT_FOUND'
  );
  assert.equal(refunded, 250);

  // Payment verify fails cleanly if atomic status claim loses race
  Payment.findOne = async () => ({
    _id: 'p-1',
    type: 'subscription',
    business: 'b-1',
    user: 'u-1',
    planSnapshot: { durationDays: 30, offerPostingLimit: 5, maximumActiveOffers: 2, featuredOfferAllowance: 0, imagesPerOffer: 3 },
  });
  Payment.exists = async () => false;
  Payment.findOneAndUpdate = async () => null;
  await assert.rejects(
    invokeController(hyperlocalController.verifyPayment, {
      params: { id: 'p-1' },
      body: { providerPaymentId: 'pay_123' },
      admin: { _id: 'a-1' },
    }),
    (err) => err.statusCode === 404 && err.code === 'PAYMENT_NOT_PENDING'
  );

  // Payment refund fails cleanly if atomic status claim returns null
  await assert.rejects(
    invokeController(hyperlocalController.refundPayment, {
      params: { id: 'p-1' },
      body: { reason: 'Chargeback' },
    }),
    (err) => err.statusCode === 404 && err.code === 'PAYMENT_NOT_VERIFIED'
  );
});

test('Admin refresh token reuse revokes all active admin sessions', async (t) => {
  const orig = {
    findOneAndUpdate: AdminRefreshToken.findOneAndUpdate,
    findOne: AdminRefreshToken.findOne,
    updateMany: AdminRefreshToken.updateMany,
  };
  t.after(() => {
    AdminRefreshToken.findOneAndUpdate = orig.findOneAndUpdate;
    AdminRefreshToken.findOne = orig.findOne;
    AdminRefreshToken.updateMany = orig.updateMany;
  });

  const adminId = '507f1f77bcf86cd799439022';
  const refreshToken = jwt.sign({ sub: adminId, type: 'refresh' }, env.jwtRefreshSecret, { expiresIn: '1h' });
  let revokedFilter = null;

  AdminRefreshToken.findOneAndUpdate = async () => null;
  AdminRefreshToken.findOne = () => ({
    lean: async () => ({ admin: adminId, tokenHash: hashToken(refreshToken), revokedAt: new Date() }),
  });
  AdminRefreshToken.updateMany = async (filter) => {
    revokedFilter = filter;
    return { modifiedCount: 1 };
  };

  await assert.rejects(
    invokeController(authController.refresh, { body: { refreshToken } }),
    (err) => err.statusCode === 401 && err.code === 'REFRESH_TOKEN_REVOKED'
  );
  assert.equal(String(revokedFilter?.admin), adminId);
  assert.equal(revokedFilter?.revokedAt, null);
});

test('Website assertProductionReadiness rejects unsafe defaults and accepts hardened env', () => {
  const validProd = {
    NODE_ENV: 'production',
    JWT_ACCESS_SECRET: 'w'.repeat(40),
    JWT_REFRESH_SECRET: 'x'.repeat(40),
    MONGO_URI: 'mongodb+srv://user:strongSecret@cluster.mongodb.net/inquiryexperts',
    CORS_ORIGIN: 'https://admin.inquiry.business',
    REDIS_ENABLED: 'true',
    RATE_LIMIT_REDIS_ENABLED: 'true',
    REDIS_PASSWORD: 'redis-strong-password',
    MONITORING_METRICS_TOKEN: 'metrics-token-1234567890',
    TRUST_PROXY: '1',
  };

  assert.doesNotThrow(() => env.assertProductionReadiness(validProd));
  assert.throws(() => env.assertProductionReadiness({ ...validProd, CORS_ORIGIN: '*' }), /CORS_ORIGIN/i);
  assert.throws(() => env.assertProductionReadiness({ ...validProd, REDIS_ENABLED: 'false' }), /REDIS_ENABLED/i);
  assert.throws(() => env.assertProductionReadiness({ ...validProd, MONGO_URI: '' }), /MONGO_URI/i);
  assert.throws(() => env.assertProductionReadiness({ ...validProd, MONITORING_METRICS_TOKEN: 'short' }), /MONITORING_METRICS_TOKEN/i);
});
