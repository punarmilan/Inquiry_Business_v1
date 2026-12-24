const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../../.env.local') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const parseBoolean = (raw, fallback = false) => {
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  return String(raw).trim().toLowerCase() === 'true';
};

const DEFAULT_DREAMZ_MESSAGE_TEMPLATE =
  '<#> Dear User, Inquiry Business registration verification code is {otp}. Valid for 5 minutes. Do not share. {app_hash}';

const APP_HASH_PATTERN = /^[A-Za-z0-9+/]{11}$/;

const validateDreamzEnv = (envVars = process.env) => {
  const issues = [];
  const enabled = parseBoolean(envVars.DREAMZ_SMS_ENABLED, false);
  if (!enabled) issues.push('DREAMZ_SMS_ENABLED must be true');

  const rawUrl = String(envVars.DREAMZ_SMS_URL || '').trim();
  if (!rawUrl) {
    issues.push('DREAMZ_SMS_URL is required');
  } else {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'https:') {
        issues.push('DREAMZ_SMS_URL must use https://');
      }
      if (parsed.username || parsed.password) {
        issues.push('DREAMZ_SMS_URL must not embed credentials');
      }
    } catch {
      issues.push('DREAMZ_SMS_URL must be a valid URL');
    }
  }

  const apiKey = String(envVars.DREAMZ_SMS_APIKEY || '').trim();
  const username = String(envVars.DREAMZ_SMS_USERNAME || '').trim();
  const password = String(envVars.DREAMZ_SMS_PASSWORD || '').trim();
  if (!apiKey && !(username && password)) {
    issues.push('DREAMZ_SMS_APIKEY or both DREAMZ_SMS_USERNAME and DREAMZ_SMS_PASSWORD are required');
  }

  if (!String(envVars.DREAMZ_SMS_PEID || '').trim()) issues.push('DREAMZ_SMS_PEID is required');
  if (!String(envVars.DREAMZ_SMS_SENDER_ID || '').trim()) issues.push('DREAMZ_SMS_SENDER_ID is required');
  if (!String(envVars.DREAMZ_SMS_TEMPLATE_ID || '').trim()) issues.push('DREAMZ_SMS_TEMPLATE_ID is required');

  const resType = String(envVars.DREAMZ_SMS_RESTYPE || 'json').trim().toLowerCase();
  if (!['json', 'text'].includes(resType)) {
    issues.push('DREAMZ_SMS_RESTYPE must be json or text');
  }

  const msgTemplate = String(envVars.DREAMZ_SMS_MESSAGE_TEMPLATE || DEFAULT_DREAMZ_MESSAGE_TEMPLATE).trim();
  if (!msgTemplate.includes('{otp}')) {
    issues.push('DREAMZ_SMS_MESSAGE_TEMPLATE must include {otp}');
  }

  const appHash = String(envVars.DREAMZ_SMS_APP_HASH || '').trim();
  if (appHash && !APP_HASH_PATTERN.test(appHash)) {
    issues.push('DREAMZ_SMS_APP_HASH must be an 11-character base64 SMS Retriever hash');
  }

  return { ok: issues.length === 0, issues };
};

const toNumber = (value, fallback) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const parseBoundedInt = (raw, name, fallback, min, max) => {
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  const trimmed = String(raw).trim();
  if (!/^-?\d+$/.test(trimmed)) {
    throw new Error(`Invalid ${name}: expected integer between ${min} and ${max}`);
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`Invalid ${name}: must be between ${min} and ${max}`);
  }
  return parsed;
};

