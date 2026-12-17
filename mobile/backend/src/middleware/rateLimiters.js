const rateLimit = require('express-rate-limit');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const redisRateLimit = require('../config/redisRateLimit');
const { normalizePhone } = require('../utils/phone');

/**
 * IPv6 clients can rotate inside their /64 prefix; normalize IPv6 to /64 and
 * IPv4-mapped IPv6 addresses cleanly so shared buckets cannot be evaded.
 */
const ipKey = (ip) => {
  const value = String(ip || '').trim();
  if (value.startsWith('::ffff:')) return value.slice(7);
  if (!value.includes(':')) return value;
  return `${value.split(':').slice(0, 4).join(':')}::/64`;
};

const identifierKey = (req) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const phone = normalizePhone(req.body?.phone);
  return email || phone || ipKey(req.ip);
};

/**
 * Extract authenticated user identity ONLY after cryptographic JWT signature
 * verification. Forged or expired tokens fall back strictly to client IP so
 * callers can never manipulate their own rate-limit identity.
 */
const verifiedUserKey = (req) => {
  if (req.user?._id) return `user:${String(req.user._id)}`;
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  if (scheme === 'Bearer' && token && token.length < 2048) {
    try {
      const payload = jwt.verify(token, env.jwtAccessSecret);
      if (payload?.type === 'access' && payload?.sub && /^[a-fA-F0-9]{24}$/.test(String(payload.sub))) {
        return `user:${String(payload.sub)}`;
      }
    } catch (_) {
      // Invalid tokens resolve strictly to network IP below.
    }
  }
  return `ip:${ipKey(req.ip)}`;
};

const hasInlineMedia = (value, depth = 0) => {
  if (!value || depth > 5) return false;
  if (typeof value === 'string') return /^data:image\//i.test(value);
  if (Array.isArray(value)) return value.some((item) => hasInlineMedia(item, depth + 1));
  if (typeof value === 'object') {
    return Object.values(value).some((item) => hasInlineMedia(item, depth + 1));
  }
  return false;
};

const retryAfterSeconds = (req) => {
  const resetTime = req.rateLimit?.resetTime?.getTime?.();
  return resetTime ? Math.max(1, Math.ceil((resetTime - Date.now()) / 1000)) : undefined;
};

const rateLimitHandler = (code, message) => (req, res) => {
  const retryAfter = retryAfterSeconds(req);
  if (retryAfter) res.setHeader('Retry-After', String(retryAfter));
  res.status(429).json({
    success: false,
    error: {
      code,
      message,
      ...(retryAfter ? { details: { retryAfterSeconds: retryAfter } } : {}),
    },
  });
};

const isLocalDevelopmentRequest = (req) =>
  env.nodeEnv !== 'production' && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(String(req.ip || ''));

const skipWhenDisabled = () => env.rateLimitDisabled === true;

const buildLimiter = ({
  policy,
  windowMs,
  limit,
  code,
  message,
  keyGenerator,
  skip,
  skipSuccessfulRequests = false,
  failureMode = 'controlled',
}) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests,
    store: redisRateLimit.createStore({ policy, windowMs, limit, failureMode }),
    skip: skip || (() => skipWhenDisabled()),
    keyGenerator,
    handler: rateLimitHandler(code, message),
  });

const globalLimiter = buildLimiter({
  policy: 'mobile-global',
  windowMs: env.rateLimitWindowMs,
  limit: env.rateLimitMax,
  code: 'RATE_LIMITED',
  message: 'Too many requests. Please wait a few minutes and try again.',
  failureMode: 'controlled',
  skip: (req) =>
    skipWhenDisabled() ||
    isLocalDevelopmentRequest(req) ||
    req.path === '/health' ||
    req.path === '/health/ready' ||
    req.path === '/ready' ||
    req.path.startsWith('/internal/') ||
    req.path === '/payments/webhook' ||
    req.path.startsWith('/auth/') ||
    req.path.startsWith('/notifications') ||
    req.path.startsWith('/cities') ||
    req.path.startsWith('/offers') ||
    req.path.startsWith('/businesses') ||
    req.path.startsWith('/services') ||
    req.path.startsWith('/plans') ||
    req.path.startsWith('/ui/') ||
    req.path.startsWith('/users/wallet/') ||
    /^\/payments\/(subscription-orders|service-orders|[^/]+\/(retry|razorpay-verify|sync))/.test(req.path),
  keyGenerator: verifiedUserKey,
});

const pollingLimiter = buildLimiter({
  policy: 'mobile-polling',
  windowMs: env.rateLimitWindowMs,
  limit: env.rateLimitMax,
  code: 'RATE_LIMITED',
  message: 'Too many requests. Please wait a few minutes and try again.',
  failureMode: 'controlled',
  keyGenerator: verifiedUserKey,
});

