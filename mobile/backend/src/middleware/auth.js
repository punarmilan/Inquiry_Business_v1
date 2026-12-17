const jwt = require('jsonwebtoken');
const env = require('../config/env');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const observability = require('../config/observability');

// Shared by the HTTP `requireAuth` middleware and the Socket.IO auth middleware
// (src/socket/index.js) so there's one implementation of "is this access token valid".
const verifyAccessToken = async (token, { summary = false, isSyntheticLoad = false } = {}) => {
  if (!token) {
    throw new ApiError(401, 'Missing bearer token', 'AUTH_TOKEN_MISSING');
  }

  let payload;
  try {
    payload = jwt.verify(token, env.jwtAccessSecret);
  } catch (_error) {
    throw new ApiError(401, 'Invalid or expired access token', 'AUTH_TOKEN_INVALID');
  }

  if (payload.type !== 'access') {
    throw new ApiError(401, 'Invalid token type', 'AUTH_TOKEN_INVALID_TYPE');
  }

  // Full documents remain available to mutations and Socket.IO handlers.
  const query = User.findById(payload.sub);
  const user = summary ? await query.select('name role isActive isBlocked accountMode businessProfile.status').lean() : await query;
  if (summary && user && user.isActive === undefined) user.isActive = true;
  if (!user || !user.isActive) {
    throw new ApiError(401, 'User session is no longer active', 'USER_INACTIVE');
  }
  if (user.isBlocked) {
    throw new ApiError(403, 'User is blocked', 'USER_BLOCKED');
  }

  const isBusiness =
    user.role === 'worker'
    || user.accountMode === 'worker'
    || user.accountMode === 'both'
    || user.businessProfile?.status === 'approved';
  observability.recordAuthenticatedActor?.(user._id, isBusiness ? 'business' : 'user', isSyntheticLoad);

  return user;
};

const requireAuth = asyncHandler(async (req, _res, next) => {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');

  if (scheme !== 'Bearer' || !token) {
    throw new ApiError(401, 'Missing bearer token', 'AUTH_TOKEN_MISSING');
  }

  const path = (req.originalUrl || '').split('?')[0];
  const summary = req.method === 'GET' && /^\/(offers\/(mine|saved)|businesses\/mine|payments\/mine|subscriptions\/mine|services\/bookings|notifications|chats|users\/wallet\/transactions)(\/|$)/.test(path);
  const isSyntheticLoad = req.headers?.['x-inquiry-load-test'] === 'true';
  req.user = await verifyAccessToken(token, { summary, isSyntheticLoad });
  next();
});

const requireAdmin = (req, _res, next) => {
  if (!req.user || !['staff', 'admin', 'superadmin'].includes(req.user.role)) {
    return next(new ApiError(403, 'Admin access required', 'ADMIN_REQUIRED'));
  }
  return next();
};

const requireStaff = requireAdmin;

module.exports = { requireAuth, requireAdmin, requireStaff, verifyAccessToken };
