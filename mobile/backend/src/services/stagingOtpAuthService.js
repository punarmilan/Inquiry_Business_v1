const crypto = require('crypto');
const mongoose = require('mongoose');

const APPROVED_STAGING_WEBHOOK_URLS = new Set([
  'https://staging.inquiry.business/__staging_otp',
  'https://otp.staging.inquiry.business/send',
]);
const APPROVED_STAGING_LOCAL_DB = 'inquiryexperts_staging';
const APPROVED_STAGING_ATLAS_DB = 'inquiry_staging';
const MIN_SECRET_LENGTH = 32;
const WEAK_SECRET_RE = /^(?:dev-|test-)|change[-_ ]?me|placeholder/i;
const PHONE_DIGITS_RE = /^\d{10}$/;
const PHONE_E164_IN_RE = /^\+91\d{10}$/;
const PHONE_E164_RE = /^\+[1-9]\d{7,14}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const HEX_32_RE = /^[a-f0-9]{32}$/;
const HEX_64_RE = /^[a-f0-9]{64}$/;
const NONCE_RE = /^[A-Za-z0-9_-]{16,64}$/;
const ENROLL_CODE_RE = /^ie_stg_[A-Za-z0-9_-]{32,128}$/;

const MAX_CLOCK_SKEW_SECONDS = 60;
const NONCE_TTL_MS = 180_000;
const DEFAULT_SESSION_HOURS = 24;
const MAX_SESSION_HOURS = 72;
const DEFAULT_ENROLL_MINUTES = 15;
const MAX_ENROLL_MINUTES = 60;

const TESTERS_COLLECTION = 'staging_otp_testers';
const SESSIONS_COLLECTION = 'staging_otp_sessions';
const NONCES_COLLECTION = 'staging_otp_nonces';

const HEADER_SESSION = 'x-staging-otp-session';
const HEADER_DEVICE = 'x-staging-otp-device';
const HEADER_TIMESTAMP = 'x-staging-otp-timestamp';
const HEADER_NONCE = 'x-staging-otp-nonce';
const HEADER_SIGNATURE = 'x-staging-otp-signature';

const parseBool = (raw) => String(raw || '').trim().toLowerCase() === 'true';

const timingSafeEqualString = (a, b) => {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  const len = Math.max(bufA.length, bufB.length, 1);
  const padA = Buffer.alloc(len);
  const padB = Buffer.alloc(len);
  bufA.copy(padA);
  bufB.copy(padB);
  return crypto.timingSafeEqual(padA, padB) && bufA.length === bufB.length && bufA.length > 0;
};

const normalizeIdentifier = (raw) => {
  const value = String(raw || '').trim();
  if (!value || value.length > 200) return '';
  if (value.includes('@')) {
    const email = value.toLowerCase();
    return EMAIL_RE.test(email) ? email : '';
  }
  const compact = value.replace(/[\s\-()]/g, '');
  if (PHONE_E164_IN_RE.test(compact)) return compact;
  if (PHONE_DIGITS_RE.test(compact)) return `+91${compact}`;
  if (/^91\d{10}$/.test(compact)) return `+${compact}`;
  if (PHONE_E164_RE.test(compact)) return compact;
  return '';
};

