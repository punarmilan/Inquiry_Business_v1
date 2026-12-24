'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const mongoose = require('mongoose');

const env = require('../src/config/env');
const authController = require('../src/controllers/authController');
const authRoutes = require('../src/routes/authRoutes');
const otpDeliveryService = require('../src/services/otpDeliveryService');
const stagingOtpAuthService = require('../src/services/stagingOtpAuthService');
const OtpVerification = require('../src/models/OtpVerification');
const User = require('../src/models/User');
const RefreshToken = require('../src/models/RefreshToken');
const { hashOtp } = require('../src/utils/crypto');

const DISPLAY_KEY = 'stg_display_key_0123456789abcdef_XYZ_987654321';
const JWT_ACCESS = 'jwt_access_secret_abcdefghijklmnopqrstuvwxyz_01';
const JWT_REFRESH = 'jwt_refresh_secret_ZYXWVUTSRQPONMLKJIHGFEDCBA_02';
const OTP_PEPPER = 'otp_pepper_secret_0123456789abcdefghijklmnop_03';
const WEBHOOK_SECRET = 'otp_webhook_secret_abcdefghijklmnopqrstuvwxyz_04';
const ALLOWED_PHONE = '+919000000001';
const ALLOWED_PHONE_2 = '+919000000002';
const BLOCKED_PHONE = '+919000009999';

function createFakeMongoDb(databaseName = 'inquiryexperts_staging') {
  const collections = new Map();
  const getRows = (name) => {
    if (!collections.has(name)) collections.set(name, []);
    return collections.get(name);
  };
  const matchesFilter = (doc, filter = {}) => {
    for (const [k, v] of Object.entries(filter)) {
      if (k === '$or') {
        if (!v.some((sub) => matchesFilter(doc, sub))) return false;
        continue;
      }
      const dv = doc[k];
      if (v && typeof v === 'object' && !(v instanceof Date) && !Array.isArray(v)) {
        if ('$gt' in v && !(new Date(dv).getTime() > new Date(v.$gt).getTime())) return false;
        if ('$lte' in v && !(new Date(dv).getTime() <= new Date(v.$lte).getTime())) return false;
      } else if (v === null) {
        if (dv !== null && dv !== undefined) return false;
      } else if (dv !== v) {
        return false;
      }
    }
    return true;
  };
  return {
    databaseName,
    collection(name) {
      return {
        async insertOne(doc) {
          const rows = getRows(name);
          if (doc._id !== undefined && rows.some((r) => r._id === doc._id)) {
            const err = new Error('Duplicate key');
            err.code = 11000;
            throw err;
          }
          const copy = { ...doc };
          if (copy._id === undefined) copy._id = crypto.randomBytes(12).toString('hex');
          rows.push(copy);
          return { insertedId: copy._id };
        },
        async findOne(filter) {
          const row = getRows(name).find((r) => matchesFilter(r, filter));
          return row ? { ...row } : null;
        },
        async findOneAndUpdate(filter, update) {
          const row = getRows(name).find((r) => matchesFilter(r, filter));
          if (!row) return null;
          if (update.$set) Object.assign(row, update.$set);
          return { ...row };
        },
        async updateOne(filter, update) {
          const row = getRows(name).find((r) => matchesFilter(r, filter));
          if (!row) return { modifiedCount: 0 };
          if (update.$set) Object.assign(row, update.$set);
          return { modifiedCount: 1 };
        },
        async updateMany(filter, update) {
          let modifiedCount = 0;
          for (const row of getRows(name)) {
            if (matchesFilter(row, filter)) {
              if (update.$set) Object.assign(row, update.$set);
              modifiedCount += 1;
            }
          }
          return { modifiedCount };
        },
        async deleteMany(filter) {
          const rows = getRows(name);
          const kept = rows.filter((r) => !matchesFilter(r, filter));
          collections.set(name, kept);
          return { deletedCount: rows.length - kept.length };
        },
        _rows: () => getRows(name),
      };
    },
  };
}

