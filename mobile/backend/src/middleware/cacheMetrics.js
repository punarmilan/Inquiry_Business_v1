const { createHash, timingSafeEqual } = require('node:crypto');

function isAuthorized(req) {
  const token = process.env.CACHE_METRICS_TOKEN;
  return Boolean(
    token &&
    token.length >= 32 &&
    timingSafeEqual(
      createHash('sha256').update(req.headers.authorization || '').digest(),
      createHash('sha256').update('Bearer ' + token).digest()
    )
  );
}

const cacheMetricsHandler = (req, res) => {
  if (!isAuthorized(req)) return res.status(404).end();
  res.setHeader('Cache-Control', 'no-store');
  res.json(require('../config/redis').metrics());
};

const rateLimitMetricsHandler = (req, res) => {
  if (!isAuthorized(req)) return res.status(404).end();
  res.setHeader('Cache-Control', 'no-store');
  res.json(require('../config/redisRateLimit').metrics());
};

module.exports = cacheMetricsHandler;
module.exports.rateLimitMetricsHandler = rateLimitMetricsHandler;