const parseAllowedIdentifiers = (raw) => {
  const items = String(raw || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (items.length === 0) {
    return { ok: false, reason: 'STAGING_OTP_ALLOWED_IDENTIFIERS is empty', set: new Set() };
  }
  const set = new Set();
  for (const item of items) {
    if (item.includes('*')) {
      return { ok: false, reason: 'Wildcards are forbidden in STAGING_OTP_ALLOWED_IDENTIFIERS', set: new Set() };
    }
    const normalized = normalizeIdentifier(item);
    if (!normalized) {
      return { ok: false, reason: 'Invalid identifier in STAGING_OTP_ALLOWED_IDENTIFIERS', set: new Set() };
    }
    set.add(normalized);
  }
  return { ok: true, reason: '', set };
};

const parseAndValidateStagingMongoUri = (rawUri) => {
  const value = String(rawUri || '').trim();
  if (!value) return { ok: false, dbName: '', reason: 'MONGO_URI is missing' };
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return { ok: false, dbName: '', reason: 'MONGO_URI is invalid' };
  }
  const dbName = String(parsed.pathname || '').replace(/^\/+/, '');
  if (/kaamsaathi/i.test(dbName) || dbName.toLowerCase() === 'inquiryexperts') {
    return { ok: false, dbName, reason: 'MONGO_URI targets a production database name' };
  }
  if (parsed.protocol === 'mongodb:') {
    if (parsed.hostname !== 'staging-mongodb' || dbName !== APPROVED_STAGING_LOCAL_DB) {
      return { ok: false, dbName, reason: 'Local staging MONGO_URI must target staging-mongodb/inquiryexperts_staging' };
    }
    return { ok: true, dbName, reason: '' };
  }
  if (parsed.protocol === 'mongodb+srv:') {
    if (!parsed.hostname.endsWith('.mongodb.net') || dbName !== APPROVED_STAGING_ATLAS_DB) {
      return { ok: false, dbName, reason: 'Atlas staging MONGO_URI must target inquiry_staging on *.mongodb.net' };
    }
    return { ok: true, dbName, reason: '' };
  }
  return { ok: false, dbName, reason: 'Unsupported MONGO_URI protocol for staging OTP display' };
};

const validateDisplayKey = (envVars) => {
  const key = String(envVars.STAGING_OTP_DISPLAY_KEY || '').trim();
  if (!key || key.length < MIN_SECRET_LENGTH || WEAK_SECRET_RE.test(key)) {
    return { ok: false, reason: `STAGING_OTP_DISPLAY_KEY must be a non-placeholder secret of at least ${MIN_SECRET_LENGTH} characters` };
  }
  const forbiddenNames = [
    'JWT_ACCESS_SECRET',
    'JWT_REFRESH_SECRET',
    'OTP_PEPPER',
    'OTP_WEBHOOK_SECRET',
    'STAGING_OTP_ADMIN_TOKEN',
  ];
  for (const name of forbiddenNames) {
    const other = String(envVars[name] || '').trim();
    if (other && timingSafeEqualString(key, other)) {
      return { ok: false, reason: `STAGING_OTP_DISPLAY_KEY must not reuse ${name}` };
    }
  }
  return { ok: true, key, reason: '' };
};

const validateStagingDisplayEnv = (envVars = process.env) => {
  const issues = [];
  if (!parseBool(envVars.STAGING_OTP_DISPLAY_ENABLED)) {
    return { ok: false, enabled: false, issues: ['STAGING_OTP_DISPLAY_ENABLED is not true'], allowlist: new Set(), expectedDbName: '', key: '' };
  }

  const appEnv = String(envVars.APP_ENV || '').trim().toLowerCase();
  if (appEnv !== 'staging') {
    issues.push('APP_ENV must be strictly "staging"');
  }
  for (const marker of ['ENVIRONMENT', 'STAGE', 'VERCEL_ENV']) {
    if (String(envVars[marker] || '').trim().toLowerCase() === 'production') {
      issues.push(`${marker} must not be production`);
    }
  }
  if (parseBool(envVars.OTP_DEV_RESPONSE_ENABLED)) {
    issues.push('OTP_DEV_RESPONSE_ENABLED must remain false');
  }
  if (parseBool(envVars.DREAMZ_SMS_ENABLED)) {
    issues.push('DREAMZ_SMS_ENABLED must remain false');
  }
  if (/^rzp_live_/i.test(String(envVars.RAZORPAY_KEY_ID || '').trim())) {
    issues.push('Live Razorpay key is forbidden when staging OTP display is enabled');
  }
  if (String(envVars.OTP_DELIVERY_PROVIDER || '').trim().toLowerCase() !== 'webhook') {
    issues.push('OTP_DELIVERY_PROVIDER must be "webhook"');
  }
  const webhookUrl = String(envVars.OTP_WEBHOOK_URL || '').trim();
  if (!APPROVED_STAGING_WEBHOOK_URLS.has(webhookUrl)) {
    issues.push('OTP_WEBHOOK_URL must match an approved staging webhook sink');
  }
  if (!String(envVars.CACHE_NAMESPACE || '').trim().toLowerCase().includes('staging')) {
    issues.push('CACHE_NAMESPACE must include "staging"');
  }

  const mongoCheck = parseAndValidateStagingMongoUri(envVars.MONGO_URI);
  if (!mongoCheck.ok) {
    issues.push(mongoCheck.reason);
  }

  const keyCheck = validateDisplayKey(envVars);
  if (!keyCheck.ok) {
    issues.push(keyCheck.reason);
  }

  const allowCheck = parseAllowedIdentifiers(envVars.STAGING_OTP_ALLOWED_IDENTIFIERS);
  if (!allowCheck.ok) {
    issues.push(allowCheck.reason);
  }

  return {
    ok: issues.length === 0,
    enabled: true,
    issues,
    allowlist: allowCheck.set,
    expectedDbName: mongoCheck.dbName,
    key: keyCheck.key || '',
  };
};