function baseStagingEnv(overrides = {}) {
  return {
    NODE_ENV: 'production',
    APP_ENV: 'staging',
    MONGO_URI: 'mongodb://staging-mongodb:27017/inquiryexperts_staging?authSource=admin',
    CORS_ORIGIN: 'https://staging.inquiry.business',
    REDIS_ENABLED: 'true',
    RATE_LIMIT_REDIS_ENABLED: 'true',
    REDIS_PASSWORD: 'redis_password_0123456789abcdef0123',
    CACHE_NAMESPACE: 'inquiryexperts-staging',
    JWT_ACCESS_SECRET: JWT_ACCESS,
    JWT_REFRESH_SECRET: JWT_REFRESH,
    OTP_PEPPER,
    OTP_WEBHOOK_SECRET: WEBHOOK_SECRET,
    OTP_DELIVERY_PROVIDER: 'webhook',
    OTP_WEBHOOK_URL: 'https://staging.inquiry.business/__staging_otp',
    OTP_DEV_RESPONSE_ENABLED: 'false',
    DREAMZ_SMS_ENABLED: 'false',
    ONLINE_PAYMENTS_ENABLED: 'false',
    METRICS_ENABLED: 'false',
    STAGING_OTP_DISPLAY_ENABLED: 'true',
    STAGING_OTP_DISPLAY_KEY: DISPLAY_KEY,
    STAGING_OTP_ALLOWED_IDENTIFIERS: `${ALLOWED_PHONE},${ALLOWED_PHONE_2}`,
    ...overrides,
  };
}

function buildSignedHeaders(session, { method = 'POST', routePath, timestamp, nonce, deviceId, intent = '', identifier = '' }) {
  const ts = String(timestamp ?? Math.floor(Date.now() / 1000));
  const n = nonce || crypto.randomBytes(16).toString('hex');
  const dev = deviceId || session.deviceId;
  const sig = stagingOtpAuthService.signProof(session.sessionSecret, {
    method,
    routePath,
    timestamp: ts,
    nonce: n,
    deviceId: dev,
    intent,
    identifier,
  });
  return {
    [stagingOtpAuthService.HEADER_SESSION]: session.sessionId,
    [stagingOtpAuthService.HEADER_DEVICE]: dev,
    [stagingOtpAuthService.HEADER_TIMESTAMP]: ts,
    [stagingOtpAuthService.HEADER_NONCE]: n,
    [stagingOtpAuthService.HEADER_SIGNATURE]: sig,
  };
}

function invokeController(fn, { body = {}, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const resHeaders = {};
    const res = {
      statusCode: 200,
      set(k, v) { resHeaders[String(k).toLowerCase()] = v; return this; },
      setHeader(k, v) { resHeaders[String(k).toLowerCase()] = v; return this; },
      status(c) { this.statusCode = c; return this; },
      json(data) { resolve({ statusCode: this.statusCode, payload: data, headers: resHeaders }); return this; },
    };
    fn({ body, headers, query: {}, params: {}, app: { get: () => undefined } }, res, reject);
  });
}

