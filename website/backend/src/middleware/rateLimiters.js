const rateLimit = require('express-rate-limit');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const redisRateLimit = require('../config/redisRateLimit');

const ipKey = (ip) => {
  const value = String(ip || '').trim();
  if (value.startsWith('::ffff:')) return value.slice(7);
  if (!value.includes(':')) return value;
  return `${value.split(':').slice(0, 4).join(':')}::/64`;
};

const verifiedAdminKey = (req) => {
  if (req.admin?._id) return `admin:${String(req.admin._id)}`;
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  if (scheme === 'Bearer' && token && token.length < 2048) {
    try {
      const payload = jwt.verify(token, env.jwtAccessSecret);
      if (payload?.type === 'access' && payload?.sub && /^[a-fA-F0-9]{24}$/.test(String(payload.sub))) {
        return `admin:${String(payload.sub)}`;
      }
    } catch (_) {
      // Invalid tokens resolve strictly to network IP below.
    }
  }
  return `ip:${ipKey(req.ip)}`;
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

const buildLimiter = ({
  policy,
  windowMs,
  limit,
  code = 'RATE_LIMITED',
  message = 'Too many requests. Please wait a few minutes and try again.',
  keyGenerator = verifiedAdminKey,
  skip = () => env.rateLimitDisabled === true,
  skipSuccessfulRequests = false,
  failureMode = 'restrictive',
}) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests,
    store: redisRateLimit.createStore({ policy, windowMs, limit, failureMode }),
    skip,
    keyGenerator,
    handler: rateLimitHandler(code, message),
  });

const globalLimiter = buildLimiter({
  policy: 'admin-global',
  windowMs: env.rateLimitWindowMs,
  limit: env.rateLimitMax,
  skip: (req) =>
    env.rateLimitDisabled === true ||
    req.path === '/health' ||
    req.path === '/health/ready' ||
    req.path === '/ready' ||
    req.path.startsWith('/internal/') ||
    req.path.startsWith('/auth/'),
  failureMode: 'restrictive',
});

const adminLoginLimiter = buildLimiter({
  policy: 'admin-login',
  windowMs: env.loginRateLimitWindowMs,
  limit: env.loginRateLimitMax,
  skipSuccessfulRequests: true,
  code: 'LOGIN_RATE_LIMITED',
  message: 'Too many admin sign-in attempts. Please wait a few minutes and try again.',
  failureMode: 'restrictive',
  keyGenerator: (req) => `${String(req.body?.email || '').trim().toLowerCase() || 'unknown'}:${ipKey(req.ip)}`,
});

const adminRefreshLimiter = buildLimiter({
  policy: 'admin-refresh',
  windowMs: env.loginRateLimitWindowMs,
  limit: 30,
  code: 'REFRESH_RATE_LIMITED',
  message: 'Too many admin session refresh requests. Please retry shortly.',
  failureMode: 'restrictive',
  keyGenerator: (req) => `ip:${ipKey(req.ip)}`,
});

const adminUploadLimiter = buildLimiter({
  policy: 'admin-upload',
  windowMs: env.uploadRateLimitWindowMs,
  limit: env.uploadRateLimitMax,
  code: 'UPLOAD_RATE_LIMITED',
  message: 'Too many admin upload or import requests. Please wait a few minutes and try again.',
  failureMode: 'restrictive',
});

module.exports = {
  globalLimiter,
  adminLoginLimiter,
  adminRefreshLimiter,
  adminUploadLimiter,
  verifiedAdminKey,
  ipKey,
};