const loginLimiter = buildLimiter({
  policy: 'mobile-login',
  windowMs: env.loginRateLimitWindowMs,
  limit: env.loginRateLimitMax,
  skipSuccessfulRequests: true,
  code: 'LOGIN_RATE_LIMITED',
  message: 'Too many login attempts. Please wait a few minutes and try again.',
  failureMode: 'restrictive',
  keyGenerator: (req) => `${identifierKey(req)}:${ipKey(req.ip)}`,
});

const otpLimiter = buildLimiter({
  policy: 'mobile-otp',
  windowMs: env.otpRateLimitWindowMs,
  limit: env.otpRateLimitMax,
  code: 'OTP_RATE_LIMITED',
  message: 'Too many OTP requests. Please wait a few minutes and try again.',
  failureMode: 'fail-closed',
  keyGenerator: (req) => normalizePhone(req.body?.phone) || `ip:${ipKey(req.ip)}`,
});

const otpIpLimiter = buildLimiter({
  policy: 'mobile-otp-ip',
  windowMs: env.otpRateLimitWindowMs,
  limit: Math.max(env.otpRateLimitMax * 2, 25),
  code: 'OTP_RATE_LIMITED',
  message: 'Too many OTP requests from this network. Please wait a few minutes and try again.',
  failureMode: 'fail-closed',
  keyGenerator: (req) => `ip:${ipKey(req.ip)}`,
});

const oauthLimiter = buildLimiter({
  policy: 'mobile-oauth',
  windowMs: env.oauthRateLimitWindowMs,
  limit: env.oauthRateLimitMax,
  code: 'OAUTH_RATE_LIMITED',
  message: 'Too many sign-in attempts. Please wait a few minutes and try again.',
  failureMode: 'restrictive',
  keyGenerator: (req) => `ip:${ipKey(req.ip)}`,
});

const refreshLimiter = buildLimiter({
  policy: 'mobile-refresh',
  windowMs: env.refreshRateLimitWindowMs,
  limit: env.refreshRateLimitMax,
  code: 'REFRESH_RATE_LIMITED',
  message: 'Too many session refresh requests. Please wait a few minutes and try again.',
  failureMode: 'restrictive',
  keyGenerator: (req) => `ip:${ipKey(req.ip)}`,
});

const publicReadLimiter = buildLimiter({
  policy: 'mobile-public-read',
  windowMs: env.publicReadRateLimitWindowMs,
  limit: env.publicReadRateLimitMax,
  code: 'RATE_LIMITED',
  message: 'Too many discovery requests. Please wait a moment and try again.',
  failureMode: 'controlled',
  keyGenerator: verifiedUserKey,
});

const searchLimiter = buildLimiter({
  policy: 'mobile-search',
  windowMs: env.searchRateLimitWindowMs,
  limit: env.searchRateLimitMax,
  code: 'SEARCH_RATE_LIMITED',
  message: 'Too many search queries. Please wait a few seconds and try again.',
  failureMode: 'controlled',
  skip: (req) => skipWhenDisabled() || !String(req.query?.search || '').trim(),
  keyGenerator: verifiedUserKey,
});

const runtimeLimiter = buildLimiter({
  policy: 'mobile-ui-runtime',
  windowMs: env.runtimeRateLimitWindowMs,
  limit: env.runtimeRateLimitMax,
  code: 'RATE_LIMITED',
  message: 'Too many UI configuration requests. Please retry shortly.',
  failureMode: 'controlled',
  keyGenerator: verifiedUserKey,
});

const createPostLimiter = buildLimiter({
  policy: 'mobile-create-post',
  windowMs: env.writePostRateLimitWindowMs,
  limit: env.writePostRateLimitMax,
  code: 'WRITE_RATE_LIMITED',
  message: 'Too many write requests. Please wait a few minutes before submitting again.',
  failureMode: 'restrictive',
  keyGenerator: verifiedUserKey,
});

const mediaUploadLimiter = buildLimiter({
  policy: 'mobile-media-upload',
  windowMs: env.mediaUploadRateLimitWindowMs,
  limit: env.mediaUploadRateLimitMax,
  code: 'UPLOAD_RATE_LIMITED',
  message: 'Too many image upload submissions. Please wait a few minutes and try again.',
  failureMode: 'restrictive',
  skip: (req) => skipWhenDisabled() || !hasInlineMedia(req.body),
  keyGenerator: verifiedUserKey,
});

const financialLimiter = buildLimiter({
  policy: 'mobile-financial',
  windowMs: env.financialRateLimitWindowMs,
  limit: env.financialRateLimitMax,
  code: 'FINANCIAL_RATE_LIMITED',
  message: 'Too many payment or wallet requests. Please wait a few minutes and try again.',
  failureMode: 'fail-closed',
  keyGenerator: verifiedUserKey,
});

module.exports = {
  globalLimiter,
  pollingLimiter,
  loginLimiter,
  otpLimiter,
  otpIpLimiter,
  oauthLimiter,
  refreshLimiter,
  publicReadLimiter,
  searchLimiter,
  runtimeLimiter,
  createPostLimiter,
  mediaUploadLimiter,
  financialLimiter,
  verifiedUserKey,
  ipKey,
};
