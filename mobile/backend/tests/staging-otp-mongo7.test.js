'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const mongoose = require('mongoose');

const stagingOtpAuthService = require('../src/services/stagingOtpAuthService');

const MONGO_URI = process.env.STAGING_OTP_TEST_MONGO_URI || '';
const ALLOWED_1 = '+919000000001';
const ALLOWED_2 = '+919000000002';
const BLOCKED = '+919000009999';
const DISPLAY_KEY = 'mongo7_test_display_key_0123456789abcdef_XYZ';

function testEnv(overrides = {}) {
  return {
    NODE_ENV: 'production',
    APP_ENV: 'staging',
    MONGO_URI: 'mongodb://staging-mongodb:27017/inquiryexperts_staging?authSource=admin',
    CACHE_NAMESPACE: 'inquiryexperts-staging',
    JWT_ACCESS_SECRET: 'jwt_a_mongo7_0123456789abcdef0123456789',
    JWT_REFRESH_SECRET: 'jwt_r_mongo7_0123456789abcdef0123456789',
    OTP_PEPPER: 'pep_mongo7_0123456789abcdef0123456789ab',
    OTP_WEBHOOK_SECRET: 'wh_mongo7_0123456789abcdef0123456789abc',
    OTP_DELIVERY_PROVIDER: 'webhook',
    OTP_WEBHOOK_URL: 'https://staging.inquiry.business/__staging_otp',
    OTP_DEV_RESPONSE_ENABLED: 'false',
    DREAMZ_SMS_ENABLED: 'false',
    STAGING_OTP_DISPLAY_ENABLED: 'true',
    STAGING_OTP_DISPLAY_KEY: DISPLAY_KEY,
    STAGING_OTP_ALLOWED_IDENTIFIERS: `${ALLOWED_1},${ALLOWED_2}`,
    ...overrides,
  };
}