test('environment guards reject production, misconfigured markers, reused keys, wildcards, and non-staging DBs', () => {
  assert.doesNotThrow(() => env.assertProductionReadiness(baseStagingEnv()));

  const badCases = [
    { APP_ENV: 'production' },
    { APP_ENV: '' },
    { ENVIRONMENT: 'production' },
    { STAGE: 'production' },
    { OTP_DEV_RESPONSE_ENABLED: 'true' },
    { DREAMZ_SMS_ENABLED: 'true' },
    { RAZORPAY_KEY_ID: 'rzp_live_12345' },
    { OTP_DELIVERY_PROVIDER: 'msg91', MSG91_AUTH_KEY: 'abc', MSG91_TEMPLATE_ID: 'tpl' },
    { OTP_WEBHOOK_URL: 'https://evil.example.com/hook' },
    { CACHE_NAMESPACE: 'inquiryexperts-prod' },
    { MONGO_URI: 'mongodb+srv://u:p@cluster0.gvc7kqy.mongodb.net/kaamsaathi' },
    { MONGO_URI: 'mongodb://staging-mongodb:27017/inquiryexperts' },
    { STAGING_OTP_DISPLAY_KEY: 'short' },
    { STAGING_OTP_DISPLAY_KEY: 'dev-' + 'a'.repeat(40) },
    { STAGING_OTP_DISPLAY_KEY: JWT_ACCESS },
    { STAGING_OTP_DISPLAY_KEY: JWT_REFRESH },
    { STAGING_OTP_DISPLAY_KEY: OTP_PEPPER },
    { STAGING_OTP_DISPLAY_KEY: WEBHOOK_SECRET },
    { STAGING_OTP_ALLOWED_IDENTIFIERS: '' },
    { STAGING_OTP_ALLOWED_IDENTIFIERS: '+91*' },
  ];
  for (const override of badCases) {
    assert.throws(() => env.assertProductionReadiness(baseStagingEnv(override)), JSON.stringify(override));
  }

  // Production with STAGING_OTP_DISPLAY_KEY set (even when flag is false) must fail closed.
  assert.throws(() =>
    env.assertProductionReadiness(
      baseStagingEnv({
        APP_ENV: 'production',
        STAGING_OTP_DISPLAY_ENABLED: 'false',
        MONGO_URI: 'mongodb+srv://u:p@cluster0.gvc7kqy.mongodb.net/kaamsaathi',
        CACHE_NAMESPACE: 'inquiryexperts-prod',
      })
    )
  );

  // Connected DB name mismatch fails closed at runtime.
  const wrongDb = createFakeMongoDb('kaamsaathi');
  const elig = stagingOtpAuthService.checkRuntimeEligibility({
    envVars: baseStagingEnv(),
    db: wrongDb,
    dbName: 'kaamsaathi',
  });
  assert.equal(elig.ok, false);
  assert.equal(elig.reason, 'db_mismatch');
});

