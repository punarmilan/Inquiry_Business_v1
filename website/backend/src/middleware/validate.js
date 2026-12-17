const ApiError = require('../utils/ApiError');

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const findUnsafeKey = (value, depth = 0, seen = new Set()) => {
  if (!value || typeof value !== 'object' || depth > 24) return null;
  if (seen.has(value)) return null;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = findUnsafeKey(item, depth + 1, seen);
      if (hit) return hit;
    }
    return null;
  }
  for (const key of Object.keys(value)) {
    if (key.startsWith('$') || UNSAFE_KEYS.has(key)) return key;
    const hit = findUnsafeKey(value[key], depth + 1, seen);
    if (hit) return hit;
  }
  return null;
};

const rejectUnsafeKeys = (req, _res, next) => {
  const hit = findUnsafeKey(req.body) || findUnsafeKey(req.query) || findUnsafeKey(req.params);
  if (hit) {
    return next(new ApiError(400, 'Disallowed operator or prototype key in request', 'UNSAFE_REQUEST_KEY'));
  }
  return next();
};

const validate = (schema) => (req, _res, next) => {
  const unsafe = findUnsafeKey(req.body) || findUnsafeKey(req.query) || findUnsafeKey(req.params);
  if (unsafe) {
    return next(new ApiError(400, 'Disallowed operator or prototype key in request', 'UNSAFE_REQUEST_KEY'));
  }

  const payload = {
    body: req.body,
    query: req.query,
    params: req.params,
  };

  const { value, error } = schema.validate(payload, {
    abortEarly: false,
    allowUnknown: true,
    stripUnknown: true,
  });

  if (error) {
    const details = error.details.map((detail) => ({
      path: detail.path.join('.'),
      message: detail.message,
    }));
    return next(new ApiError(422, 'Validation failed', 'VALIDATION_ERROR', details));
  }

  req.body = value.body || {};
  req.query = value.query || {};
  req.params = value.params || {};
  return next();
};

module.exports = validate;
module.exports.rejectUnsafeKeys = rejectUnsafeKeys;
