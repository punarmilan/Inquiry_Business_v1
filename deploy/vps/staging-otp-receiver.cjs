#!/usr/bin/env node
/**
 * Isolated, staging-only in-memory OTP webhook receiver.
 *
 * Security model:
 * - Zero disk persistence (bounded Map in RAM, max 100 entries, read_only container FS).
 * - Dual-port separation:
 *     * INGEST_PORT (default 8455, internal Docker network ONLY, no host port):
 *         POST /webhook  -> Bearer OTP_WEBHOOK_SECRET + exact allowlist check
 *         GET  /health   -> minimal liveness payload (never exposes OTPs or phones)
 *     * ADMIN_PORT (default 9455, host loopback 127.0.0.1 ONLY, never proxied by Nginx):
 *         POST /admin/otp/retrieve -> Bearer STAGING_OTP_ADMIN_TOKEN (distinct) + allowlist + atomic one-time delete
 *         GET  /health             -> minimal liveness payload
 * - Hard fail-closed startup guards prevent running in production.
 * - Never logs OTPs, identifiers, Authorization headers, request bodies, or secrets.
 */
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');

const MAX_BODY_BYTES = 4096;
const MAX_STORE_ENTRIES = 100;
const HARD_MAX_TTL_SECONDS = 300;
const CLEANUP_INTERVAL_MS = 15_000;
const RATE_WINDOW_MS = 60_000;
const MAX_RATE_KEYS = 500;
const MIN_SECRET_LENGTH = 32;
const WEAK_SECRET_RE = /^(?:dev-|test-)|change[-_ ]?me|placeholder/i;
const PHONE_DIGITS_RE = /^\d{10}$/;
const PHONE_E164_IN_RE = /^\+91\d{10}$/;
const PHONE_E164_RE = /^\+[1-9]\d{7,14}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OTP_RE = /^\d{4,8}$/;

function readSecret({ value, filePath, envName }) {
  const fromValue = typeof value === 'string' ? value.trim() : '';
  if (fromValue) return fromValue;
  if (filePath) {
    try {
      return fs.readFileSync(filePath, 'utf8').trim();
    } catch {
      throw new Error(`Unable to read ${envName} file`);
    }
  }
  return '';
}

function normalizeIdentifier(raw) {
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
}