const getActiveDb = (options = {}) => {
  if (options.db) return options.db;
  return mongoose.connection?.db || null;
};

const getConnectedDbName = (db, options = {}) => {
  if (typeof options.dbName === 'string') return options.dbName;
  return db?.databaseName || mongoose.connection?.name || '';
};

const checkRuntimeEligibility = (options = {}) => {
  const envVars = options.envVars || process.env;
  const result = validateStagingDisplayEnv(envVars);
  if (!result.ok) {
    return { ...result, reason: result.enabled ? 'misconfigured' : 'disabled' };
  }
  const db = getActiveDb(options);
  const connectedName = getConnectedDbName(db, options);
  if (!db || !connectedName || connectedName !== result.expectedDbName) {
    return {
      ok: false,
      enabled: true,
      issues: ['Connected database does not match isolated staging database'],
      allowlist: new Set(),
      expectedDbName: result.expectedDbName,
      key: '',
      reason: 'db_mismatch',
    };
  }
  return { ...result, db, reason: '' };
};

const hasStagingOtpHeaders = (headers = {}) =>
  Boolean(
    headers[HEADER_SESSION] ||
      headers[HEADER_DEVICE] ||
      headers[HEADER_TIMESTAMP] ||
      headers[HEADER_NONCE] ||
      headers[HEADER_SIGNATURE]
  );

const deriveEncKey = (masterKey) =>
  crypto.createHash('sha256').update(`${masterKey}:staging-otp-session-enc-v1`).digest();

const encryptSessionSecret = (secret, masterKey) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveEncKey(masterKey), iv);
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ct: ciphertext.toString('base64'),
  };
};

const decryptSessionSecret = (encrypted, masterKey) => {
  if (!encrypted?.iv || !encrypted?.tag || !encrypted?.ct) return '';
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    deriveEncKey(masterKey),
    Buffer.from(encrypted.iv, 'base64')
  );
  decipher.setAuthTag(Buffer.from(encrypted.tag, 'base64'));
  const plain = Buffer.concat([
    decipher.update(Buffer.from(encrypted.ct, 'base64')),
    decipher.final(),
  ]);
  return plain.toString('utf8');
};

const ensuredIndexDbs = new WeakSet();

const ensureStagingOtpIndexes = async (options = {}) => {
  const elig = checkRuntimeEligibility(options);
  if (!elig.ok) {
    throw new Error(`Staging OTP display ineligible for index setup: ${elig.issues.join('; ') || elig.reason}`);
  }
  const db = elig.db;
  if (ensuredIndexDbs.has(db)) return { ok: true, cached: true };
  await db.collection(TESTERS_COLLECTION).createIndex({ tokenHash: 1 }, { name: 'tokenHash_unique', unique: true });
  await db.collection(TESTERS_COLLECTION).createIndex({ cleanupAt: 1 }, { name: 'cleanupAt_ttl', expireAfterSeconds: 0 });
  await db.collection(SESSIONS_COLLECTION).createIndex({ expiresAt: 1 }, { name: 'expiresAt_ttl', expireAfterSeconds: 0 });
  await db.collection(NONCES_COLLECTION).createIndex({ expiresAt: 1 }, { name: 'expiresAt_ttl', expireAfterSeconds: 0 });
  ensuredIndexDbs.add(db);
  return { ok: true, cached: false };
};