const parseMongoPoolConfig = (envVars, { defaultMaxPoolSize, defaultMinPoolSize }) => {
  const maxPoolSize = parseBoundedInt(envVars.MONGO_MAX_POOL_SIZE, 'MONGO_MAX_POOL_SIZE', defaultMaxPoolSize, 1, 500);
  const rawMin = envVars.MONGO_MIN_POOL_SIZE;
  const minPoolSize =
    rawMin === undefined || rawMin === null || String(rawMin).trim() === ''
      ? Math.min(defaultMinPoolSize, maxPoolSize)
      : parseBoundedInt(rawMin, 'MONGO_MIN_POOL_SIZE', defaultMinPoolSize, 0, 500);
  if (minPoolSize > maxPoolSize) {
    throw new Error(`Invalid MONGO_MIN_POOL_SIZE: cannot exceed MONGO_MAX_POOL_SIZE (${maxPoolSize})`);
  }
  const maxConnecting = parseBoundedInt(envVars.MONGO_MAX_CONNECTING, 'MONGO_MAX_CONNECTING', 2, 1, 50);
  const rawIdle = envVars.MONGO_MAX_IDLE_TIME_MS;
  const maxIdleTimeMS =
    rawIdle === undefined || rawIdle === null || String(rawIdle).trim() === ''
      ? 60000
      : parseBoundedInt(rawIdle, 'MONGO_MAX_IDLE_TIME_MS', 60000, 0, 3600000);
  if (maxIdleTimeMS > 0 && maxIdleTimeMS < 1000) {
    throw new Error('Invalid MONGO_MAX_IDLE_TIME_MS: must be 0 or between 1000 and 3600000');
  }
  const waitQueueTimeoutMS = parseBoundedInt(envVars.MONGO_WAIT_QUEUE_TIMEOUT_MS, 'MONGO_WAIT_QUEUE_TIMEOUT_MS', 5000, 100, 60000);
  const connectTimeoutMS = parseBoundedInt(envVars.MONGO_CONNECT_TIMEOUT_MS, 'MONGO_CONNECT_TIMEOUT_MS', 10000, 500, 60000);
  const serverSelectionTimeoutMS = parseBoundedInt(envVars.MONGO_SERVER_SELECTION_TIMEOUT_MS, 'MONGO_SERVER_SELECTION_TIMEOUT_MS', 5000, 500, 60000);
  const socketTimeoutMS = parseBoundedInt(envVars.MONGO_SOCKET_TIMEOUT_MS, 'MONGO_SOCKET_TIMEOUT_MS', 45000, 1000, 300000);
  return {
    maxPoolSize,
    minPoolSize,
    maxConnecting,
    maxIdleTimeMS,
    waitQueueTimeoutMS,
    connectTimeoutMS,
    serverSelectionTimeoutMS,
    socketTimeoutMS,
  };
};

const mongoPool = parseMongoPoolConfig(process.env, { defaultMaxPoolSize: 30, defaultMinPoolSize: 5 });
const shutdownTimeoutMs = parseBoundedInt(process.env.SHUTDOWN_TIMEOUT_MS, 'SHUTDOWN_TIMEOUT_MS', 10000, 500, 120000);
const healthCheckTimeoutMs = parseBoundedInt(process.env.HEALTH_CHECK_TIMEOUT_MS, 'HEALTH_CHECK_TIMEOUT_MS', 2000, 200, 15000);

/**
 * Express needs to know how many reverse proxies sit in front of it to recover
 * the real client IP from X-Forwarded-For — get this wrong and every request
 * looks like it came from the proxy, collapsing all rate limiting into one
 * shared bucket. Deployments differ (Caddy alone, Caddy behind Cloudflare, ...),
 * so this is tunable without a code change. Accepts a hop count, a boolean, or
 * an Express trust-proxy string such as "loopback".
 */
const toTrustProxy = (value, fallback) => {
  if (value === undefined || value === '') return fallback;
  if (value === 'true') return true;
  if (value === 'false') return false;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : value;
};

/**
 * Testing bypass for repeated manual QA. Active ONLY outside production, so
 * an accidentally-set variable can never weaken production rate limiting.
 */
const isRateLimitDisabled = (nodeEnv, flag) => nodeEnv !== 'production' && flag === 'true';