test('tester enrollment is single-use, session secret is encrypted at rest, replay/mismatch/revocation/expiry fail closed', async () => {
  const fakeDb = createFakeMongoDb('inquiryexperts_staging');
  let nowMs = Date.parse('2026-12-24T12:00:00Z');
  const options = { envVars: baseStagingEnv(), db: fakeDb, dbName: 'inquiryexperts_staging', nowFn: () => nowMs };

  // Unallowlisted enrollment refused.
  await assert.rejects(() =>
    stagingOtpAuthService.createEnrollmentRecord({
      label: 'qa-bad',
      identifiers: [BLOCKED_PHONE],
      options,
    })
  );

  // Valid enrollment creates hashed token (raw code never stored in DB).
  const enrolled = await stagingOtpAuthService.createEnrollmentRecord({
    label: 'qa-1',
    identifiers: [ALLOWED_PHONE],
    sessionHours: 1,
    enrollMinutes: 15,
    options,
  });
  const storedTester = fakeDb.collection(stagingOtpAuthService.TESTERS_COLLECTION)._rows()[0];
  assert.ok(!JSON.stringify(storedTester).includes(enrolled.enrollmentCode));

  // First redemption succeeds; second redemption fails (single-use atomic).
  const session = await stagingOtpAuthService.redeemEnrollmentCode({ enrollmentCode: enrolled.enrollmentCode, options });
  assert.equal(session.ok, true);
  assert.deepEqual(session.allowedIdentifiers, [ALLOWED_PHONE]);
  const storedSession = fakeDb.collection(stagingOtpAuthService.SESSIONS_COLLECTION)._rows()[0];
  assert.ok(!JSON.stringify(storedSession).includes(session.sessionSecret), 'sessionSecret must be encrypted at rest');

  const secondRedeem = await stagingOtpAuthService.redeemEnrollmentCode({ enrollmentCode: enrolled.enrollmentCode, options });
  assert.equal(secondRedeem.ok, false);
  assert.equal(secondRedeem.status, 401);

  // Expired enrollment code rejected.
  const expEnroll = await stagingOtpAuthService.createEnrollmentRecord({
    label: 'qa-exp',
    identifiers: [ALLOWED_PHONE],
    enrollMinutes: 1,
    options,
  });
  nowMs += 61_000;
  assert.equal((await stagingOtpAuthService.redeemEnrollmentCode({ enrollmentCode: expEnroll.enrollmentCode, options })).ok, false);

  // Valid signed send-otp request succeeds once, then replay is rejected.
  const ts = Math.floor(nowMs / 1000);
  const fixedNonce = 'fixed_replay_nonce_0123456789abcd';
  const hdrs = buildSignedHeaders(session, {
    routePath: '/auth/send-otp',
    timestamp: ts,
    nonce: fixedNonce,
    intent: 'register',
    identifier: ALLOWED_PHONE,
  });
  const auth1 = await stagingOtpAuthService.authorizeOtpDisplay({
    headers: hdrs,
    method: 'POST',
    routePath: '/auth/send-otp',
    identifier: ALLOWED_PHONE,
    intent: 'register',
    otp: '4821',
    options,
  });
  assert.equal(auth1.authorized, true);
  assert.equal(auth1.otp, '4821');

  const replay = await stagingOtpAuthService.authorizeOtpDisplay({
    headers: hdrs,
    method: 'POST',
    routePath: '/auth/send-otp',
    identifier: ALLOWED_PHONE,
    intent: 'register',
    otp: '4821',
    options,
  });
  assert.equal(replay.authorized, false);
  assert.equal(replay.otp, undefined);
  assert.equal(replay.reason, 'replayed');

  // Device mismatch rejected.
  const badDev = await stagingOtpAuthService.authorizeOtpDisplay({
    headers: buildSignedHeaders(session, {
      routePath: '/auth/send-otp',
      timestamp: ts,
      deviceId: 'f'.repeat(32),
      intent: 'register',
      identifier: ALLOWED_PHONE,
    }),
    method: 'POST',
    routePath: '/auth/send-otp',
    identifier: ALLOWED_PHONE,
    intent: 'register',
    otp: '4821',
    options,
  });
  assert.equal(badDev.authorized, false);
  assert.equal(badDev.otp, undefined);

  // Intent mismatch (signed for login, used for register) rejected.
  const badIntent = await stagingOtpAuthService.authorizeOtpDisplay({
    headers: buildSignedHeaders(session, {
      routePath: '/auth/send-otp',
      timestamp: ts,
      intent: 'login',
      identifier: ALLOWED_PHONE,
    }),
    method: 'POST',
    routePath: '/auth/send-otp',
    identifier: ALLOWED_PHONE,
    intent: 'register',
    otp: '4821',
    options,
  });
  assert.equal(badIntent.authorized, false);
  assert.equal(badIntent.otp, undefined);

  // Clock skew > 60s rejected.
  const staleTs = await stagingOtpAuthService.authorizeOtpDisplay({
    headers: buildSignedHeaders(session, {
      routePath: '/auth/send-otp',
      timestamp: ts - 120,
      intent: 'register',
      identifier: ALLOWED_PHONE,
    }),
    method: 'POST',
    routePath: '/auth/send-otp',
    identifier: ALLOWED_PHONE,
    intent: 'register',
    otp: '4821',
    options,
  });
  assert.equal(staleTs.authorized, false);
  assert.equal(staleTs.reason, 'timestamp_out_of_range');

  // Identifier outside session scope (even if in server allowlist) rejected.
  const outOfScope = await stagingOtpAuthService.authorizeOtpDisplay({
    headers: buildSignedHeaders(session, {
      routePath: '/auth/send-otp',
      timestamp: ts,
      intent: 'register',
      identifier: ALLOWED_PHONE_2,
    }),
    method: 'POST',
    routePath: '/auth/send-otp',
    identifier: ALLOWED_PHONE_2,
    intent: 'register',
    otp: '4821',
    options,
  });
  assert.equal(outOfScope.authorized, false);
  assert.equal(outOfScope.otp, undefined);
  assert.equal(outOfScope.reason, 'identifier_not_allowed');

  // Revocation / logout immediately blocks future requests.
  const statusOk = await stagingOtpAuthService.getSessionStatus({
    headers: buildSignedHeaders(session, { routePath: '/auth/staging-otp/status', timestamp: ts }),
    options,
  });
  assert.equal(statusOk.ok, true);
  assert.equal(statusOk.active, true);

  const logoutRes = await stagingOtpAuthService.revokeSessionByRequest({
    headers: buildSignedHeaders(session, { routePath: '/auth/staging-otp/logout', timestamp: ts }),
    options,
  });
  assert.equal(logoutRes.ok, true);
  const afterRevoke = await stagingOtpAuthService.authorizeOtpDisplay({
    headers: buildSignedHeaders(session, {
      routePath: '/auth/send-otp',
      timestamp: ts,
      intent: 'register',
      identifier: ALLOWED_PHONE,
    }),
    method: 'POST',
    routePath: '/auth/send-otp',
    identifier: ALLOWED_PHONE,
    intent: 'register',
    otp: '4821',
    options,
  });
  assert.equal(afterRevoke.authorized, false);
  assert.equal(afterRevoke.reason, 'revoked');

  // Session expiry also blocks requests.
  const e2 = await stagingOtpAuthService.createEnrollmentRecord({
    label: 'qa-2',
    identifiers: [ALLOWED_PHONE],
    sessionHours: 0.05, // 3 minutes
    enrollMinutes: 5,
    options,
  });
  const s2 = await stagingOtpAuthService.redeemEnrollmentCode({ enrollmentCode: e2.enrollmentCode, options });
  nowMs += 4 * 60_000;
  const expiredUse = await stagingOtpAuthService.authorizeOtpDisplay({
    headers: buildSignedHeaders(s2, {
      routePath: '/auth/send-otp',
      timestamp: Math.floor(nowMs / 1000),
      intent: 'login',
      identifier: ALLOWED_PHONE,
    }),
    method: 'POST',
    routePath: '/auth/send-otp',
    identifier: ALLOWED_PHONE,
    intent: 'login',
    otp: '1234',
    options,
  });
  assert.equal(expiredUse.authorized, false);
  assert.equal(expiredUse.reason, 'expired');

  // Disabled flag returns 404 on enroll/status/logout.
  const disabledOpts = { ...options, envVars: baseStagingEnv({ STAGING_OTP_DISPLAY_ENABLED: 'false' }) };
  const disEnroll = await stagingOtpAuthService.redeemEnrollmentCode({ enrollmentCode: e2.enrollmentCode, options: disabledOpts });
  assert.equal(disEnroll.status, 404);
});

