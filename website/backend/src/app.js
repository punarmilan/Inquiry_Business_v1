require('./config/readTimeout');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const compression = require('compression');
const routes = require('./routes');
const env = require('./config/env');
const { checkDatabaseReady, isShuttingDown } = require('./config/db');
const { createBurstGuard } = require('@inquiryexperts/cache-core');
const { globalLimiter } = require('./middleware/rateLimiters');
const cacheMetrics = require('./middleware/cacheMetrics');
const { notFound, errorHandler } = require('./middleware/errorHandler');
const { rejectUnsafeKeys } = require('./middleware/validate');
const ApiError = require('./utils/ApiError');

const observability = require('./config/observability');
const app = express();
app.use(observability.middleware);
app.get('/internal/metrics', observability.handler);
const burstGuard = createBurstGuard({
  maxInFlight: env.burstMaxInFlight,
  maxEventLoopLagMs: env.burstEventLoopMaxMs,
});
app.locals.burstGuard = burstGuard;

const allowedCorsOrigins = String(env.corsOrigin || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const corsOptions =
  env.nodeEnv !== 'production' && allowedCorsOrigins.includes('*')
    ? { origin: '*' }
    : {
        origin: (origin, callback) => {
          if (!origin) return callback(null, true);
          if (allowedCorsOrigins.includes(origin)) return callback(null, true);
          return callback(new ApiError(403, 'Origin not allowed by CORS', 'CORS_ORIGIN_DENIED'));
        },
        credentials: true,
      };

app.set('trust proxy', env.trustProxy);
app.use(helmet());
app.use(cors(corsOptions));
app.use(compression());
// Image bytes are stored in TemplateAsset, while templates only keep a URL reference.
// The request still carries a short-lived data URL for the upload itself.
app.use(express.json({ limit: '12mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(rejectUnsafeKeys);

if (env.nodeEnv !== 'test') {
  app.use(morgan('dev'));
}

app.get('/health', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    success: true,
    message: 'Website backend is live',
    service: 'InquiryExperts Website Backend',
    status: 'ok',
  });
});

const handleReadiness = async (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const check = await checkDatabaseReady();
  if (check.ok) {
    return res.status(200).json({
      success: true,
      service: 'InquiryExperts Website Backend',
      status: 'ready',
      checks: { database: 'ok' },
    });
  }
  return res.status(503).json({
    success: false,
    service: 'InquiryExperts Website Backend',
    status: check.reason === 'shutting_down' ? 'shutting_down' : check.reason === 'starting' ? 'starting' : 'not_ready',
    checks: { database: check.reason === 'shutting_down' ? 'draining' : check.reason === 'starting' ? 'starting' : 'unavailable' },
  });
};

app.get('/health/ready', handleReadiness);
app.get('/ready', handleReadiness);
app.get('/internal/cache-metrics', cacheMetrics);
app.get('/internal/rate-limit-metrics', cacheMetrics.rateLimitMetricsHandler);

app.use(burstGuard.middleware);

app.use((_req, res, next) => {
  if (isShuttingDown()) {
    res.setHeader('Connection', 'close');
    return res.status(503).json({
      success: false,
      error: {
        code: 'SERVICE_UNAVAILABLE',
        message: 'Server is shutting down. Please retry.',
      },
    });
  }
  return next();
});

app.use(globalLimiter);

app.use(routes);
app.use(notFound);
app.use(errorHandler);

module.exports = app;