const hashEnrollmentCode = (enrollmentCode, masterKey) =>
  crypto
    .createHmac('sha256', masterKey)
    .update(`staging-otp-enroll-v1:${String(enrollmentCode || '').trim()}`)
    .digest('hex');

const hashNonceKey = (sessionId, nonce) =>
  crypto.createHash('sha256').update(`v1:${sessionId}:${nonce}`).digest('hex');

const buildProofMessage = ({ method, routePath, timestamp, nonce, deviceId, intent = '', identifier = '' }) =>
  `v1\n${String(method || '').toUpperCase()}\n${String(routePath || '')}\n${String(timestamp || '')}\n${String(nonce || '')}\n${String(deviceId || '')}\n${String(intent || '')}\n${String(identifier || '')}`;

const signProof = (sessionSecret, params) =>
  crypto.createHmac('sha256', sessionSecret).update(buildProofMessage(params)).digest('hex');

const unwrapFindOneAndUpdateDoc = (result) => {
  if (!result) return null;
  if (typeof result === 'object' && 'value' in result) return result.value || null;
  return result;
};

const getNow = (options = {}) => (options.nowFn ? new Date(options.nowFn()) : new Date());

const cleanupExpiredNonces = async (db, now) => {
  try {
    await db.collection(NONCES_COLLECTION).deleteMany({ expiresAt: { $lte: now } });
  } catch {
    // Non-fatal cleanup.
  }
};

const verifySignedSessionRequest = async ({
  headers = {},
  method,
  routePath,
  intent = '',
  identifier = '',
  options = {},
}) => {
  const elig = checkRuntimeEligibility(options);
  if (!elig.ok) {
    return { ok: false, reason: elig.reason || 'disabled' };
  }

  const sessionId = String(headers[HEADER_SESSION] || '').trim().toLowerCase();
  const deviceId = String(headers[HEADER_DEVICE] || '').trim().toLowerCase();
  const timestampRaw = String(headers[HEADER_TIMESTAMP] || '').trim();
  const nonce = String(headers[HEADER_NONCE] || '').trim();
  const signature = String(headers[HEADER_SIGNATURE] || '').trim().toLowerCase();

  if (
    !HEX_32_RE.test(sessionId) ||
    !HEX_32_RE.test(deviceId) ||
    !/^\d{10,12}$/.test(timestampRaw) ||
    !NONCE_RE.test(nonce) ||
    !HEX_64_RE.test(signature)
  ) {
    return { ok: false, reason: 'malformed_headers' };
  }

  const now = getNow(options);
  const nowSec = Math.floor(now.getTime() / 1000);
  const tsSec = Number(timestampRaw);
  if (!Number.isSafeInteger(tsSec) || Math.abs(nowSec - tsSec) > MAX_CLOCK_SKEW_SECONDS) {
    return { ok: false, reason: 'timestamp_out_of_range' };
  }

  const session = await elig.db.collection(SESSIONS_COLLECTION).findOne({ _id: sessionId });
  if (!session) {
    return { ok: false, reason: 'session_not_found' };
  }
  if (session.revokedAt) {
    return { ok: false, reason: 'revoked' };
  }
  if (!session.expiresAt || new Date(session.expiresAt).getTime() <= now.getTime()) {
    return { ok: false, reason: 'expired' };
  }
  if (!timingSafeEqualString(session.deviceId, deviceId)) {
    return { ok: false, reason: 'device_mismatch' };
  }

  let sessionSecret = '';
  try {
    sessionSecret = decryptSessionSecret(session.secretEnc, elig.key);
  } catch {
    return { ok: false, reason: 'secret_decrypt_failed' };
  }
  if (!sessionSecret || sessionSecret.length < 32) {
    return { ok: false, reason: 'invalid_session_secret' };
  }

  const normalizedId = identifier ? normalizeIdentifier(identifier) : '';
  const expectedSig = signProof(sessionSecret, {
    method,
    routePath,
    timestamp: timestampRaw,
    nonce,
    deviceId,
    intent,
    identifier: normalizedId,
  });
  if (!timingSafeEqualString(signature, expectedSig)) {
    return { ok: false, reason: 'invalid_signature' };
  }

  // Atomic cross-replica replay protection via built-in MongoDB unique _id index.
  try {
    await elig.db.collection(NONCES_COLLECTION).insertOne({
      _id: hashNonceKey(sessionId, nonce),
      sessionId,
      expiresAt: new Date(now.getTime() + NONCE_TTL_MS),
    });
  } catch (err) {
    if (err?.code === 11000) {
      return { ok: false, reason: 'replayed' };
    }
    return { ok: false, reason: 'replay_store_error' };
  }

  if (Math.random() < 0.05) {
    cleanupExpiredNonces(elig.db, now).catch(() => {});
  }

  return {
    ok: true,
    elig,
    session,
    normalizedId,
    now,
  };
};