function parseAllowlist(raw) {
  const items = String(raw || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (items.length === 0) {
    throw new Error('STAGING_OTP_ALLOWED_IDENTIFIERS must list at least one explicit test phone or email');
  }
  const set = new Set();
  for (const item of items) {
    if (item.includes('*')) {
      throw new Error('Wildcards are forbidden in STAGING_OTP_ALLOWED_IDENTIFIERS');
    }
    const normalized = normalizeIdentifier(item);
    if (!normalized) {
      throw new Error('Invalid identifier format in STAGING_OTP_ALLOWED_IDENTIFIERS');
    }
    set.add(normalized);
  }
  return set;
}

function assertStagingConfig(envVars = process.env) {
  if (String(envVars.STAGING_OTP_RECEIVER_ENABLED || '').trim().toLowerCase() !== 'true') {
    throw new Error('STAGING_OTP_RECEIVER_ENABLED must be explicitly set to true');
  }
  if (String(envVars.APP_ENV || '').trim().toLowerCase() !== 'staging') {
    throw new Error('APP_ENV must be strictly "staging"');
  }
  for (const key of ['NODE_ENV', 'ENVIRONMENT', 'STAGE', 'VERCEL_ENV']) {
    if (String(envVars[key] || '').trim().toLowerCase() === 'production') {
      throw new Error(`Refusing to start staging OTP receiver when ${key}=production`);
    }
  }
  if (envVars.MONGO_URI || envVars.DATABASE_URL || envVars.ISOLATED_RESTORE_MONGO_URI) {
    throw new Error('Staging OTP receiver must not receive database connection variables');
  }
  if (String(envVars.DREAMZ_SMS_ENABLED || '').trim().toLowerCase() === 'true') {
    throw new Error('DREAMZ_SMS_ENABLED must not be true in staging OTP receiver');
  }
  if (/^rzp_live_/i.test(String(envVars.RAZORPAY_KEY_ID || '').trim())) {
    throw new Error('Live Razorpay key detected; refusing to start staging OTP receiver');
  }

  const webhookSecret = readSecret({
    value: envVars.OTP_WEBHOOK_SECRET,
    filePath: envVars.OTP_WEBHOOK_SECRET_FILE,
    envName: 'OTP_WEBHOOK_SECRET',
  });
  const adminToken = readSecret({
    value: envVars.STAGING_OTP_ADMIN_TOKEN,
    filePath: envVars.STAGING_OTP_ADMIN_TOKEN_FILE,
    envName: 'STAGING_OTP_ADMIN_TOKEN',
  });

  for (const [name, secret] of [
    ['OTP_WEBHOOK_SECRET', webhookSecret],
    ['STAGING_OTP_ADMIN_TOKEN', adminToken],
  ]) {
    if (!secret || secret.length < MIN_SECRET_LENGTH || WEAK_SECRET_RE.test(secret)) {
      throw new Error(`${name} must be a non-placeholder secret of at least ${MIN_SECRET_LENGTH} characters`);
    }
  }
  if (timingSafeEquals(webhookSecret, adminToken)) {
    throw new Error('STAGING_OTP_ADMIN_TOKEN and OTP_WEBHOOK_SECRET must be distinct');
  }

  const rawMaxTtl = envVars.STAGING_OTP_MAX_TTL_SECONDS;
  const parsedTtl = rawMaxTtl === undefined || String(rawMaxTtl).trim() === '' ? HARD_MAX_TTL_SECONDS : Number(rawMaxTtl);
  if (!Number.isInteger(parsedTtl) || parsedTtl < 10 || parsedTtl > HARD_MAX_TTL_SECONDS) {
    throw new Error(`STAGING_OTP_MAX_TTL_SECONDS must be an integer between 10 and ${HARD_MAX_TTL_SECONDS}`);
  }

  const allowedIdentifiers = parseAllowlist(
    readSecret({
      value: envVars.STAGING_OTP_ALLOWED_IDENTIFIERS,
      filePath: envVars.STAGING_OTP_ALLOWED_IDENTIFIERS_FILE,
      envName: 'STAGING_OTP_ALLOWED_IDENTIFIERS',
    })
  );

  const ingestPort = Number(envVars.STAGING_OTP_INGEST_PORT || 8455);
  const adminPort = Number(envVars.STAGING_OTP_ADMIN_PORT || 9455);
  if (!Number.isInteger(ingestPort) || ingestPort < 1 || ingestPort > 65535 ||
      !Number.isInteger(adminPort) || adminPort < 1 || adminPort > 65535 ||
      ingestPort === adminPort) {
    throw new Error('Invalid or colliding ingest/admin ports');
  }

  const ingestHost = String(envVars.STAGING_OTP_INGEST_HOST || '0.0.0.0').trim();
  const adminHost = String(envVars.STAGING_OTP_ADMIN_HOST || '127.0.0.1').trim();
  if (!['127.0.0.1', '::1'].includes(adminHost)) {
    throw new Error('STAGING_OTP_ADMIN_HOST must be strictly loopback (127.0.0.1 or ::1)');
  }

  return {
    webhookSecret,
    adminToken,
    maxTtlSeconds: parsedTtl,
    allowedIdentifiers,
    ingestPort,
    adminPort,
    ingestHost,
    adminHost,
  };
}

function timingSafeEquals(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  const maxLen = Math.max(bufA.length, bufB.length, 1);
  const padA = Buffer.alloc(maxLen);
  const padB = Buffer.alloc(maxLen);
  bufA.copy(padA);
  bufB.copy(padB);
  const equal = crypto.timingSafeEqual(padA, padB);
  return equal && bufA.length === bufB.length && bufA.length > 0;
}

function verifyBearer(authHeader, expectedSecret) {
  if (typeof authHeader !== 'string') return false;
  const parts = authHeader.trim().split(/\s+/);
  if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer') return false;
  return timingSafeEquals(parts[1], expectedSecret);
}

class SlidingWindowLimiter {
  constructor(maxHits, windowMs = RATE_WINDOW_MS) {
    this.maxHits = maxHits;
    this.windowMs = windowMs;
    this.buckets = new Map();
  }

  check(key, now = Date.now()) {
    if (this.buckets.size > MAX_RATE_KEYS) {
      const cutoff = now - this.windowMs;
      for (const [k, stamps] of this.buckets) {
        const kept = stamps.filter((t) => t > cutoff);
        if (kept.length === 0) this.buckets.delete(k);
        else this.buckets.set(k, kept);
      }
      if (this.buckets.size > MAX_RATE_KEYS) {
        return { allowed: false, retryAfterSeconds: Math.ceil(this.windowMs / 1000) };
      }
    }
    const cutoff = now - this.windowMs;
    const prev = this.buckets.get(key) || [];
    const active = prev.filter((t) => t > cutoff);
    if (active.length >= this.maxHits) {
      const retryAfterSeconds = Math.max(1, Math.ceil((active[0] + this.windowMs - now) / 1000));
      this.buckets.set(key, active);
      return { allowed: false, retryAfterSeconds };
    }
    active.push(now);
    this.buckets.set(key, active);
    return { allowed: true, retryAfterSeconds: 0 };
  }
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    Pragma: 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let total = 0;
    let settled = false;
    const chunks = [];
    req.on('data', (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        settled = true;
        req.pause();
        reject(Object.assign(new Error('Body too large'), { status: 413, code: 'PAYLOAD_TOO_LARGE' }));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      if (total === 0) {
        reject(Object.assign(new Error('Empty body'), { status: 400, code: 'INVALID_JSON' }));
        return;
      }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('Not an object');
        }
        resolve(parsed);
      } catch {
        reject(Object.assign(new Error('Invalid JSON'), { status: 400, code: 'INVALID_JSON' }));
      }
    });
    req.on('error', () => {
      if (settled) return;
      settled = true;
      reject(Object.assign(new Error('Read error'), { status: 400, code: 'READ_ERROR' }));
    });
  });
}

