const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const env = require('../src/config/env');
const User = require('../src/models/User');
const OtpVerification = require('../src/models/OtpVerification');
const RefreshToken = require('../src/models/RefreshToken');
const authController = require('../src/controllers/authController');
const otpDeliveryService = require('../src/services/otpDeliveryService');
const { hashOtp } = require('../src/utils/crypto');

const baseDreamzConfig = (overrides = {}) => ({
  ...env,
  nodeEnv: 'production',
  otpDeliveryProvider: 'dreamz',
  otpDevResponseEnabled: false,
  dreamzSmsEnabled: true,
  dreamzSmsUrl: 'https://sms.dreamz.example.test/api/send',
  dreamzSmsUsername: 'demo-user',
  dreamzSmsPassword: 'super-secret-password-999',
  dreamzSmsApiKey: 'dreamz-api-key-secret-888',
  dreamzSmsPeid: '1701176380063580392',
  dreamzSmsSenderId: 'INQBUS',
  dreamzSmsTemplateId: '1777179765967080503',
  dreamzSmsResType: 'json',
  dreamzSmsMessageTemplate: env.DEFAULT_DREAMZ_MESSAGE_TEMPLATE,
  dreamzSmsAppHash: 'AbCdEf12345',
  ...overrides,
});

const baseProdEnvVars = (overrides = {}) => ({
  NODE_ENV: 'production',
  JWT_ACCESS_SECRET: 'a'.repeat(40),
  JWT_REFRESH_SECRET: 'b'.repeat(40),
  OTP_PEPPER: 'c'.repeat(40),
  MONGO_URI: 'mongodb+srv://user:strongSecret@cluster.mongodb.net/inquiryexperts',
  CORS_ORIGIN: 'https://inquiry.business',
  REDIS_ENABLED: 'true',
  RATE_LIMIT_REDIS_ENABLED: 'true',
  REDIS_PASSWORD: 'strong-redis-password-12345',
  RAZORPAY_KEY_ID: 'rzp_test_localTestKey123',
  RAZORPAY_KEY_SECRET: 'test-razorpay-secret',
  RAZORPAY_WEBHOOK_SECRET: 'test-razorpay-webhook-secret',
  OTP_DELIVERY_PROVIDER: 'dreamz',
  OTP_DEV_RESPONSE_ENABLED: 'false',
  DREAMZ_SMS_ENABLED: 'true',
  DREAMZ_SMS_URL: 'https://sms.dreamz.example.test/api/send',
  DREAMZ_SMS_APIKEY: 'dreamz-api-key-secret-888',
  DREAMZ_SMS_PEID: '1701176380063580392',
  DREAMZ_SMS_SENDER_ID: 'INQBUS',
  DREAMZ_SMS_TEMPLATE_ID: '1777179765967080503',
  DREAMZ_SMS_RESTYPE: 'json',
  DREAMZ_SMS_MESSAGE_TEMPLATE: env.DEFAULT_DREAMZ_MESSAGE_TEMPLATE,
  DREAMZ_SMS_APP_HASH: 'AbCdEf12345',
  MONITORING_METRICS_TOKEN: 'metrics-token-1234567890',
  TRUST_PROXY: '1',
  ...overrides,
});

const invokeController = (fn, { body = {}, headers = {} } = {}) =>
  new Promise((resolve, reject) => {
    const responseHeaders = {};
    const res = {
      statusCode: 200,
      set(name, value) {
        responseHeaders[String(name).toLowerCase()] = value;
        return this;
      },
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(data) {
        resolve({ statusCode: this.statusCode, payload: data, headers: responseHeaders });
        return this;
      },
    };
    fn({ body, query: {}, params: {}, headers }, res, (err) => {
      if (err) reject(err);
      else resolve({ statusCode: res.statusCode, payload: null, headers: responseHeaders });
    });
  });

const makeLogger = () => {
  const entries = [];
  return {
    entries,
    error: (msg) => entries.push(String(msg)),
    warn: (msg) => entries.push(String(msg)),
    log: (msg) => entries.push(String(msg)),
  };
};