const authorizeOtpDisplay = async ({ headers, method, routePath, identifier, intent, otp, options = {} }) => {
  if (!/^\d{4,8}$/.test(String(otp || ''))) {
    return { authorized: false, reason: 'invalid_otp' };
  }
  const normalizedId = normalizeIdentifier(identifier);
  if (!normalizedId) {
    return { authorized: false, reason: 'invalid_identifier' };
  }

  const verified = await verifySignedSessionRequest({
    headers,
    method,
    routePath,
    intent,
    identifier: normalizedId,
    options,
  });
  if (!verified.ok) {
    return {
      authorized: false,
      reason: verified.reason,
      notice: 'Staging tester authorization unavailable or expired. Please re-enroll.',
    };
  }

  const serverAllowed = verified.elig.allowlist.has(normalizedId);
  const sessionAllowed =
    Array.isArray(verified.session.allowedIdentifiers) &&
    verified.session.allowedIdentifiers.includes(normalizedId);
  if (!serverAllowed || !sessionAllowed) {
    return {
      authorized: false,
      reason: 'identifier_not_allowed',
      notice: 'This number is not authorized for in-app staging OTP display.',
    };
  }

  return {
    authorized: true,
    otp: String(otp),
  };
};

const redeemEnrollmentCode = async ({ enrollmentCode, options = {} }) => {
  const elig = checkRuntimeEligibility(options);
  if (!elig.ok) {
    return { ok: false, status: elig.enabled ? 503 : 404, code: elig.enabled ? 'STAGING_OTP_MISCONFIGURED' : 'ROUTE_NOT_FOUND' };
  }
  if (typeof elig.db.collection(NONCES_COLLECTION).createIndex === 'function') {
    await ensureStagingOtpIndexes(options);
  }

  const trimmed = String(enrollmentCode || '').trim();
  if (!ENROLL_CODE_RE.test(trimmed)) {
    return { ok: false, status: 401, code: 'STAGING_ENROLL_INVALID' };
  }

  const now = getNow(options);
  const tokenHash = hashEnrollmentCode(trimmed, elig.key);
  const sessionId = crypto.randomBytes(16).toString('hex');
  const deviceId = crypto.randomBytes(16).toString('hex');

  const rawDoc = await elig.db.collection(TESTERS_COLLECTION).findOneAndUpdate(
    {
      tokenHash,
      status: 'pending',
      revokedAt: null,
      enrollExpiresAt: { $gt: now },
    },
    {
      $set: {
        status: 'redeemed',
        redeemedAt: now,
        sessionId,
        deviceId,
      },
    },
    { returnDocument: 'after' }
  );
  const enrollment = unwrapFindOneAndUpdateDoc(rawDoc);
  if (!enrollment) {
    return { ok: false, status: 401, code: 'STAGING_ENROLL_INVALID' };
  }

  const requestedIds = Array.isArray(enrollment.allowedIdentifiers) ? enrollment.allowedIdentifiers : [];
  const validIds = requestedIds
    .map((id) => normalizeIdentifier(id))
    .filter((id) => id && elig.allowlist.has(id));
  if (validIds.length === 0) {
    return { ok: false, status: 403, code: 'STAGING_IDENTIFIER_NOT_ALLOWLISTED' };
  }

  const ttlSecondsRaw = Number(enrollment.sessionTtlSeconds || DEFAULT_SESSION_HOURS * 3600);
  const sessionTtlSeconds = Math.max(60, Math.min(ttlSecondsRaw, MAX_SESSION_HOURS * 3600));
  const expiresAt = new Date(now.getTime() + sessionTtlSeconds * 1000);
  const sessionSecret = crypto.randomBytes(32).toString('base64url');
  const secretEnc = encryptSessionSecret(sessionSecret, elig.key);

  await elig.db.collection(SESSIONS_COLLECTION).insertOne({
    _id: sessionId,
    label: String(enrollment.label || 'qa-tester').slice(0, 64),
    deviceId,
    secretEnc,
    allowedIdentifiers: [...new Set(validIds)],
    createdAt: now,
    expiresAt,
    revokedAt: null,
  });

  return {
    ok: true,
    sessionId,
    deviceId,
    sessionSecret,
    allowedIdentifiers: [...new Set(validIds)],
    expiresAt: expiresAt.toISOString(),
    expiresInSeconds: sessionTtlSeconds,
  };
};

