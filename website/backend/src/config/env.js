const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env.local'), override: true });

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

const mongoPool = parseMongoPoolConfig(process.env, { defaultMaxPoolSize: 20, defaultMinPoolSize: 2 });
const shutdownTimeoutMs = parseBoundedInt(process.env.SHUTDOWN_TIMEOUT_MS, 'SHUTDOWN_TIMEOUT_MS', 10000, 500, 120000);
const healthCheckTimeoutMs = parseBoundedInt(process.env.HEALTH_CHECK_TIMEOUT_MS, 'HEALTH_CHECK_TIMEOUT_MS', 2000, 200, 15000);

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
  for (const name of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET']) {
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
  port: toNumber(process.env.PORT, 5001),
  mongoUri: process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/inquiryexperts',
  jwtAccessSecret: process.env.JWT_ACCESS_SECRET || 'dev-admin-access-secret-change-me',
  jwtRefreshSecret: process.env.JWT_REFRESH_SECRET || 'dev-admin-refresh-secret-change-me',
  jwtAccessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
  jwtRefreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
  bcryptSaltRounds: toNumber(process.env.BCRYPT_SALT_ROUNDS, 10),
  corsOrigin: nodeEnv === 'production' ? (process.env.CORS_ORIGIN || '') : (process.env.CORS_ORIGIN || 'http://localhost:5173'),
  trustProxy: toTrustProxy(process.env.TRUST_PROXY, 1),
  rateLimitWindowMs: toNumber(process.env.RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
  rateLimitMax: toNumber(process.env.RATE_LIMIT_MAX, 200),
  loginRateLimitWindowMs: toNumber(process.env.LOGIN_RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
  loginRateLimitMax: toNumber(process.env.LOGIN_RATE_LIMIT_MAX, 10),
  uploadRateLimitWindowMs: toNumber(process.env.ADMIN_UPLOAD_RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
  uploadRateLimitMax: toNumber(process.env.ADMIN_UPLOAD_RATE_LIMIT_MAX, 30),
  burstMaxInFlight: parseBoundedInt(process.env.BURST_MAX_INFLIGHT, 'BURST_MAX_INFLIGHT', 200, 0, 5000),
  burstEventLoopMaxMs: parseBoundedInt(process.env.BURST_EVENT_LOOP_MAX_MS, 'BURST_EVENT_LOOP_MAX_MS', 0, 0, 5000),
  rateLimitDisabled: isRateLimitDisabled(nodeEnv, process.env.DISABLE_RATE_LIMIT),
  platformCommissionRate: Number(process.env.PLATFORM_COMMISSION_RATE) || 0.1,
  googleMapsServerApiKey: process.env.GOOGLE_MAPS_SERVER_API_KEY || '',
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

  for (const name of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET']) {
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