test('formatDreamzMessage substitutes {otp} and {app_hash} cleanly', () => {
  const withHash = otpDeliveryService.formatDreamzMessage({
    template: env.DEFAULT_DREAMZ_MESSAGE_TEMPLATE,
    otp: '4821',
    appHash: 'AbCdEf12345',
  });
  assert.equal(
    withHash,
    '<#> Dear User, Inquiry Business registration verification code is 4821. Valid for 5 minutes. Do not share. AbCdEf12345'
  );

  const withoutHash = otpDeliveryService.formatDreamzMessage({
    template: env.DEFAULT_DREAMZ_MESSAGE_TEMPLATE,
    otp: '4821',
    appHash: '',
  });
  assert.equal(
    withoutHash,
    '<#> Dear User, Inquiry Business registration verification code is 4821. Valid for 5 minutes. Do not share.'
  );

  assert.throws(
    () => otpDeliveryService.formatDreamzMessage({ template: 'No placeholder here', otp: '4821' }),
    (err) => err.statusCode === 503 && err.code === 'OTP_DELIVERY_NOT_CONFIGURED'
  );
});

test('normalizeSmsMobile converts Indian formats to 91XXXXXXXXXX and rejects invalid values', () => {
  assert.equal(otpDeliveryService.normalizeSmsMobile('+91 98765-43210'), '919876543210');
  assert.equal(otpDeliveryService.normalizeSmsMobile('9876543210'), '919876543210');
  assert.throws(
    () => otpDeliveryService.normalizeSmsMobile('12345'),
    (err) => err.statusCode === 422 && err.code === 'INVALID_PHONE'
  );
});

test('Dreamz config validation blocks HTTP, embedded credentials, disabled flag, and missing DLT fields', () => {
  assert.equal(otpDeliveryService.validateDreamzConfig(baseDreamzConfig()).ok, true);
  assert.equal(otpDeliveryService.validateDreamzConfig(baseDreamzConfig({ dreamzSmsEnabled: false })).ok, false);
  assert.equal(
    otpDeliveryService.validateDreamzConfig(
      baseDreamzConfig({ dreamzSmsUrl: 'http://trans.dreamztechnolgy.org/smsstatuswithid.aspx' })
    ).ok,
    false
  );
  assert.equal(
    otpDeliveryService.validateDreamzConfig(
      baseDreamzConfig({ dreamzSmsUrl: 'https://user:pass@sms.dreamz.example.test/send' })
    ).ok,
    false
  );
  assert.equal(
    otpDeliveryService.validateDreamzConfig(
      baseDreamzConfig({ dreamzSmsApiKey: '', dreamzSmsUsername: '', dreamzSmsPassword: '' })
    ).ok,
    false
  );
  assert.equal(
    otpDeliveryService.validateDreamzConfig(
      baseDreamzConfig({ dreamzSmsApiKey: '', dreamzSmsUsername: 'only-user', dreamzSmsPassword: '' })
    ).ok,
    false
  );
  assert.equal(otpDeliveryService.validateDreamzConfig(baseDreamzConfig({ dreamzSmsPeid: '' })).ok, false);
  assert.equal(otpDeliveryService.validateDreamzConfig(baseDreamzConfig({ dreamzSmsSenderId: '' })).ok, false);
  assert.equal(otpDeliveryService.validateDreamzConfig(baseDreamzConfig({ dreamzSmsTemplateId: '' })).ok, false);
  assert.equal(otpDeliveryService.validateDreamzConfig(baseDreamzConfig({ dreamzSmsResType: 'xml' })).ok, false);
  assert.equal(
    otpDeliveryService.validateDreamzConfig(baseDreamzConfig({ dreamzSmsMessageTemplate: 'Missing otp token' })).ok,
    false
  );
  assert.equal(otpDeliveryService.validateDreamzConfig(baseDreamzConfig({ dreamzSmsAppHash: 'short' })).ok, false);

  assert.doesNotThrow(() => env.assertProductionReadiness(baseProdEnvVars()));
  assert.throws(
    () => env.assertProductionReadiness(baseProdEnvVars({ DREAMZ_SMS_ENABLED: 'false' })),
    /DREAMZ_SMS_ENABLED/i
  );
  assert.throws(
    () => env.assertProductionReadiness(baseProdEnvVars({ DREAMZ_SMS_URL: 'http://sms.dreamz.example.test/send' })),
    /https:\/\//i
  );
  assert.throws(
    () => env.assertProductionReadiness(baseProdEnvVars({ OTP_DEV_RESPONSE_ENABLED: 'true' })),
    /OTP_DEV_RESPONSE_ENABLED/i
  );
});