const getSessionStatus = async ({ headers, method = 'POST', routePath = '/auth/staging-otp/status', options = {} }) => {
  const elig = checkRuntimeEligibility(options);
  if (!elig.ok) {
    return { ok: false, status: elig.enabled ? 503 : 404, code: elig.enabled ? 'STAGING_OTP_MISCONFIGURED' : 'ROUTE_NOT_FOUND' };
  }
  const verified = await verifySignedSessionRequest({ headers, method, routePath, options });
  if (!verified.ok) {
    return { ok: false, status: 401, code: 'STAGING_TESTER_UNAUTHORIZED', reason: verified.reason };
  }
  const allowedIdentifiers = (verified.session.allowedIdentifiers || []).filter((id) => verified.elig.allowlist.has(id));
  const remainingSeconds = Math.max(0, Math.floor((new Date(verified.session.expiresAt).getTime() - verified.now.getTime()) / 1000));
  return {
    ok: true,
    active: true,
    allowedIdentifiers,
    expiresAt: new Date(verified.session.expiresAt).toISOString(),
    remainingSeconds,
  };
};

const revokeSessionByRequest = async ({ headers, method = 'POST', routePath = '/auth/staging-otp/logout', options = {} }) => {
  const elig = checkRuntimeEligibility(options);
  if (!elig.ok) {
    return { ok: false, status: elig.enabled ? 503 : 404, code: elig.enabled ? 'STAGING_OTP_MISCONFIGURED' : 'ROUTE_NOT_FOUND' };
  }
  const verified = await verifySignedSessionRequest({ headers, method, routePath, options });
  if (!verified.ok) {
    return { ok: false, status: 401, code: 'STAGING_TESTER_UNAUTHORIZED', reason: verified.reason };
  }
  await verified.elig.db.collection(SESSIONS_COLLECTION).updateOne(
    { _id: verified.session._id, revokedAt: null },
    { $set: { revokedAt: verified.now } }
  );
  return { ok: true, revoked: true };
};