function createReceiver(config, options = {}) {
  const nowFn = options.nowFn || (() => Date.now());
  const log = options.log || ((event) => {
    process.stdout.write(`${JSON.stringify({ ts: new Date(nowFn()).toISOString(), service: 'staging-otp-receiver', event })}\n`);
  });

  const store = new Map();
  const ingestGlobalLimiter = new SlidingWindowLimiter(options.ingestGlobalLimit || 30);
  const ingestIdLimiter = new SlidingWindowLimiter(options.ingestIdLimit || 10);
  const ingestAuthFailLimiter = new SlidingWindowLimiter(options.authFailLimit || 20);
  const adminGlobalLimiter = new SlidingWindowLimiter(options.adminGlobalLimit || 20);
  const adminAuthFailLimiter = new SlidingWindowLimiter(options.adminAuthFailLimit || 10);

  function purgeExpired(now = nowFn()) {
    let purged = 0;
    for (const [key, entry] of store) {
      if (entry.expiresAtMs <= now) {
        store.delete(key);
        purged += 1;
      }
    }
    return purged;
  }

  function clientKey(req) {
    return String(req.headers['x-real-ip'] || req.socket?.remoteAddress || 'unknown').slice(0, 64);
  }

  const cleanupTimer = setInterval(() => {
    const purged = purgeExpired();
    if (purged > 0) log('expired_purged');
  }, options.cleanupIntervalMs || CLEANUP_INTERVAL_MS);
  if (typeof cleanupTimer.unref === 'function') cleanupTimer.unref();

  const ingestServer = http.createServer(async (req, res) => {
    const path = String(req.url || '').split('?')[0];
    if (req.method === 'GET' && path === '/health') {
      purgeExpired();
      return sendJson(res, 200, { status: 'ok', service: 'staging-otp-receiver', activeCount: store.size });
    }
    if (req.method !== 'POST' || path !== '/webhook') {
      return sendJson(res, 404, { ok: false, error: 'NOT_FOUND' });
    }

    const now = nowFn();
    const globalCheck = ingestGlobalLimiter.check('global', now);
    if (!globalCheck.allowed) {
      log('ingest_rate_limited');
      return sendJson(res, 429, { ok: false, error: 'RATE_LIMITED' }, { 'Retry-After': String(globalCheck.retryAfterSeconds) });
    }

    if (!verifyBearer(req.headers.authorization, config.webhookSecret)) {
      const failCheck = ingestAuthFailLimiter.check(clientKey(req), now);
      log('ingest_auth_denied');
      if (!failCheck.allowed) {
        return sendJson(res, 429, { ok: false, error: 'RATE_LIMITED' }, { 'Retry-After': String(failCheck.retryAfterSeconds) });
      }
      return sendJson(res, 401, { ok: false, error: 'UNAUTHORIZED' });
    }

    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      const headers = err.status === 413 ? { Connection: 'close' } : {};
      return sendJson(res, err.status || 400, { ok: false, error: err.code || 'INVALID_BODY' }, headers);
    }

    const channel = String(body.channel || '').trim().toLowerCase();
    const identifier = normalizeIdentifier(body.identifier);
    const otp = String(body.otp || '').trim();
    const expiresMinutesRaw = Number(body.expiresMinutes);
    if (!['phone', 'email'].includes(channel) || !identifier || !OTP_RE.test(otp)) {
      return sendJson(res, 422, { ok: false, error: 'INVALID_OTP_PAYLOAD' });
    }
    if (!config.allowedIdentifiers.has(identifier)) {
      log('ingest_recipient_denied');
      return sendJson(res, 403, { ok: false, error: 'RECIPIENT_NOT_ALLOWLISTED' });
    }

    const idCheck = ingestIdLimiter.check(identifier, now);
    if (!idCheck.allowed) {
      log('ingest_identifier_rate_limited');
      return sendJson(res, 429, { ok: false, error: 'RATE_LIMITED' }, { 'Retry-After': String(idCheck.retryAfterSeconds) });
    }

    purgeExpired(now);
    if (!store.has(identifier) && store.size >= MAX_STORE_ENTRIES) {
      log('store_full');
      return sendJson(res, 503, { ok: false, error: 'STORE_FULL' });
    }

    const requestedSeconds = Number.isFinite(expiresMinutesRaw) && expiresMinutesRaw > 0
      ? Math.round(expiresMinutesRaw * 60)
      : config.maxTtlSeconds;
    const ttlSeconds = Math.max(10, Math.min(requestedSeconds, config.maxTtlSeconds));
    const expiresAtMs = now + ttlSeconds * 1000;

    store.set(identifier, {
      channel,
      identifier,
      otp,
      storedAtMs: now,
      expiresAtMs,
    });
    log('otp_stored');
    return sendJson(res, 200, { ok: true, stored: true, ttlSeconds });
  });

  const adminServer = http.createServer(async (req, res) => {
    const path = String(req.url || '').split('?')[0];
    if (req.method === 'GET' && path === '/health') {
      purgeExpired();
      return sendJson(res, 200, { status: 'ok', service: 'staging-otp-receiver' });
    }
    if (req.method !== 'POST' || path !== '/admin/otp/retrieve') {
      return sendJson(res, 404, { ok: false, error: 'NOT_FOUND' });
    }

    const now = nowFn();
    if (!verifyBearer(req.headers.authorization, config.adminToken)) {
      const failCheck = adminAuthFailLimiter.check(clientKey(req), now);
      log('admin_auth_denied');
      if (!failCheck.allowed) {
        return sendJson(res, 429, { ok: false, error: 'RATE_LIMITED' }, { 'Retry-After': String(failCheck.retryAfterSeconds) });
      }
      return sendJson(res, 401, { ok: false, error: 'UNAUTHORIZED' });
    }

    const globalCheck = adminGlobalLimiter.check('global', now);
    if (!globalCheck.allowed) {
      log('admin_rate_limited');
      return sendJson(res, 429, { ok: false, error: 'RATE_LIMITED' }, { 'Retry-After': String(globalCheck.retryAfterSeconds) });
    }

    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      const headers = err.status === 413 ? { Connection: 'close' } : {};
      return sendJson(res, err.status || 400, { ok: false, error: err.code || 'INVALID_BODY' }, headers);
    }

    const identifier = normalizeIdentifier(body.identifier);
    if (!identifier) {
      return sendJson(res, 422, { ok: false, error: 'INVALID_IDENTIFIER' });
    }
    if (!config.allowedIdentifiers.has(identifier)) {
      log('admin_recipient_denied');
      return sendJson(res, 403, { ok: false, error: 'RECIPIENT_NOT_ALLOWLISTED' });
    }

    purgeExpired(now);
    const entry = store.get(identifier);
    if (!entry || entry.expiresAtMs <= now) {
      if (entry) store.delete(identifier);
      log('otp_not_found');
      return sendJson(res, 404, { ok: false, error: 'OTP_NOT_FOUND_OR_CONSUMED' });
    }

    // One-time retrieval: delete synchronously before responding.
    store.delete(identifier);
    log('otp_retrieved_once');
    return sendJson(res, 200, {
      ok: true,
      channel: entry.channel,
      identifier: entry.identifier,
      otp: entry.otp,
      storedAt: new Date(entry.storedAtMs).toISOString(),
      expiresAt: new Date(entry.expiresAtMs).toISOString(),
      retrievedAt: new Date(now).toISOString(),
    });
  });

  function start() {
    return Promise.all([
      new Promise((resolve, reject) => {
        ingestServer.once('error', reject);
        ingestServer.listen(config.ingestPort, config.ingestHost, resolve);
      }),
      new Promise((resolve, reject) => {
        adminServer.once('error', reject);
        adminServer.listen(config.adminPort, config.adminHost, resolve);
      }),
    ]);
  }

  function close() {
    clearInterval(cleanupTimer);
    store.clear();
    return Promise.all([
      new Promise((resolve) => ingestServer.close(() => resolve())),
      new Promise((resolve) => adminServer.close(() => resolve())),
    ]);
  }

  return { ingestServer, adminServer, start, close, purgeExpired, size: () => store.size };
}

if (require.main === module) {
  let config;
  try {
    config = assertStagingConfig(process.env);
  } catch (err) {
    process.stderr.write(`REFUSED_TO_START: ${err.message}\n`);
    process.exit(1);
  }
  const receiver = createReceiver(config);
  receiver.start().then(() => {
    process.stdout.write(
      `${JSON.stringify({
        ts: new Date().toISOString(),
        service: 'staging-otp-receiver',
        event: 'started',
        ingestPort: config.ingestPort,
        adminPort: config.adminPort,
        maxTtlSeconds: config.maxTtlSeconds,
        allowlistCount: config.allowedIdentifiers.size,
      })}\n`
    );
  }).catch((err) => {
    process.stderr.write(`LISTEN_FAILED: ${err.message}\n`);
    process.exit(1);
  });

  const shutdown = () => {
    receiver.close().finally(() => process.exit(0));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

module.exports = {
  assertStagingConfig,
  createReceiver,
  normalizeIdentifier,
  parseAllowlist,
  verifyBearer,
  HARD_MAX_TTL_SECONDS,
};