test('authController end-to-end: authorized staging tester gets OTP only after webhook succeeds; unauthorized/failed never leak OTP', async (t) => {
  const fakeDb = createFakeMongoDb('inquiryexperts_staging');
  const origEnvSnapshot = {};
  const trackedKeys = Object.keys(baseStagingEnv());
  for (const k of trackedKeys) origEnvSnapshot[k] = process.env[k];
  Object.assign(process.env, baseStagingEnv());

  const origConfig = {
    nodeEnv: env.nodeEnv,
    provider: env.otpDeliveryProvider,
    devOtp: env.otpDevResponseEnabled,
    url: env.otpWebhookUrl,
    secret: env.otpWebhookSecret,
    cooldown: env.otpResendCooldownSeconds,
    maxAttempts: env.otpMaxAttempts,
  };
  const origConnDesc = Object.getOwnPropertyDescriptor(mongoose.connection, 'db');
  const origNameDesc = Object.getOwnPropertyDescriptor(mongoose.connection, 'name');
  Object.defineProperty(mongoose.connection, 'db', { value: fakeDb, configurable: true });
  Object.defineProperty(mongoose.connection, 'name', { value: 'inquiryexperts_staging', configurable: true });

  let records = [];
  let seq = 1;
  let userDoc = null;
  let webhookStatus = 200;
  let lastWebhookOtp = '';
  const origModels = {
    otpFindOne: OtpVerification.findOne,
    otpDeleteMany: OtpVerification.deleteMany,
    otpCreate: OtpVerification.create,
    otpDeleteOne: OtpVerification.deleteOne,
    otpFindOneAndUpdate: OtpVerification.findOneAndUpdate,
    otpFindById: OtpVerification.findById,
    userFindOne: User.findOne,
    userCreate: User.create,
    rtCreate: RefreshToken.create,
    deliverOtp: otpDeliveryService.deliverOtp,
  };

  t.after(() => {
    for (const k of trackedKeys) {
      if (origEnvSnapshot[k] === undefined) delete process.env[k];
      else process.env[k] = origEnvSnapshot[k];
    }
    env.nodeEnv = origConfig.nodeEnv;
    env.otpDeliveryProvider = origConfig.provider;
    env.otpDevResponseEnabled = origConfig.devOtp;
    env.otpWebhookUrl = origConfig.url;
    env.otpWebhookSecret = origConfig.secret;
    env.otpResendCooldownSeconds = origConfig.cooldown;
    env.otpMaxAttempts = origConfig.maxAttempts;
    if (origConnDesc) Object.defineProperty(mongoose.connection, 'db', origConnDesc);
    else delete mongoose.connection.db;
    if (origNameDesc) Object.defineProperty(mongoose.connection, 'name', origNameDesc);
    else delete mongoose.connection.name;
    OtpVerification.findOne = origModels.otpFindOne;
    OtpVerification.deleteMany = origModels.otpDeleteMany;
    OtpVerification.create = origModels.otpCreate;
    OtpVerification.deleteOne = origModels.otpDeleteOne;
    OtpVerification.findOneAndUpdate = origModels.otpFindOneAndUpdate;
    OtpVerification.findById = origModels.otpFindById;
    User.findOne = origModels.userFindOne;
    User.create = origModels.userCreate;
    RefreshToken.create = origModels.rtCreate;
    otpDeliveryService.deliverOtp = origModels.deliverOtp;
  });

  env.nodeEnv = 'production';
  env.otpDeliveryProvider = 'webhook';
  env.otpDevResponseEnabled = false;
  env.otpWebhookUrl = 'https://staging.inquiry.business/__staging_otp';
  env.otpWebhookSecret = WEBHOOK_SECRET;
  env.otpResendCooldownSeconds = 30;
  env.otpMaxAttempts = 5;

  OtpVerification.findOne = (filter) => {
    const match = [...records]
      .sort((a, b) => b.createdAt - a.createdAt)
      .find(
        (r) =>
          r.identifier === filter.identifier &&
          (filter.consumedAt === null ? r.consumedAt === null : true) &&
          (!filter.createdAt?.$gt || r.createdAt > filter.createdAt.$gt)
      ) || null;
    return {
      sort() {
        return {
          lean: async () => match,
          then: (res, rej) => Promise.resolve(match).then(res, rej),
        };
      },
    };
  };
  OtpVerification.deleteMany = async (filter) => {
    records = records.filter((r) => !(r.identifier === filter.identifier && r.consumedAt === null));
  };
  OtpVerification.create = async (doc) => {
    const row = { _id: `otp-${seq++}`, attempts: 0, consumedAt: null, createdAt: new Date(), ...doc };
    records.push(row);
    return row;
  };
  OtpVerification.deleteOne = async (filter) => {
    records = records.filter((r) => r._id !== filter._id);
  };
  OtpVerification.findOneAndUpdate = async (filter, update) => {
    const row = records.find(
      (r) =>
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
  otpDeliveryService.deliverOtp = async ({ otp }) => {
    if (webhookStatus !== 200) {
      const err = new Error('Webhook failed');
      err.statusCode = 502;
      err.code = 'OTP_DELIVERY_FAILED';
      throw err;
    }
    lastWebhookOtp = otp;
    return { delivered: true, provider: 'webhook' };
  };

  // Enroll tester via controller.
  const created = await stagingOtpAuthService.createEnrollmentRecord({
    label: 'qa-e2e',
    identifiers: [ALLOWED_PHONE],
  });
  const enrollRes = await invokeController(authController.enrollStagingOtpTester, {
    body: { enrollmentCode: created.enrollmentCode },
  });
  assert.equal(enrollRes.statusCode, 200);
  assert.equal(enrollRes.headers['cache-control'], 'no-store');
  const session = enrollRes.payload;

  // 1. Regular user without tester headers never receives OTP.
  const noHdr = await invokeController(authController.sendOtp, {
    body: { phone: '9000000001', intent: 'register' },
  });
  assert.equal(noHdr.statusCode, 200);
  assert.equal(noHdr.payload.otp, undefined);

  // 2. Authorized staging tester receives exact webhook OTP after delivery succeeds.
  records[0].createdAt = new Date(Date.now() - 60_000);
  const authSend = await invokeController(authController.sendOtp, {
    body: { phone: '9000000001', intent: 'register' },
    headers: buildSignedHeaders(session, {
      routePath: '/auth/send-otp',
      intent: 'register',
      identifier: ALLOWED_PHONE,
    }),
  });
  assert.equal(authSend.statusCode, 200);
  assert.equal(authSend.payload.stagingOtpAuthorized, true);
  assert.equal(authSend.payload.otp, lastWebhookOtp);
  assert.equal(authSend.headers['cache-control'], 'no-store');
  assert.equal(records[0].otpHash, hashOtp(records[0].identifier, lastWebhookOtp));

  // 3. Resend invalidates previous OTP & returns latest OTP.
  const firstOtp = authSend.payload.otp;
  records[0].createdAt = new Date(Date.now() - 60_000);
  const resendSend = await invokeController(authController.sendOtp, {
    body: { phone: '9000000001', intent: 'register' },
    headers: buildSignedHeaders(session, {
      routePath: '/auth/send-otp',
      intent: 'register',
      identifier: ALLOWED_PHONE,
    }),
  });
  assert.equal(resendSend.statusCode, 200);
  assert.equal(resendSend.payload.otp, lastWebhookOtp);
  if (firstOtp !== resendSend.payload.otp) {
    await assert.rejects(
      invokeController(authController.verifyOtp, { body: { phone: '9000000001', otp: firstOtp, intent: 'register' } }),
      (e) => e.statusCode === 400
    );
  }

  // 4. Verify consumes OTP once; replay fails.
  const verifyOk = await invokeController(authController.verifyOtp, {
    body: { phone: '9000000001', otp: resendSend.payload.otp, intent: 'register' },
  });
  assert.equal(verifyOk.statusCode, 200);
  assert.equal(verifyOk.payload.isNewUser, true);
  await assert.rejects(
    invokeController(authController.verifyOtp, { body: { phone: '9000000001', otp: resendSend.payload.otp, intent: 'register' } }),
    (e) => e.statusCode === 400
  );

  // 5. Failed webhook delivery never exposes OTP and rolls back OtpVerification record.
  records = [];
  webhookStatus = 502;
  await assert.rejects(
    invokeController(authController.sendOtp, {
      body: { phone: '9000000001', intent: 'register' },
      headers: buildSignedHeaders(session, {
        routePath: '/auth/send-otp',
        intent: 'register',
        identifier: ALLOWED_PHONE,
      }),
    }),
    (e) => e.statusCode === 502 && e.code === 'OTP_DELIVERY_FAILED' && e.otp === undefined
  );
  assert.equal(records.length, 0);

  // 6. Production environment with APP_ENV=production never exposes OTP even if headers are sent.
  webhookStatus = 200;
  process.env.APP_ENV = 'production';
  const prodRes = await invokeController(authController.sendOtp, {
    body: { phone: '9000000001', intent: 'register' },
    headers: buildSignedHeaders(session, {
      routePath: '/auth/send-otp',
      intent: 'register',
      identifier: ALLOWED_PHONE,
    }),
  });
  assert.equal(prodRes.statusCode, 200);
  assert.equal(prodRes.payload.otp, undefined);
  assert.equal(prodRes.payload.stagingOtpAuthorized, false);

  // 7. Existing auth routes & rate limiters remain wired.
  const routePaths = authRoutes.stack.filter((l) => l.route).map((l) => l.route.path);
  for (const required of ['/login', '/oauth', '/oauth-register', '/send-otp', '/verify-otp', '/refresh', '/logout', '/staging-otp/enroll', '/staging-otp/status', '/staging-otp/logout']) {
    assert.ok(routePaths.includes(required), `missing route ${required}`);
  }
  const sendOtpLayer = authRoutes.stack.find((l) => l.route?.path === '/send-otp');
  assert.ok(sendOtpLayer.route.stack.length >= 4, 'send-otp must retain rate limiters + validate + handler');
});
