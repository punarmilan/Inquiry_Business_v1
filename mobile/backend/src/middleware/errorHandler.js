const ApiError = require('../utils/ApiError');
const env = require('../config/env');
const { dbMonitor } = require('../config/db');

const isDatabaseTimeoutError = (error) =>
  error?.code === 50 ||
  /MaxTimeMSExpired|ExecutionTimeout|NetworkTimeout/i.test(`${error?.name || ''} ${error?.codeName || ''} ${error?.message || ''}`);

const isWaitQueueTimeoutError = (error) =>
  /MongoWaitQueueTimeout/i.test(error?.name || '');

const isDatabaseUnavailableError = (error) =>
  isDatabaseTimeoutError(error) ||
  isWaitQueueTimeoutError(error) ||
  error?.code === 11600 ||
  error?.code === 11602 ||
  /Mongo(?:ServerSelection|Network|TopologyClosed|PoolCleared|PoolClosed|NotConnected)/i.test(error?.name || '') ||
  (error?.name === 'MongooseError' && /buffering timed out|Client must be connected|force closed/i.test(error?.message || ''));

const notFound = (req, _res, next) => {
  next(new ApiError(404, `Route not found: ${req.method} ${req.originalUrl}`, 'ROUTE_NOT_FOUND'));
};

const errorHandler = (error, _req, res, _next) => {
  let statusCode = error.statusCode || 500;
  let message = error.message || 'Internal server error';
  let code = error.code || 'INTERNAL_ERROR';
  let details = error.details;

  if (error.name === 'CastError') {
    statusCode = 400;
    message = 'Invalid resource id';
    code = 'INVALID_ID';
  }

  if (error.code === 11000) {
    statusCode = 409;
    message = 'Duplicate resource';
    code = 'DUPLICATE_RESOURCE';
    details = { fields: Object.keys(error.keyPattern || error.keyValue || {}) };
  }

  if (isDatabaseUnavailableError(error)) {
    if (isWaitQueueTimeoutError(error)) dbMonitor.recordWaitQueueTimeout();
    else if (isDatabaseTimeoutError(error)) dbMonitor.recordOperationTimeout();
    else dbMonitor.setAvailable(false, error?.name || 'db_unavailable');
    statusCode = 503; code = 'DATABASE_UNAVAILABLE'; message = 'Database operation is unavailable or timed out. Please retry.'; details = undefined;
  } else if (error?.code === 'RATE_LIMITER_UNAVAILABLE') {
    statusCode = 503;
    code = 'RATE_LIMITER_UNAVAILABLE';
    message = error.message || 'Security rate limiter temporarily unavailable. Please try again shortly.';
    details = undefined;
    res.setHeader('Retry-After', '5');
  } else if (statusCode >= 500 && !(error instanceof ApiError) && env.nodeEnv !== 'development') {
    message = 'Internal server error'; code = 'INTERNAL_ERROR'; details = undefined;
  }
  if (res.headersSent) return res.end();
  res.status(statusCode).json({
    success: false,
    error: {
      code,
      message,
      details,
      ...(env.nodeEnv === 'development' ? { stack: error.stack } : {}),
    },
  });
};

module.exports = { notFound, errorHandler };
