const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');
const jwt = require('jsonwebtoken');

const env = require('../src/config/env');
const User = require('../src/models/User');
const OtpVerification = require('../src/models/OtpVerification');
const RefreshToken = require('../src/models/RefreshToken');
const Payment = require('../src/models/Payment');
const Job = require('../src/models/Job');
const WalletTransaction = require('../src/models/WalletTransaction');
const authController = require('../src/controllers/authController');
const commerceController = require('../src/controllers/commerceController');
const jobController = require('../src/controllers/jobController');
const userController = require('../src/controllers/userController');
const webhookController = require('../src/controllers/webhookController');
const otpDeliveryService = require('../src/services/otpDeliveryService');
const { verifyPaymentSignature } = require('../src/services/razorpayService');
const { settleRazorpayPayment } = require('../src/services/paymentSettlementService');
const { hashOtp, hashToken } = require('../src/utils/crypto');
const app = require('../src/app');

const invokeController = (fn, { body = {}, query = {}, params = {}, headers = {}, user = null } = {}) =>
  new Promise((resolve, reject) => {
    const responseHeaders = {};
    const res = {
      statusCode: 200,
      payload: null,
      set(name, value) {
        responseHeaders[String(name).toLowerCase()] = value;
        return this;
      },
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(data) {
        this.payload = data;
        resolve({ statusCode: this.statusCode, payload: data, headers: responseHeaders });
        return this;
      },
    };
    fn({ body, query, params, headers, user }, res, (err) => {
      if (err) reject(err);
      else resolve({ statusCode: res.statusCode, payload: res.payload, headers: responseHeaders });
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

test('CSPRNG audit: auth and job OTP generators do not use Math.random', () => {
  const authSrc = fs.readFileSync(path.resolve(__dirname, '../src/controllers/authController.js'), 'utf8');
  const jobSrc = fs.readFileSync(path.resolve(__dirname, '../src/controllers/jobController.js'), 'utf8');
  assert.doesNotMatch(authSrc, /Math\.random/);
  assert.doesNotMatch(jobSrc, /Math\.random/);
  assert.match(authSrc, /crypto\.randomInt/);
  assert.match(jobSrc, /crypto\.randomInt/);
});

test('OTP delivery fails closed in production when provider is missing and never exposes OTP in response', async (t) => {
  const origEnv = {
    nodeEnv: env.nodeEnv,
    provider: env.otpDeliveryProvider,
    webhookUrl: env.otpWebhookUrl,
    cooldown: env.otpResendCooldownSeconds,
  };
  const orig = {
    findOne: OtpVerification.findOne,
    deleteMany: OtpVerification.deleteMany,
    create: OtpVerification.create,
    deleteOne: OtpVerification.deleteOne,
  };
  const origFetch = global.fetch;

  t.after(() => {
    env.nodeEnv = origEnv.nodeEnv;
    env.otpDeliveryProvider = origEnv.provider;
    env.otpWebhookUrl = origEnv.webhookUrl;
    env.otpResendCooldownSeconds = origEnv.cooldown;
    OtpVerification.findOne = orig.findOne;
    OtpVerification.deleteMany = orig.deleteMany;
    OtpVerification.create = orig.create;
    OtpVerification.deleteOne = orig.deleteOne;
    global.fetch = origFetch;
  });

  env.nodeEnv = 'production';
  env.otpDeliveryProvider = '';
  let createdCount = 0;
  OtpVerification.create = async (doc) => {
    createdCount += 1;
    return { _id: 'otp-1', ...doc };
  };

  await assert.rejects(
    invokeController(authController.sendOtp, { body: { phone: '9876543210', intent: 'register' } }),
    (err) => err.statusCode === 503 && err.code === 'OTP_DELIVERY_NOT_CONFIGURED'
  );
  assert.equal(createdCount, 0);

  // When properly configured with webhook, delivery succeeds and API payload omits `otp`
  env.otpDeliveryProvider = 'webhook';
  env.otpWebhookUrl = 'https://otp.example.test/deliver';
  env.otpResendCooldownSeconds = 30;
  let capturedOtp = null;
  global.fetch = async (_url, opts) => {
    const parsed = JSON.parse(opts.body);
    capturedOtp = parsed.otp;
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  OtpVerification.findOne = () => ({ sort: () => ({ lean: async () => null }) });
  OtpVerification.deleteMany = async () => ({ deletedCount: 0 });
  OtpVerification.create = async (doc) => ({ _id: 'otp-2', ...doc });

  const out = await invokeController(authController.sendOtp, {
    body: { phone: '9876543210', intent: 'register' },
  });
  assert.equal(out.payload.success, true);
  assert.equal(out.payload.otp, undefined);
  assert.match(String(capturedOtp), /^\d{4}$/);

  // Cooldown active blocks immediate resend with 429 + Retry-After
  OtpVerification.findOne = () => ({
    sort: () => ({ lean: async () => ({ createdAt: new Date(Date.now() - 2000) }) }),
  });
  await assert.rejects(
    invokeController(authController.sendOtp, { body: { phone: '9876543210', intent: 'register' } }),
    (err) => err.statusCode === 429 && err.code === 'OTP_COOLDOWN_ACTIVE'
  );
});

test('development demo OTP is generated by the backend and matches the stored verification hash', async (t) => {
  const original = {
    nodeEnv: env.nodeEnv,
    provider: env.otpDeliveryProvider,
    cooldown: env.otpResendCooldownSeconds,
    deleteMany: OtpVerification.deleteMany,
    create: OtpVerification.create,
    fetch: global.fetch,
  };
  t.after(() => {
    env.nodeEnv = original.nodeEnv;
    env.otpDeliveryProvider = original.provider;
    env.otpResendCooldownSeconds = original.cooldown;
    OtpVerification.deleteMany = original.deleteMany;
    OtpVerification.create = original.create;
    global.fetch = original.fetch;
  });
  env.nodeEnv = 'development';
  env.otpDeliveryProvider = 'demo';
  env.otpResendCooldownSeconds = 0;
  global.fetch = async () => { throw new Error('Demo OTP must not send SMS'); };
  OtpVerification.deleteMany = async () => ({ deletedCount: 0 });
  let stored;
  OtpVerification.create = async (doc) => { stored = doc; return { _id: 'demo-otp', ...doc }; };
  const { payload } = await invokeController(authController.sendOtp, {
    body: { phone: '9876543210', intent: 'register' },
  });
  assert.match(payload.otp, /^\d{4}$/);
  assert.equal(stored.otpHash, hashOtp(stored.identifier, payload.otp));
  assert.equal(stored.otp, undefined);
});

test('OTP verification enforces expiry, max attempts, and atomic single-use rejection', async (t) => {
  const orig = {
    findOne: OtpVerification.findOne,
    findOneAndUpdate: OtpVerification.findOneAndUpdate,
    findById: OtpVerification.findById,
    userFindOne: User.findOne,
    tokenCreate: RefreshToken.create,
  };
  t.after(() => {
    OtpVerification.findOne = orig.findOne;
    OtpVerification.findOneAndUpdate = orig.findOneAndUpdate;
    OtpVerification.findById = orig.findById;
    User.findOne = orig.userFindOne;
    RefreshToken.create = orig.tokenCreate;
  });

  // 1. Expired OTP rejected
  OtpVerification.findOne = () => ({
    sort: async () => ({
      _id: 'otp-exp',
      identifier: '+919876543210',
      expiresAt: new Date(Date.now() - 5000),
      attempts: 0,
    }),
  });
  await assert.rejects(
    invokeController(authController.verifyOtp, { body: { phone: '9876543210', otp: '1234', intent: 'login' } }),
    (err) => err.statusCode === 400 && err.code === 'OTP_EXPIRED'
  );

  // 2. Wrong OTP atomically increments attempts and triggers 429 at limit
  let attempts = 0;
  OtpVerification.findOne = () => ({
    sort: async () => ({
      _id: 'otp-valid',
      identifier: '+919876543210',
      otpHash: hashOtp('+919876543210', '9999'),
      expiresAt: new Date(Date.now() + 60000),
      attempts,
    }),
  });
  OtpVerification.findOneAndUpdate = async (filter, update) => {
    if (filter.otpHash) return null; // simulate mismatch or concurrent consumption
    if (update.$inc) {
      attempts += update.$inc.attempts;
      return { _id: 'otp-valid', attempts };
    }
    return null;
  };

  await assert.rejects(
    invokeController(authController.verifyOtp, { body: { phone: '9876543210', otp: '0000', intent: 'login' } }),
    (err) => err.statusCode === 400 && err.code === 'OTP_INVALID'
  );
  attempts = env.otpMaxAttempts - 1;
  await assert.rejects(
    invokeController(authController.verifyOtp, { body: { phone: '9876543210', otp: '0000', intent: 'login' } }),
    (err) => err.statusCode === 429 && err.code === 'OTP_ATTEMPTS_EXCEEDED'
  );

  // 3. Single-use atomic claim prevents reuse on concurrent replay
  let consumed = false;
  const activeOtp = {
    _id: 'otp-once',
    identifier: '+919876543210',
    otpHash: hashOtp('+919876543210', '4321'),
    expiresAt: new Date(Date.now() + 60000),
    attempts: 0,
    consumedAt: null,
  };
  OtpVerification.findOne = () => ({
    sort: async () => (consumed ? null : activeOtp),
  });
  OtpVerification.findOneAndUpdate = async (filter) => {
    if (filter.otpHash && !consumed) {
      consumed = true;
      return { ...activeOtp, consumedAt: new Date() };
    }
    return null;
  };
  OtpVerification.findById = () => ({
    lean: async () => ({ ...activeOtp, consumedAt: new Date() }),
  });
  User.findOne = async () => ({ _id: '507f1f77bcf86cd799439011', name: 'Test User', isActive: true, isBlocked: false });
  RefreshToken.create = async (doc) => doc;

  const first = await invokeController(authController.verifyOtp, {
    body: { phone: '9876543210', otp: '4321', intent: 'login' },
  });
  assert.equal(first.payload.success, true);

  await assert.rejects(
    invokeController(authController.verifyOtp, { body: { phone: '9876543210', otp: '4321', intent: 'login' } }),
    (err) => err.statusCode === 400 && err.code === 'OTP_INVALID'
  );
});

test('Wallet add-money fails closed and withdrawal uses atomic balance guard', async (t) => {
  await assert.rejects(
    invokeController(userController.addMoney, {
      user: { _id: '507f1f77bcf86cd799439011', wallet: { status: 'verified', balance: 100 } },
      body: { amount: 50000 },
    }),
    (err) => err.statusCode === 403 && err.code === 'WALLET_CREDIT_VERIFICATION_REQUIRED'
  );

  const origFindOneAndUpdate = User.findOneAndUpdate;
  const origTxCreate = WalletTransaction.create;
  t.after(() => {
    User.findOneAndUpdate = origFindOneAndUpdate;
    WalletTransaction.create = origTxCreate;
  });

  let balance = 500;
  User.findOneAndUpdate = async (filter, update) => {
    const required = filter['wallet.balance']?.$gte || 0;
    if (balance < required) return null;
    balance += update.$inc['wallet.balance'];
    return { _id: filter._id, wallet: { status: 'verified', balance } };
  };
  WalletTransaction.create = async (doc) => doc;

  const ok = await invokeController(userController.requestWithdrawal, {
    user: { _id: '507f1f77bcf86cd799439011', wallet: { status: 'verified', balance } },
    body: { amount: 300 },
  });
  assert.equal(ok.payload.user.wallet.balance, 200);

  await assert.rejects(
    invokeController(userController.requestWithdrawal, {
      user: { _id: '507f1f77bcf86cd799439011', wallet: { status: 'verified', balance: 500 } }, // stale user snapshot
      body: { amount: 300 },
    }),
    (err) => err.statusCode === 422 && err.code === 'INSUFFICIENT_BALANCE'
  );
  assert.equal(balance, 200);
});

test('Invalid Razorpay webhook signature is rejected and duplicate providerPaymentId settlement fails', async (t) => {
  const origWebhookSecret = env.razorpayWebhookSecret;
  const origExists = Payment.exists;
  t.after(() => {
    env.razorpayWebhookSecret = origWebhookSecret;
    Payment.exists = origExists;
  });

  env.razorpayWebhookSecret = 'whsec_test_secret_123456';
  const badWebhook = await invokeController(webhookController.razorpayWebhook, {
    headers: { 'x-razorpay-signature': 'deadbeef' },
    body: Buffer.from(JSON.stringify({ event: 'payment.captured' })),
  });
  assert.equal(badWebhook.statusCode, 400);

  env.razorpayKeySecret = 'rzp_test_secret_123456';
  assert.equal(
    verifyPaymentSignature({ orderId: 'order_1', paymentId: 'pay_1', signature: 'tampered_sig' }, { keySecret: 'rzp_test_secret_123456' }),
    false
  );

  Payment.exists = async () => true;
  await assert.rejects(
    settleRazorpayPayment(
      {
        _id: 'pay-1',
        provider: 'razorpay',
        status: 'pending_verification',
        providerOrderId: 'order_1',
        amount: 499,
        type: 'subscription',
      },
      {
        razorpayPaymentId: 'pay_dup',
        razorpay: {
          toPaise: (v) => Math.round(v * 100),
          fetchPayment: async () => ({
            id: 'pay_dup',
            order_id: 'order_1',
            currency: 'INR',
            amount: 49900,
            status: 'captured',
          }),
        },
      }
    ),
    (err) => err.statusCode === 409 && err.code === 'PAYMENT_REFERENCE_DUPLICATE'
  );
});

test('Refresh token reuse triggers session-family revocation', async (t) => {
  const orig = {
    findOneAndUpdate: RefreshToken.findOneAndUpdate,
    findOne: RefreshToken.findOne,
    updateMany: RefreshToken.updateMany,
  };
  t.after(() => {
    RefreshToken.findOneAndUpdate = orig.findOneAndUpdate;
    RefreshToken.findOne = orig.findOne;
    RefreshToken.updateMany = orig.updateMany;
  });

  const userId = '507f1f77bcf86cd799439011';
  const refreshToken = jwt.sign({ sub: userId, type: 'refresh' }, env.jwtRefreshSecret, { expiresIn: '1h' });
  let revokedAllArgs = null;

  RefreshToken.findOneAndUpdate = async () => null;
  RefreshToken.findOne = () => ({
    lean: async () => ({ user: userId, tokenHash: hashToken(refreshToken), revokedAt: new Date(Date.now() - 1000) }),
  });
  RefreshToken.updateMany = async (filter, update) => {
    revokedAllArgs = { filter, update };
    return { modifiedCount: 2 };
  };

  await assert.rejects(
    invokeController(authController.refresh, { body: { refreshToken } }),
    (err) => err.statusCode === 401 && err.code === 'REFRESH_TOKEN_REVOKED'
  );
  assert.equal(String(revokedAllArgs?.filter?.user), userId);
  assert.equal(revokedAllArgs?.filter?.revokedAt, null);
});

test('Mass assignment defense strips protected attributes in upsertProfile', async (t) => {
  const origExists = User.exists;
  const origUpdate = User.findByIdAndUpdate;
  let capturedSet = null;
  t.after(() => {
    User.exists = origExists;
    User.findByIdAndUpdate = origUpdate;
  });

  User.exists = async () => false;
  User.findByIdAndUpdate = async (_id, update) => {
    capturedSet = update.$set;
    return { _id: '507f1f77bcf86cd799439011', ...update.$set };
  };

  await invokeController(userController.upsertProfile, {
    user: { _id: '507f1f77bcf86cd799439011', email: '', name: 'Existing User' },
    body: {
      name: 'Updated Name',
      phone: '9876543210',
      role: 'admin',
      isBlocked: false,
      isActive: true,
      accountType: 'both',
      ratingAverage: 5,
    },
  });

  assert.equal(capturedSet.name, 'Updated Name');
  assert.equal(capturedSet.role, undefined);
  assert.equal(capturedSet.isBlocked, undefined);
  assert.equal(capturedSet.isActive, undefined);
  assert.equal(capturedSet.accountType, undefined);
  assert.equal(capturedSet.ratingAverage, undefined);
});

test('HTTP pipeline blocks NoSQL operator injection, prototype keys, and disallowed CORS origins', async () => {
  const nosqliRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/login',
    body: { phone: { $ne: '' }, password: 'secret' },
  });
  assert.equal(nosqliRes.status, 400);
  assert.equal(nosqliRes.json?.error?.code, 'UNSAFE_REQUEST_KEY');

  const protoRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/login',
    body: '{"constructor":{"prototype":{"admin":true}}}',
  });
  assert.equal(protoRes.status, 400);

  // Explicit allowlist CORS check using isolated env module load
  const savedOrigin = process.env.CORS_ORIGIN;
  const appPath = require.resolve('../src/app');
  const envPath = require.resolve('../src/config/env');
  const cachedApp = require.cache[appPath];
  const cachedEnv = require.cache[envPath];
  try {
    process.env.CORS_ORIGIN = 'https://app.inquiry.business';
    delete require.cache[envPath];
    delete require.cache[appPath];
    const allowlistedApp = require('../src/app');
    const badOrigin = await invokeApp(allowlistedApp, {
      method: 'GET',
      url: '/health',
      headers: { origin: 'https://evil-attacker.example' },
    });
    assert.equal(badOrigin.status, 403);
    assert.equal(badOrigin.headers['access-control-allow-origin'], undefined);
  } finally {
    if (savedOrigin === undefined) delete process.env.CORS_ORIGIN;
    else process.env.CORS_ORIGIN = savedOrigin;
    if (cachedEnv) require.cache[envPath] = cachedEnv;
    else delete require.cache[envPath];
    if (cachedApp) require.cache[appPath] = cachedApp;
    else delete require.cache[appPath];
  }
});

test('Cross-account access checks block reading another user payment or job call info', async (t) => {
  const origPaymentFindOne = Payment.findOne;
  const origJobFindById = Job.findById;
  t.after(() => {
    Payment.findOne = origPaymentFindOne;
    Job.findById = origJobFindById;
  });

  Payment.findOne = (filter) => ({
    select: async () => (String(filter.user) === 'user-owner' ? { _id: filter._id } : null),
  });
  await assert.rejects(
    invokeController(commerceController.getPaymentStatus, {
      params: { id: '507f1f77bcf86cd799439099' },
      user: { _id: 'user-other' },
    }),
    (err) => err.statusCode === 404 && err.code === 'PAYMENT_NOT_FOUND'
  );

  Job.findById = () => ({
    populate: () => ({
      populate: async () => ({
        _id: 'job-1',
        postedBy: { _id: 'user-owner', phone: '+919999999999' },
        acceptedApplicant: { _id: 'worker-accepted', phone: '+918888888888' },
      }),
    }),
  });
  await assert.rejects(
    invokeController(jobController.getCallInfo, {
      params: { id: '507f1f77bcf86cd799439088' },
      user: { _id: 'user-outsider' },
    }),
    (err) => err.statusCode === 403 && err.code === 'CALL_NOT_AVAILABLE'
  );
});

test('assertProductionReadiness rejects unsafe production env configs and accepts hardened config', () => {
  const validProd = {
    NODE_ENV: 'production',
    JWT_ACCESS_SECRET: 'a'.repeat(40),
    JWT_REFRESH_SECRET: 'b'.repeat(40),
    OTP_PEPPER: 'c'.repeat(40),
    MONGO_URI: 'mongodb+srv://user:strongSecret@cluster.mongodb.net/inquiryexperts',
    CORS_ORIGIN: 'https://app.inquiry.business',
    REDIS_ENABLED: 'true',
    RATE_LIMIT_REDIS_ENABLED: 'true',
    REDIS_PASSWORD: 'redis-strong-password',
    RAZORPAY_KEY_ID: 'rzp_live_key',
    RAZORPAY_KEY_SECRET: 'rzp_live_secret',
    RAZORPAY_WEBHOOK_SECRET: 'whsec_live_secret',
    OTP_DELIVERY_PROVIDER: 'msg91',
    MSG91_AUTH_KEY: 'msg91-auth-key',
    MSG91_TEMPLATE_ID: 'template-id',
    MONITORING_METRICS_TOKEN: 'metrics-token-1234567890',
    TRUST_PROXY: '1',
  };

  // Offline inquiry mode (default): Razorpay credentials are NOT required.
  assert.doesNotThrow(() => env.assertProductionReadiness({
    ...validProd,
    ONLINE_PAYMENTS_ENABLED: 'false',
    RAZORPAY_KEY_ID: '',
    RAZORPAY_KEY_SECRET: '',
    RAZORPAY_WEBHOOK_SECRET: '',
  }));
  // Online payment mode explicitly enabled: all three Razorpay credentials ARE required.
  const onlineProd = { ...validProd, ONLINE_PAYMENTS_ENABLED: 'true' };
  assert.doesNotThrow(() => env.assertProductionReadiness(onlineProd));
  assert.throws(() => env.assertProductionReadiness({ ...onlineProd, CORS_ORIGIN: '*' }), /CORS_ORIGIN/i);
  assert.throws(() => env.assertProductionReadiness({ ...onlineProd, REDIS_ENABLED: 'false' }), /REDIS_ENABLED/i);
  assert.throws(() => env.assertProductionReadiness({ ...onlineProd, REDIS_PASSWORD: '' }), /Redis authentication/i);
  assert.throws(() => env.assertProductionReadiness({ ...onlineProd, RAZORPAY_WEBHOOK_SECRET: '' }), /RAZORPAY_WEBHOOK_SECRET/i);
  assert.throws(() => env.assertProductionReadiness({ ...onlineProd, OTP_DELIVERY_PROVIDER: '' }), /OTP_DELIVERY_PROVIDER/i);
  assert.throws(() => env.assertProductionReadiness({ ...onlineProd, MONITORING_METRICS_TOKEN: '' }), /MONITORING_METRICS_TOKEN/i);
  assert.throws(
    () => env.assertProductionReadiness({ ...onlineProd, MONGO_URI: 'mongodb+srv://x:hospital123@c/db' }),
    /MONGO_URI/i
  );
  assert.equal(otpDeliveryService.isDeliveryConfigured({ ...env, nodeEnv: 'production', otpDeliveryProvider: '' }), false);
});
