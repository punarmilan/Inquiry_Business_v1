const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const core = require('../../packages/cache-core/index.cjs');
const { createClient } = require('../../mobile/backend/node_modules/redis');

const password = fs.readFileSync('tmp/phase12-step5/private/redis-password', 'utf8');

test('default Redis command timeout is 250ms and prevents false saturation trips', () => {
  const cfg = core.config({ REDIS_ENABLED: 'true', REDIS_PASSWORD: password });
  assert.equal(cfg.timeoutMs, 250);
  const custom = core.config({ REDIS_ENABLED: 'true', REDIS_PASSWORD: password, REDIS_COMMAND_TIMEOUT_MS: '150' });
  assert.equal(custom.timeoutMs, 150);
});

test('coalesced followers reuse in-flight value during Redis outage without fallback amplification', async () => {
  const cache = core.createCache({
    createClient,
    configuration: core.config({
      REDIS_ENABLED: 'true',
      REDIS_HOST: '127.0.0.1',
      REDIS_PORT: '6396', // closed port -> triggers circuit/unavailable path
      REDIS_CONNECT_TIMEOUT_MS: '100',
      REDIS_PASSWORD: password,
      CACHE_NAMESPACE: 'step5b-amp-' + Date.now(),
      CACHE_DB_CONCURRENCY: '8',
      CACHE_DB_QUEUE: '32',
    }),
  });
  await cache.start();
  let loads = 0;
  try {
    const results = await Promise.all(
      Array.from({ length: 25 }, () =>
        cache.remember({
          scope: 'cities',
          dimensions: { case: 'outage-coalesce' },
          ttlMs: 30000,
          load: async () => {
            loads++;
            await new Promise((r) => setTimeout(r, 40));
            return [{ name: 'Pune' }];
          },
        })
      )
    );
    assert.equal(loads, 1, '25 concurrent requests on the same key must execute 1 DB load even when Redis is down');
    assert.equal(results.length, 25);
    assert.ok(results.every((rows) => Array.isArray(rows) && rows[0]?.name === 'Pune'));
    assert.equal(cache.metrics().coalesced, 24);
  } finally {
    await cache.close();
  }
});