const nodeEnv = process.env.NODE_ENV || 'development';

if (nodeEnv === 'production') {
  for (const name of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'OTP_PEPPER']) {
    const value = process.env[name]?.trim();
    if (!value || value.length < 32 || /^(?:dev-|test-)|change[-_ ]?me|placeholder/i.test(value)) {
      throw new Error(`Production requires a non-development ${name} of at least 32 characters`);
    }
  }
  if (process.env.JWT_ACCESS_SECRET === process.env.JWT_REFRESH_SECRET) {
    throw new Error('Production access and refresh signing secrets must be distinct');
  }
  if (String(process.env.TRUST_PROXY || '').trim().toLowerCase() === 'true') {
    throw new Error('Production must not use TRUST_PROXY=true; configure exact proxy hops or subnets');
  }
}

module.exports = {
  nodeEnv,
  port: toNumber(process.env.PORT, 5000),
  mongoUri: process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/inquiryexperts',
  jwtAccessSecret: process.env.JWT_ACCESS_SECRET || 'dev-access-secret-change-me',
  jwtRefreshSecret: process.env.JWT_REFRESH_SECRET || 'dev-refresh-secret-change-me',
  jwtAccessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
  jwtRefreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '30d',
  bcryptSaltRounds: toNumber(process.env.BCRYPT_SALT_ROUNDS, 10),
  otpExpiresMinutes: toNumber(process.env.OTP_EXPIRES_MINUTES, 5),
  otpMaxAttempts: toNumber(process.env.OTP_MAX_ATTEMPTS, 5),
  otpResendCooldownSeconds: parseBoundedInt(process.env.OTP_RESEND_COOLDOWN_SECONDS, 'OTP_RESEND_COOLDOWN_SECONDS', 30, 0, 3600),
  otpPepper: process.env.OTP_PEPPER || 'dev-otp-pepper-change-me',
  otpDeliveryProvider: process.env.OTP_DELIVERY_PROVIDER?.trim().toLowerCase() || '',
  otpDevResponseEnabled: parseBoolean(process.env.OTP_DEV_RESPONSE_ENABLED, false),
  msg91AuthKey: process.env.MSG91_AUTH_KEY?.trim() || '',
  msg91TemplateId: process.env.MSG91_TEMPLATE_ID?.trim() || '',
  twilioAccountSid: process.env.TWILIO_ACCOUNT_SID?.trim() || '',
  twilioAuthToken: process.env.TWILIO_AUTH_TOKEN?.trim() || '',
  twilioFrom: process.env.TWILIO_FROM?.trim() || '',
  otpWebhookUrl: process.env.OTP_WEBHOOK_URL?.trim() || '',
  otpWebhookSecret: process.env.OTP_WEBHOOK_SECRET?.trim() || '',
  appEnv: process.env.APP_ENV?.trim().toLowerCase() || '',
  stagingOtpDisplayEnabled: parseBoolean(process.env.STAGING_OTP_DISPLAY_ENABLED, false),
  stagingOtpDisplayKey: process.env.STAGING_OTP_DISPLAY_KEY?.trim() || '',
  stagingOtpAllowedIdentifiers: process.env.STAGING_OTP_ALLOWED_IDENTIFIERS?.trim() || '',
  dreamzSmsEnabled: parseBoolean(process.env.DREAMZ_SMS_ENABLED, false),
  dreamzSmsUrl: process.env.DREAMZ_SMS_URL?.trim() || '',
  dreamzSmsUsername: process.env.DREAMZ_SMS_USERNAME?.trim() || '',
  dreamzSmsPassword: process.env.DREAMZ_SMS_PASSWORD?.trim() || '',
  dreamzSmsApiKey: process.env.DREAMZ_SMS_APIKEY?.trim() || '',
  dreamzSmsPeid: process.env.DREAMZ_SMS_PEID?.trim() || '',
  dreamzSmsSenderId: process.env.DREAMZ_SMS_SENDER_ID?.trim() || '',
  dreamzSmsTemplateId: process.env.DREAMZ_SMS_TEMPLATE_ID?.trim() || '',
  dreamzSmsResType: process.env.DREAMZ_SMS_RESTYPE?.trim().toLowerCase() || 'json',
  dreamzSmsMessageTemplate: process.env.DREAMZ_SMS_MESSAGE_TEMPLATE?.trim() || DEFAULT_DREAMZ_MESSAGE_TEMPLATE,
  dreamzSmsAppHash: process.env.DREAMZ_SMS_APP_HASH?.trim() || '',
  corsOrigin: nodeEnv === 'production' ? (process.env.CORS_ORIGIN || '') : (process.env.CORS_ORIGIN || '*'),
  trustProxy: toTrustProxy(process.env.TRUST_PROXY, 1),
  rateLimitWindowMs: toNumber(process.env.RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
  rateLimitMax: toNumber(process.env.RATE_LIMIT_MAX, 100),
  rateLimitDisabled: isRateLimitDisabled(nodeEnv, process.env.DISABLE_RATE_LIMIT),
  loginRateLimitWindowMs: toNumber(process.env.LOGIN_RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
  loginRateLimitMax: toNumber(process.env.LOGIN_RATE_LIMIT_MAX, 10),
  otpRateLimitWindowMs: toNumber(process.env.OTP_RATE_LIMIT_WINDOW_MS, 10 * 60 * 1000),
  otpRateLimitMax: toNumber(process.env.OTP_RATE_LIMIT_MAX, 10),
  oauthRateLimitWindowMs: toNumber(process.env.OAUTH_RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
  oauthRateLimitMax: toNumber(process.env.OAUTH_RATE_LIMIT_MAX, 15),
  refreshRateLimitWindowMs: toNumber(process.env.REFRESH_RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
  refreshRateLimitMax: toNumber(process.env.REFRESH_RATE_LIMIT_MAX, 30),
  publicReadRateLimitWindowMs: toNumber(process.env.PUBLIC_READ_RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
  publicReadRateLimitMax: toNumber(process.env.PUBLIC_READ_RATE_LIMIT_MAX, 180),
  searchRateLimitWindowMs: toNumber(process.env.SEARCH_RATE_LIMIT_WINDOW_MS, 60 * 1000),
  searchRateLimitMax: toNumber(process.env.SEARCH_RATE_LIMIT_MAX, 60),
  runtimeRateLimitWindowMs: toNumber(process.env.RUNTIME_RATE_LIMIT_WINDOW_MS, 5 * 60 * 1000),
  runtimeRateLimitMax: toNumber(process.env.RUNTIME_RATE_LIMIT_MAX, 120),
  writePostRateLimitWindowMs: toNumber(process.env.WRITE_POST_RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
  writePostRateLimitMax: toNumber(process.env.WRITE_POST_RATE_LIMIT_MAX, 30),
  mediaUploadRateLimitWindowMs: toNumber(process.env.MEDIA_UPLOAD_RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
  mediaUploadRateLimitMax: toNumber(process.env.MEDIA_UPLOAD_RATE_LIMIT_MAX, 20),
  financialRateLimitWindowMs: toNumber(process.env.FINANCIAL_RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
  financialRateLimitMax: toNumber(process.env.FINANCIAL_RATE_LIMIT_MAX, 20),
  burstMaxInFlight: parseBoundedInt(process.env.BURST_MAX_INFLIGHT, 'BURST_MAX_INFLIGHT', 300, 0, 5000),
  burstEventLoopMaxMs: parseBoundedInt(process.env.BURST_EVENT_LOOP_MAX_MS, 'BURST_EVENT_LOOP_MAX_MS', 0, 0, 5000),
  platformCommissionRate: Number(process.env.PLATFORM_COMMISSION_RATE) || 0.1,
  ollamaBaseUrl: process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434',
  ollamaModel: process.env.OLLAMA_MODEL || 'llama3.2:3b',
  googleMapsServerApiKey: process.env.GOOGLE_MAPS_SERVER_API_KEY || '',
  googleWebClientId: process.env.GOOGLE_WEB_CLIENT_ID || '',
  facebookAppId: process.env.FACEBOOK_APP_ID || '',
  facebookAppSecret: process.env.FACEBOOK_APP_SECRET || '',
  // Image storage. Same account/variables the website backend already uses.
  cloudinaryCloudName: process.env.CLOUDINARY_CLOUD_NAME?.trim() || '',
  cloudinaryApiKey: process.env.CLOUDINARY_API_KEY?.trim() || '',
  cloudinaryApiSecret: process.env.CLOUDINARY_API_SECRET?.trim() || '',
  // Online payment gateway flag (default false = offline inquiry workflow for plans & offers).
  // When false, Razorpay credentials are optional and paid plan online checkout is blocked.
  onlinePaymentsEnabled: parseBoolean(process.env.ONLINE_PAYMENTS_ENABLED, false),
  // Plan + service payments. The key id is public (sent to checkout); the secret never leaves the server.
  razorpayKeyId: process.env.RAZORPAY_KEY_ID?.trim() || '',
  razorpayKeySecret: process.env.RAZORPAY_KEY_SECRET?.trim() || '',
  // Signs the Razorpay webhook body (Dashboard-issued, separate from the API key secret).
  razorpayWebhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET?.trim() || '',
  mongoPool,
  shutdownTimeoutMs,
  healthCheckTimeoutMs,
};

const hasRedisPassword = (urlValue, passwordValue) => {
  if (String(passwordValue || '').trim().length > 0) return true;
  if (!urlValue) return false;
  try {
    return Boolean(new URL(urlValue).password);
  } catch {
    return false;
  }
};

const assertProductionReadiness = (envVars = process.env) => {
  if ((envVars.NODE_ENV || 'development') !== 'production') return;

  for (const name of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'OTP_PEPPER']) {
    const value = envVars[name]?.trim();
    if (!value || value.length < 32 || /^(?:dev-|test-)|change[-_ ]?me|placeholder/i.test(value)) {
      throw new Error(`Production requires a non-development ${name} of at least 32 characters`);
    }
  }
  if (envVars.JWT_ACCESS_SECRET === envVars.JWT_REFRESH_SECRET) {
    throw new Error('Production access and refresh signing secrets must be distinct');
  }
  if (String(envVars.TRUST_PROXY || '').trim().toLowerCase() === 'true') {
    throw new Error('Production must not use TRUST_PROXY=true; configure exact proxy hops or subnets');
  }

  const mongoUri = envVars.MONGO_URI?.trim();
  if (!mongoUri || /hospital123/i.test(mongoUri)) {
    throw new Error('Production requires a secure MONGO_URI');
  }

  const corsOrigins = String(envVars.CORS_ORIGIN || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  if (corsOrigins.length === 0 || corsOrigins.includes('*')) {
    throw new Error('Production requires an explicit CORS_ORIGIN allowlist without wildcard (*)');
  }

  if (String(envVars.REDIS_ENABLED || '').trim().toLowerCase() !== 'true') {
    throw new Error('Production requires REDIS_ENABLED=true');
  }
  if (String(envVars.RATE_LIMIT_REDIS_ENABLED || 'true').trim().toLowerCase() !== 'true') {
    throw new Error('Production requires RATE_LIMIT_REDIS_ENABLED=true');
  }
  if (!hasRedisPassword(envVars.REDIS_URL, envVars.REDIS_PASSWORD)) {
    throw new Error('Production requires Redis authentication (REDIS_PASSWORD or REDIS_URL credentials)');
  }

  const onlinePaymentsEnabled = parseBoolean(envVars.ONLINE_PAYMENTS_ENABLED, false);
  if (onlinePaymentsEnabled) {
    for (const key of ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET']) {
      if (!envVars[key]?.trim()) {
        throw new Error(`Production requires ${key} when ONLINE_PAYMENTS_ENABLED=true`);
      }
    }
  }

  if (parseBoolean(envVars.OTP_DEV_RESPONSE_ENABLED, false)) {
    throw new Error('Production must not enable OTP_DEV_RESPONSE_ENABLED');
  }

  // Staging in-app OTP display must NEVER be enabled or keyed in production.
  const stagingOtpAuthService = require('../services/stagingOtpAuthService');
  const stagingDisplayRequested = parseBoolean(envVars.STAGING_OTP_DISPLAY_ENABLED, false);
  const stagingDisplayKeyPresent = String(envVars.STAGING_OTP_DISPLAY_KEY || '').trim().length > 0;
  const appEnv = String(envVars.APP_ENV || '').trim().toLowerCase();
  if (stagingDisplayRequested) {
    if (appEnv === 'production') {
      throw new Error('Production must not enable STAGING_OTP_DISPLAY_ENABLED');
    }
    const stagingValidation = stagingOtpAuthService.validateStagingDisplayEnv(envVars);
    if (!stagingValidation.ok) {
      throw new Error(`Invalid STAGING_OTP_DISPLAY_ENABLED configuration: ${stagingValidation.issues.join('; ')}`);
    }
  } else if (stagingDisplayKeyPresent && appEnv !== 'staging') {
    throw new Error('Production must not configure STAGING_OTP_DISPLAY_KEY');
  }

  const otpProvider = String(envVars.OTP_DELIVERY_PROVIDER || '').trim().toLowerCase();
  const dreamzValidation = otpProvider === 'dreamz' ? validateDreamzEnv(envVars) : { ok: false, issues: [] };
  const otpValid =
    (otpProvider === 'msg91' && envVars.MSG91_AUTH_KEY?.trim() && envVars.MSG91_TEMPLATE_ID?.trim()) ||
    (otpProvider === 'twilio' && envVars.TWILIO_ACCOUNT_SID?.trim() && envVars.TWILIO_AUTH_TOKEN?.trim() && envVars.TWILIO_FROM?.trim()) ||
    (otpProvider === 'webhook' && /^https:\/\//i.test(String(envVars.OTP_WEBHOOK_URL || '').trim())) ||
    (otpProvider === 'dreamz' && dreamzValidation.ok);
  if (!otpValid) {
    const detail = otpProvider === 'dreamz' && dreamzValidation.issues.length ? `: ${dreamzValidation.issues.join('; ')}` : '';
    throw new Error(`Production requires a configured OTP_DELIVERY_PROVIDER (msg91, twilio, dreamz, or https webhook)${detail}`);
  }

  if (String(envVars.METRICS_ENABLED || 'true').trim().toLowerCase() !== 'false') {
    const token = envVars.MONITORING_METRICS_TOKEN?.trim() || '';
    const tokenFile = envVars.MONITORING_METRICS_TOKEN_FILE?.trim() || '';
    if (!tokenFile && token.length < 16) {
      throw new Error('Production requires MONITORING_METRICS_TOKEN (min 16 chars) or MONITORING_METRICS_TOKEN_FILE');
    }
  }
};

module.exports.isRateLimitDisabled = isRateLimitDisabled;
module.exports.parseMongoPoolConfig = parseMongoPoolConfig;
module.exports.assertProductionReadiness = assertProductionReadiness;
module.exports.validateDreamzEnv = validateDreamzEnv;
module.exports.DEFAULT_DREAMZ_MESSAGE_TEMPLATE = DEFAULT_DREAMZ_MESSAGE_TEMPLATE;