// Root-CLI helper logic exported for automated tests and setup-staging-otp.sh.
const createEnrollmentRecord = async ({
  label,
  identifiers,
  sessionHours = DEFAULT_SESSION_HOURS,
  enrollMinutes = DEFAULT_ENROLL_MINUTES,
  options = {},
}) => {
  const elig = checkRuntimeEligibility(options);
  if (!elig.ok) {
    throw new Error(`Staging OTP display ineligible: ${elig.issues.join('; ') || elig.reason}`);
  }
  const cleanLabel = String(label || '').trim().slice(0, 64);
  if (!/^[A-Za-z0-9._-]{2,64}$/.test(cleanLabel)) {
    throw new Error('Label must be 2-64 chars using A-Z, a-z, 0-9, ., _, -');
  }
  const list = Array.isArray(identifiers) ? identifiers : String(identifiers || '').split(',');
  const normalizedIds = [];
  for (const raw of list) {
    if (!String(raw || '').trim()) continue;
    const id = normalizeIdentifier(raw);
    if (!id || !elig.allowlist.has(id)) {
      throw new Error('All enrollment identifiers must be exact entries in STAGING_OTP_ALLOWED_IDENTIFIERS');
    }
    normalizedIds.push(id);
  }
  if (normalizedIds.length === 0) {
    throw new Error('At least one allowlisted identifier is required');
  }
  const hours = Number(sessionHours);
  const mins = Number(enrollMinutes);
  if (!Number.isFinite(hours) || hours < 0.05 || hours > MAX_SESSION_HOURS) {
    throw new Error(`sessionHours must be between 0.05 and ${MAX_SESSION_HOURS}`);
  }
  if (!Number.isFinite(mins) || mins < 1 || mins > MAX_ENROLL_MINUTES) {
    throw new Error(`enrollMinutes must be between 1 and ${MAX_ENROLL_MINUTES}`);
  }

  const now = getNow(options);
  const enrollmentCode = `ie_stg_${crypto.randomBytes(32).toString('base64url')}`;
  const tokenHash = hashEnrollmentCode(enrollmentCode, elig.key);
  const enrollExpiresAt = new Date(now.getTime() + mins * 60_000);
  const sessionTtlSeconds = Math.round(hours * 3600);
  const cleanupAt = new Date(now.getTime() + Math.max(mins * 60, sessionTtlSeconds) * 1000);

  if (typeof elig.db.collection(TESTERS_COLLECTION).createIndex === 'function') {
    await ensureStagingOtpIndexes(options);
  }

  await elig.db.collection(TESTERS_COLLECTION).insertOne({
    label: cleanLabel,
    tokenHash,
    allowedIdentifiers: [...new Set(normalizedIds)],
    status: 'pending',
    sessionTtlSeconds,
    createdAt: now,
    enrollExpiresAt,
    cleanupAt,
    redeemedAt: null,
    revokedAt: null,
    sessionId: null,
    deviceId: null,
  });

  return {
    enrollmentCode,
    label: cleanLabel,
    allowedIdentifiers: [...new Set(normalizedIds)],
    enrollExpiresAt: enrollExpiresAt.toISOString(),
    sessionTtlSeconds,
  };
};

const revokeTesterByLabelOrSession = async ({ target, options = {} }) => {
  const elig = checkRuntimeEligibility(options);
  if (!elig.ok) {
    throw new Error(`Staging OTP display ineligible: ${elig.issues.join('; ') || elig.reason}`);
  }
  const clean = String(target || '').trim();
  if (!clean) throw new Error('target label or sessionId is required');
  const now = getNow(options);
  const testersRes = await elig.db.collection(TESTERS_COLLECTION).updateMany(
    { $or: [{ label: clean }, { sessionId: clean }], revokedAt: null },
    { $set: { revokedAt: now, status: 'revoked' } }
  );
  const sessionsRes = await elig.db.collection(SESSIONS_COLLECTION).updateMany(
    { $or: [{ label: clean }, { _id: clean }], revokedAt: null },
    { $set: { revokedAt: now } }
  );
  return {
    revokedEnrollments: testersRes?.modifiedCount ?? 0,
    revokedSessions: sessionsRes?.modifiedCount ?? 0,
  };
};

module.exports = {
  APPROVED_STAGING_WEBHOOK_URLS,
  TESTERS_COLLECTION,
  SESSIONS_COLLECTION,
  NONCES_COLLECTION,
  HEADER_SESSION,
  HEADER_DEVICE,
  HEADER_TIMESTAMP,
  HEADER_NONCE,
  HEADER_SIGNATURE,
  normalizeIdentifier,
  parseAllowedIdentifiers,
  parseAndValidateStagingMongoUri,
  validateDisplayKey,
  validateStagingDisplayEnv,
  checkRuntimeEligibility,
  hasStagingOtpHeaders,
  buildProofMessage,
  signProof,
  authorizeOtpDisplay,
  redeemEnrollmentCode,
  getSessionStatus,
  revokeSessionByRequest,
  ensureStagingOtpIndexes,
  createEnrollmentRecord,
  revokeTesterByLabelOrSession,
};
