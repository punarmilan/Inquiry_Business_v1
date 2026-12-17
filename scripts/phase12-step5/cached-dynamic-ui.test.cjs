// Re-run the existing full HTTP/Mongo publish, campaign, ETag, rollback and mobile-store
// assertions unchanged, with real Redis enabled and an extra assertion that cache hits occurred.
const fs = require('node:fs'), path = require('node:path');
const filename = path.resolve('website/backend/tests/ui-campaign.integration.test.js');
process.env.NODE_ENV = 'test';
require('../../mobile/backend/src/config/env');
require('../../website/backend/src/config/env');
process.env.PHASE8_TEST_MONGO = 'mongodb://127.0.0.1:27039';
process.env.RETAIN_TEST_DATABASES = 'true';
process.env.REDIS_ENABLED = 'true';
process.env.REDIS_HOST = '127.0.0.1';
process.env.REDIS_PORT = '6395';
process.env.REDIS_PASSWORD = fs.readFileSync('tmp/phase12-step5/private/redis-password','utf8');
process.env.CACHE_NAMESPACE = 'step5-runtime-' + Date.now();
let source = fs.readFileSync(filename,'utf8');
const marker = "  const AdminUser = require('../src/models/AdminUser');";
if (!source.includes(marker)) throw Error('Integration test setup marker changed');
source = source.replace(marker, `
  const redisCaches = [require('../src/config/redis'), require('../../../mobile/backend/src/config/redis')];
  for (const cache of redisCaches) assert.equal(await cache.start(), true);
  t.after(async () => {
    assert.ok(redisCaches.reduce((sum, cache) => sum + cache.metrics().hits, 0) > 0, 'Real Redis cache hits required');
    fs.writeFileSync(process.env.STEP10_RUNTIME_EVIDENCE||'tmp/phase12-step5/dynamic-cache-metrics.json', JSON.stringify(redisCaches.map(cache => cache.metrics()), null, 2));
    await Promise.all(redisCaches.map(cache => cache.close()));
  });
` + marker);
const endMarker = '  t.diagnostic(`Real Mongo runtime:';
if (!source.includes(endMarker)) throw Error('Integration test completion marker changed');
source = source.replace(endMarker, `
  const publicReleaseKey = redisCaches[1].key('ui-release', { dimensions: { releaseId: restored.body.releaseId, generation: restored.body.generation }, epoch: 'immutable' });
  const publicRelease = await redisCaches[1].get(publicReleaseKey);
  assert.equal(publicRelease.hit, true);
  assert.equal(Object.hasOwn(publicRelease.value, 'actor'), false);
  assert.equal(Object.hasOwn(publicRelease.value, 'reason'), false);
  const missingHead = { exists: true, releaseId: new mobileMongo.Types.ObjectId().toString(), generation: 99999 };
  await assert.rejects(runtime.loadRelease(missingHead), error => error.code === 'UI_RELEASE_INVALID');
  const missingKey = redisCaches[1].key('ui-release', { dimensions: { releaseId: missingHead.releaseId, generation: missingHead.generation }, epoch: 'immutable' });
  assert.equal((await redisCaches[1].get(missingKey)).hit, false, 'Unavailable releases must not be negatively cached');
  const candidateFills = redisCaches[0].metrics().fills;
  await require('../src/services/uiRuntimeService').loadBase({ schemaVersion: 1, rendererVersion: 1, generation: 99998, pageRevisionIds: {} });
  assert.equal(redisCaches[0].metrics().fills, candidateFills, 'Unpersisted publication candidates must not enter the shared runtime cache');
` + endMarker);
new Function('require','__dirname','module','exports',source)(require('node:module').createRequire(filename),path.dirname(filename),module,module.exports);
