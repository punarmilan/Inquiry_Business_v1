const { createClient } = require('redis');
const { createRateLimitService, rateLimitConfig } = require('@inquiryexperts/cache-core');

module.exports = createRateLimitService({
  createClient,
  configuration: rateLimitConfig(process.env),
});