function signHeaders(session, { routePath, timestamp, nonce, deviceId, intent = '', identifier = '' }) {
  const ts = String(timestamp ?? Math.floor(Date.now() / 1000));
  const n = nonce || crypto.randomBytes(16).toString('hex');
  const dev = deviceId || session.deviceId;
  const sig = stagingOtpAuthService.signProof(session.sessionSecret, {
    method: 'POST',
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

test(
  'MongoDB 7 integration: concurrent enrollment/nonce replay, revocation, expiry, identifier isolation, TTL indexes & cleanup',
  { skip: !MONGO_URI ? 'Set STAGING_OTP_TEST_MONGO_URI to run against isolated MongoDB 7' : false },
  async (t) => {
    // Safety guard: never allow running against anything other than loopback test URI.
    const parsed = new URL(MONGO_URI);
    assert.ok(['127.0.0.1', 'localhost'].includes(parsed.hostname), 'Refusing non-loopback test Mongo URI');
    assert.equal(parsed.pathname, '/inquiryexperts_staging', 'Test DB must be inquiryexperts_staging');

    const conn = await mongoose.createConnection(MONGO_URI, { autoIndex: false, autoCreate: false }).asPromise();
    t.after(async () => {
      await conn.dropDatabase().catch(() => {});
      await conn.close();
    });
    const db = conn.db;
    const options = { envVars: testEnv(), db, dbName: 'inquiryexperts_staging' };

    // 1. Default-disabled / production guard never creates indexes or sessions.
    await assert.rejects(() =>
      stagingOtpAuthService.ensureStagingOtpIndexes({
        ...options,
        envVars: testEnv({ STAGING_OTP_DISPLAY_ENABLED: 'false' }),
      })
    );
    await assert.rejects(() =>
      stagingOtpAuthService.ensureStagingOtpIndexes({
        ...options,
        envVars: testEnv({ APP_ENV: 'production' }),
      })
    );
    assert.equal((await db.listCollections().toArray()).length, 0);

    // 2. Enrollment + idempotent TTL indexes created on isolated DB.
    const enrolled = await stagingOtpAuthService.createEnrollmentRecord({
      label: 'mongo7-qa',
      identifiers: [ALLOWED_1],
      sessionHours: 1,
      enrollMinutes: 10,
      options,
    });
    const testerIdxs = await db.collection(stagingOtpAuthService.TESTERS_COLLECTION).indexes();
    const sessionIdxs = await db.collection(stagingOtpAuthService.SESSIONS_COLLECTION).indexes();
    const nonceIdxs = await db.collection(stagingOtpAuthService.NONCES_COLLECTION).indexes();
    assert.ok(testerIdxs.some((i) => i.name === 'tokenHash_unique' && i.unique === true));
    assert.ok(testerIdxs.some((i) => i.name === 'cleanupAt_ttl' && i.expireAfterSeconds === 0));
    assert.ok(sessionIdxs.some((i) => i.name === 'expiresAt_ttl' && i.expireAfterSeconds === 0));
    assert.ok(nonceIdxs.some((i) => i.name === 'expiresAt_ttl' && i.expireAfterSeconds === 0));

    // 3. Concurrent redemption: strictly 1 succeeds, 4 fail atomically.
    const redeemAttempts = await Promise.all(
      Array.from({ length: 5 }, () =>
        stagingOtpAuthService.redeemEnrollmentCode({ enrollmentCode: enrolled.enrollmentCode, options })
      )
    );
    const winners = redeemAttempts.filter((r) => r.ok);
    const losers = redeemAttempts.filter((r) => !r.ok);
    assert.equal(winners.length, 1);
    assert.equal(losers.length, 4);
    const session = winners[0];

    // 4. Concurrent nonce replay: strictly 1 succeeds, 4 fail as 'replayed'.
    const fixedNonce = 'mongo7_concurrent_nonce_0123456789';
    const replayHdrs = signHeaders(session, {
      routePath: '/auth/send-otp',
      nonce: fixedNonce,
      intent: 'register',
      identifier: ALLOWED_1,
    });
    const otpResults = await Promise.all(
      Array.from({ length: 5 }, () =>
        stagingOtpAuthService.authorizeOtpDisplay({
          headers: replayHdrs,
          method: 'POST',
          routePath: '/auth/send-otp',
          identifier: ALLOWED_1,
          intent: 'register',
          otp: '6194',
          options,
        })
      )
    );
    assert.equal(otpResults.filter((r) => r.authorized && r.otp === '6194').length, 1);
    assert.equal(otpResults.filter((r) => !r.authorized && r.reason === 'replayed').length, 4);

    // 5. Identifier isolation (session only allows ALLOWED_1, not ALLOWED_2 or BLOCKED).
    for (const deniedId of [ALLOWED_2, BLOCKED]) {
      const denied = await stagingOtpAuthService.authorizeOtpDisplay({
        headers: signHeaders(session, { routePath: '/auth/send-otp', intent: 'login', identifier: deniedId }),
        method: 'POST',
        routePath: '/auth/send-otp',
        identifier: deniedId,
        intent: 'login',
        otp: '6194',
        options,
      });
      assert.equal(denied.authorized, false);
      assert.equal(denied.otp, undefined);
    }

    // 6. Session revocation immediately blocks future OTP display.
    const rev = await stagingOtpAuthService.revokeTesterByLabelOrSession({ target: 'mongo7-qa', options });
    assert.equal(rev.revokedSessions, 1);
    const afterRev = await stagingOtpAuthService.authorizeOtpDisplay({
      headers: signHeaders(session, { routePath: '/auth/send-otp', intent: 'login', identifier: ALLOWED_1 }),
      method: 'POST',
      routePath: '/auth/send-otp',
      identifier: ALLOWED_1,
      intent: 'login',
      otp: '6194',
      options,
    });
    assert.equal(afterRev.authorized, false);
    assert.equal(afterRev.reason, 'revoked');

    // 7. Real MongoDB 7 TTL automatic cleanup (insert already-expired docs and wait for TTL monitor).
    const past = new Date(Date.now() - 120_000);
    await db.collection(stagingOtpAuthService.TESTERS_COLLECTION).insertOne({
      label: 'ttl-test',
      tokenHash: crypto.randomBytes(32).toString('hex'),
      allowedIdentifiers: [ALLOWED_1],
      status: 'pending',
      createdAt: past,
      enrollExpiresAt: past,
      cleanupAt: past,
    });
    await db.collection(stagingOtpAuthService.SESSIONS_COLLECTION).insertOne({
      _id: '0'.repeat(32),
      label: 'ttl-test',
      deviceId: '1'.repeat(32),
      createdAt: past,
      expiresAt: past,
      revokedAt: null,
    });
    await db.collection(stagingOtpAuthService.NONCES_COLLECTION).insertOne({
      _id: 'ttl-expired-nonce-id',
      sessionId: '0'.repeat(32),
      expiresAt: past,
    });

    const deadline = Date.now() + 20_000;
    let remaining = { testers: 1, sessions: 1, nonces: 1 };
    while (Date.now() < deadline) {
      remaining = {
        testers: await db.collection(stagingOtpAuthService.TESTERS_COLLECTION).countDocuments({ label: 'ttl-test' }),
        sessions: await db.collection(stagingOtpAuthService.SESSIONS_COLLECTION).countDocuments({ _id: '0'.repeat(32) }),
        nonces: await db.collection(stagingOtpAuthService.NONCES_COLLECTION).countDocuments({ _id: 'ttl-expired-nonce-id' }),
      };
      if (remaining.testers === 0 && remaining.sessions === 0 && remaining.nonces === 0) break;
      await new Promise((r) => setTimeout(r, 1000));
    }
    assert.deepEqual(remaining, { testers: 0, sessions: 0, nonces: 0 });
  }
);