test('Dreamz SMS mocked JSON and text success send POST form body without credentials in URL', async () => {
  const calls = [];
  const config = baseDreamzConfig();
  const res = await otpDeliveryService.deliverOtp({
    field: 'phone',
    identifier: '+919876543210',
    otp: '7391',
    config,
    fetcher: async (url, opts) => {
      calls.push({ url, opts });
      return new Response(JSON.stringify({ status: 'success', messageId: 'MSG-001' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    },
    logger: makeLogger(),
  });
  assert.deepEqual(res, { delivered: true, provider: 'dreamz' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://sms.dreamz.example.test/api/send');
  assert.equal(calls[0].opts.method, 'POST');
  assert.ok(!calls[0].url.includes('7391'));
  assert.ok(!calls[0].url.includes('dreamz-api-key'));
  const sent = new URLSearchParams(calls[0].opts.body);
  assert.equal(sent.get('apikey'), config.dreamzSmsApiKey);
  assert.equal(sent.get('sendername'), 'INQBUS');
  assert.equal(sent.get('peid'), '1701176380063580392');
  assert.equal(sent.get('templateid'), '1777179765967080503');
  assert.equal(sent.get('numbers'), '919876543210');
  assert.ok(sent.get('message').includes('7391'));
  assert.ok(sent.get('message').includes('AbCdEf12345'));

  const textRes = await otpDeliveryService.deliverOtp({
    field: 'phone',
    identifier: '+919876543210',
    otp: '1234',
    config: baseDreamzConfig({ dreamzSmsResType: 'text' }),
    fetcher: async () => new Response('SUBMITTED msgid=99887766', { status: 200 }),
    logger: makeLogger(),
  });
  assert.deepEqual(textRes, { delivered: true, provider: 'dreamz' });
});

test('Dreamz SMS rejects HTTP errors, error JSON, unrecognized JSON, text errors, and email channel with redacted logs', async () => {
  const config = baseDreamzConfig();
  const cases = [
    new Response('Internal Error', { status: 500 }),
    new Response(JSON.stringify({ status: 'error', message: 'Invalid apikey dreamz-api-key-secret-888 for 919876543210 otp 7391' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }),
    new Response(JSON.stringify({ unknown: true }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }),
    new Response('not-json', {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }),
    new Response('INVALID CREDENTIALS super-secret-password-999', { status: 200 }),
  ];

  for (const response of cases) {
    const logger = makeLogger();
    await assert.rejects(
      otpDeliveryService.deliverOtp({
        field: 'phone',
        identifier: '+919876543210',
        otp: '7391',
        config,
        fetcher: async () => response.clone(),
        logger,
      }),
      (err) => err.statusCode === 502 && err.code === 'OTP_DELIVERY_FAILED'
    );
    const joined = logger.entries.join('\n');
    for (const secret of ['7391', 'super-secret-password-999', 'dreamz-api-key-secret-888', 'demo-user', '9876543210']) {
      assert.equal(joined.includes(secret), false, `log leaked secret: ${secret}`);
    }
  }

  await assert.rejects(
    otpDeliveryService.deliverOtp({
      field: 'email',
      identifier: 'user@example.com',
      otp: '7391',
      config,
      fetcher: async () => { throw new Error('Should not be called'); },
      logger: makeLogger(),
    }),
    (err) => err.statusCode === 503 && err.code === 'OTP_DELIVERY_NOT_CONFIGURED'
  );
});

test('Dreamz SMS timeout does not retry and pre-connect failure retries at most once', async () => {
  const config = baseDreamzConfig();
  let timeoutCalls = 0;
  const timeoutLogger = makeLogger();
  await assert.rejects(
    otpDeliveryService.deliverOtp({
      field: 'phone',
      identifier: '+919876543210',
      otp: '6543',
      config,
      timeoutMs: 40,
      fetcher: async (_url, opts) => {
        timeoutCalls += 1;
        return new Promise((_resolve, reject) => {
          // Node 22's AbortSignal.timeout() timer is unref'd; keep the loop alive until it fires.
          const keepAlive = setTimeout(() => {
            reject(new Error('Expected AbortSignal.timeout to abort the request'));
          }, 1000);
          opts.signal.addEventListener(
            'abort',
            () => {
              clearTimeout(keepAlive);
              reject(Object.assign(new Error('timed out'), { name: 'TimeoutError' }));
            },
            { once: true }
          );
        });
      },
      logger: timeoutLogger,
    }),
    (err) => err.statusCode === 504 && err.code === 'OTP_DELIVERY_TIMEOUT'
  );
  assert.equal(timeoutCalls, 1, 'must never retry after timeout to avoid duplicate SMS');
  assert.ok(!timeoutLogger.entries.join('\n').includes('6543'));

  let connResetCalls = 0;
  await assert.rejects(
    otpDeliveryService.deliverOtp({
      field: 'phone',
      identifier: '+919876543210',
      otp: '6543',
      config,
      fetcher: async () => {
        connResetCalls += 1;
        throw Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' });
      },
      logger: makeLogger(),
    }),
    (err) => err.statusCode === 502 && err.code === 'OTP_DELIVERY_FAILED'
  );
  assert.equal(connResetCalls, 1, 'must not retry after ambiguous ECONNRESET');

  let refusedCalls = 0;
  const recovered = await otpDeliveryService.deliverOtp({
    field: 'phone',
    identifier: '+919876543210',
    otp: '6543',
    config,
    fetcher: async () => {
      refusedCalls += 1;
      if (refusedCalls === 1) throw Object.assign(new Error('refused'), { code: 'ECONNREFUSED' });
      return new Response(JSON.stringify({ status: 'success', messageId: 'RETRY-OK' }), { status: 200 });
    },
    logger: makeLogger(),
  });
  assert.equal(refusedCalls, 2);
  assert.deepEqual(recovered, { delivered: true, provider: 'dreamz' });
});

test('redactForLog strips credential-bearing URLs, query parameters, auth headers, and secrets', () => {
  const raw = 'GET https://user:pw@sms.example.test/send?apikey=TOPSECRET123&password=MYPASS&otp=4455&mobile=919876543210 Authorization: Bearer tok_abc_123';
  const redacted = otpDeliveryService.redactForLog(raw, ['TOPSECRET123', 'MYPASS', '4455']);
  assert.ok(!redacted.includes('TOPSECRET123'));
  assert.ok(!redacted.includes('MYPASS'));
  assert.ok(!redacted.includes('4455'));
  assert.ok(!redacted.includes('919876543210'));
  assert.ok(!redacted.includes('user:pw'));
  assert.ok(!redacted.includes('tok_abc_123'));
  assert.ok(redacted.includes('https://sms.example.test/send'));
});

test('Disabled Dreamz fails closed without leaking OTP, and leaves msg91/twilio/webhook intact', async (t) => {
  const orig = {
    nodeEnv: env.nodeEnv,
    provider: env.otpDeliveryProvider,
    devFlag: env.otpDevResponseEnabled,
    dreamzEnabled: env.dreamzSmsEnabled,
    cooldown: env.otpResendCooldownSeconds,
    create: OtpVerification.create,
    deleteMany: OtpVerification.deleteMany,
    findOne: OtpVerification.findOne,
    fetch: global.fetch,
  };
  t.after(() => {
    env.nodeEnv = orig.nodeEnv;
    env.otpDeliveryProvider = orig.provider;
    env.otpDevResponseEnabled = orig.devFlag;
    env.dreamzSmsEnabled = orig.dreamzEnabled;
    env.otpResendCooldownSeconds = orig.cooldown;
    OtpVerification.create = orig.create;
    OtpVerification.deleteMany = orig.deleteMany;
    OtpVerification.findOne = orig.findOne;
    global.fetch = orig.fetch;
  });

  // Disabled Dreamz fails closed in both staging and development (when dev opt-in is false)
  let dbWrites = 0;
  let fetchCalls = 0;
  OtpVerification.create = async (doc) => { dbWrites += 1; return { _id: 'x', ...doc }; };
  global.fetch = async () => { fetchCalls += 1; return new Response('{}', { status: 200 }); };

  for (const mode of ['development', 'staging', 'production']) {
    env.nodeEnv = mode;
    env.otpDeliveryProvider = 'dreamz';
    env.dreamzSmsEnabled = false;
    env.otpDevResponseEnabled = false;
    await assert.rejects(
      invokeController(authController.sendOtp, { body: { phone: '9876543210', intent: 'register' } }),
      (err) => err.statusCode === 503 && err.code === 'OTP_DELIVERY_NOT_CONFIGURED'
    );
  }
  assert.equal(dbWrites, 0);
  assert.equal(fetchCalls, 0);

  // Explicit OTP_DEV_RESPONSE_ENABLED=true only works in development/test, never staging/production
  assert.equal(otpDeliveryService.isDevOtpResponseAllowed({ ...env, nodeEnv: 'production', otpDeliveryProvider: '', otpDevResponseEnabled: true }), false);
  assert.equal(otpDeliveryService.isDevOtpResponseAllowed({ ...env, nodeEnv: 'staging', otpDeliveryProvider: '', otpDevResponseEnabled: true }), false);
  assert.equal(otpDeliveryService.isDevOtpResponseAllowed({ ...env, nodeEnv: 'development', otpDeliveryProvider: '', otpDevResponseEnabled: true }), true);
  assert.equal(otpDeliveryService.isDevOtpResponseAllowed({ ...env, nodeEnv: 'test', otpDeliveryProvider: '', otpDevResponseEnabled: true }), true);

  // Existing msg91, twilio, webhook providers keep working when DREAMZ_SMS_ENABLED=false
  for (const [provider, extra] of [
    ['msg91', { msg91AuthKey: 'key1', msg91TemplateId: 'tpl1' }],
    ['twilio', { twilioAccountSid: 'AC123', twilioAuthToken: 'tok123', twilioFrom: '+15550001111' }],
    ['webhook', { otpWebhookUrl: 'https://otp.example.test/hook', otpWebhookSecret: 'whsec' }],
  ]) {
    const out = await otpDeliveryService.deliverOtp({
      field: 'phone',
      identifier: '+919876543210',
      otp: '2468',
      config: { ...env, nodeEnv: 'production', dreamzSmsEnabled: false, otpDeliveryProvider: provider, ...extra },
      fetcher: async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
      logger: makeLogger(),
    });
    assert.deepEqual(out, { delivered: true, provider });
  }
});

test('sendOtp stores 5-minute hashed OTP and omits raw OTP in production with Dreamz enabled; verifyOtp prevents concurrent double-use', async (t) => {
  const orig = {
    nodeEnv: env.nodeEnv,
    provider: env.otpDeliveryProvider,
    dreamzEnabled: env.dreamzSmsEnabled,
    dreamzUrl: env.dreamzSmsUrl,
    dreamzApiKey: env.dreamzSmsApiKey,
    dreamzPeid: env.dreamzSmsPeid,
    dreamzSenderId: env.dreamzSmsSenderId,
    dreamzTemplateId: env.dreamzSmsTemplateId,
    dreamzResType: env.dreamzSmsResType,
    dreamzMsgTemplate: env.dreamzSmsMessageTemplate,
    dreamzAppHash: env.dreamzSmsAppHash,
    expiresMinutes: env.otpExpiresMinutes,
    cooldown: env.otpResendCooldownSeconds,
    findOne: OtpVerification.findOne,
    findOneAndUpdate: OtpVerification.findOneAndUpdate,
    findById: OtpVerification.findById,
    deleteMany: OtpVerification.deleteMany,
    create: OtpVerification.create,
    userFindOne: User.findOne,
    refreshCreate: RefreshToken.create,
    fetch: global.fetch,
  };
  t.after(() => {
    env.nodeEnv = orig.nodeEnv;
    env.otpDeliveryProvider = orig.provider;
    env.dreamzSmsEnabled = orig.dreamzEnabled;
    env.dreamzSmsUrl = orig.dreamzUrl;
    env.dreamzSmsApiKey = orig.dreamzApiKey;
    env.dreamzSmsPeid = orig.dreamzPeid;
    env.dreamzSmsSenderId = orig.dreamzSenderId;
    env.dreamzSmsTemplateId = orig.dreamzTemplateId;
    env.dreamzSmsResType = orig.dreamzResType;
    env.dreamzSmsMessageTemplate = orig.dreamzMsgTemplate;
    env.dreamzSmsAppHash = orig.dreamzAppHash;
    env.otpExpiresMinutes = orig.expiresMinutes;
    env.otpResendCooldownSeconds = orig.cooldown;
    OtpVerification.findOne = orig.findOne;
    OtpVerification.findOneAndUpdate = orig.findOneAndUpdate;
    OtpVerification.findById = orig.findById;
    OtpVerification.deleteMany = orig.deleteMany;
    OtpVerification.create = orig.create;
    User.findOne = orig.userFindOne;
    RefreshToken.create = orig.refreshCreate;
    global.fetch = orig.fetch;
  });

  Object.assign(env, {
    nodeEnv: 'production',
    otpDeliveryProvider: 'dreamz',
    dreamzSmsEnabled: true,
    dreamzSmsUrl: 'https://sms.dreamz.example.test/api/send',
    dreamzSmsApiKey: 'dreamz-test-key-001',
    dreamzSmsPeid: '1701176380063580392',
    dreamzSmsSenderId: 'INQBUS',
    dreamzSmsTemplateId: '1777179765967080503',
    dreamzSmsResType: 'json',
    dreamzSmsMessageTemplate: env.DEFAULT_DREAMZ_MESSAGE_TEMPLATE,
    dreamzSmsAppHash: 'AbCdEf12345',
    otpExpiresMinutes: 5,
    otpResendCooldownSeconds: 30,
  });

  let storedRecord = null;
  let capturedOtp = null;
  OtpVerification.findOne = () => ({ sort: () => ({ lean: async () => null }) });
  OtpVerification.deleteMany = async () => ({ deletedCount: 0 });
  OtpVerification.create = async (doc) => {
    storedRecord = { _id: 'otp-dreamz-1', attempts: 0, consumedAt: null, ...doc };
    return storedRecord;
  };
  global.fetch = async (_url, opts) => {
    const msg = new URLSearchParams(opts.body).get('message');
    const match = msg.match(/\bis (\d{4})\./);
    capturedOtp = match ? match[1] : null;
    return new Response(JSON.stringify({ status: 'success', messageId: 'DRZ-1' }), { status: 200 });
  };

  const before = Date.now();
  const out = await invokeController(authController.sendOtp, {
    body: { phone: '+919876543210', intent: 'register' },
  });
  assert.equal(out.payload.success, true);
  assert.equal(out.payload.otp, undefined);
  assert.equal(out.payload.expiresInSeconds, 300);
  assert.match(String(capturedOtp), /^\d{4}$/);
  assert.equal(storedRecord.identifier, '+919876543210');
  assert.equal(storedRecord.otpHash, hashOtp('+919876543210', capturedOtp));
  const ttlMs = storedRecord.expiresAt.getTime() - before;
  assert.ok(ttlMs >= 4.9 * 60 * 1000 && ttlMs <= 5.2 * 60 * 1000);

  // Concurrent verify race: only one request consumes the OTP
  OtpVerification.findOne = () => ({ sort: async () => storedRecord });
  OtpVerification.findOneAndUpdate = async (filter, update) => {
    if (filter.otpHash && !storedRecord.consumedAt && filter.otpHash === storedRecord.otpHash) {
      storedRecord.consumedAt = update.$set.consumedAt;
      return { ...storedRecord };
    }
    return null;
  };
  OtpVerification.findById = () => ({ lean: async () => ({ ...storedRecord }) });
  User.findOne = async () => ({ _id: '507f1f77bcf86cd799439011', name: 'Existing User', isActive: true, isBlocked: false });
  RefreshToken.create = async (doc) => doc;

  const results = await Promise.allSettled([
    invokeController(authController.verifyOtp, { body: { phone: '+919876543210', otp: capturedOtp, intent: 'login' } }),
    invokeController(authController.verifyOtp, { body: { phone: '+919876543210', otp: capturedOtp, intent: 'login' } }),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(results.filter((r) => r.status === 'rejected').length, 1);
});

test('mobile frontend OTP integration supports omitted production OTP and native SMS autofill props', () => {
  const apiSrc = fs.readFileSync(path.resolve(__dirname, '../../frontend/src/services/api.ts'), 'utf8');
  const screenSrc = fs.readFileSync(path.resolve(__dirname, '../../frontend/src/screens/auth/OtpVerificationScreen.tsx'), 'utf8');
  const navSrc = fs.readFileSync(path.resolve(__dirname, '../../frontend/src/navigation/types.ts'), 'utf8');
  assert.match(apiSrc, /otp\?:\s*string/);
  assert.match(navSrc, /OtpVerification:\s*\{\s*demoOtp\?:\s*string\s*\}/);
  assert.match(screenSrc, /autoComplete="sms-otp"/);
  assert.match(screenSrc, /textContentType="oneTimeCode"/);
});
