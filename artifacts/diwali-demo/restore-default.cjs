const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const backend = createRequire(path.resolve(__dirname, '../../website/backend/package.json'));
const mongoose = backend('mongoose');
const service = backend('./src/services/uiConfigService');
const runtime = backend('./src/services/uiRuntimeService');
const saved = JSON.parse(fs.readFileSync(path.join(__dirname, 'previous-published-state.json'), 'utf8'));
const original = JSON.parse(fs.readFileSync(path.join(__dirname, 'publication.json'), 'utf8'));
async function main() {
  await mongoose.connect(backend('./src/config/env').mongoUri);
  const actor = await backend('./src/models/AdminUser').findById(original.actor.id).select('_id isActive').lean();
  if (!actor?.isActive) throw new Error('The original administrator is unavailable.');
  const head = await runtime.readHead();
  if (head.generation !== original.generation || head.releaseId !== original.releaseId) throw new Error('The published design changed since the Diwali demo. Review the current release before restoring.');
  const receipt = { previousGeneration: head.generation, previousReleaseId: head.releaseId, restored: false, publications: [] };
  const write = () => fs.writeFileSync(path.join(__dirname, 'restoration.json'), JSON.stringify(receipt, null, 2) + '\n');
  write();
  for (const config of [saved.base.pages.offersHome, saved.base.theme]) {
    const draft = await service.createDraft({ config }, actor._id);
    const validation = await service.validateDraft(draft._id, draft.draftVersion);
    const result = await service.publish(draft._id, { expectedDraftVersion: draft.draftVersion, expectedGeneration: validation.generation, reason: 'Restore the default app theme and Offers layout at the user request' }, actor._id);
    receipt.publications.push({ kind: config.kind, draftId: String(draft._id), generation: result.generation, releaseId: result.releaseId });
    write();
  }
  const response = await fetch('http://127.0.0.1:5000/ui/runtime?rendererVersion=4&campaignVersion=1&locale=en', { signal: AbortSignal.timeout(5000) });
  const live = await response.json();
  assert.equal(response.status, 200); assert.equal(live.enabled, true); assert.equal(live.useNativeFallback, false);
  assert.deepEqual(live.base, saved.base); assert.deepEqual(live.assets, {});
  receipt.restored = true; receipt.generation = live.generation; receipt.releaseId = live.releaseId; receipt.verifiedAt = new Date().toISOString(); write();
  console.log(JSON.stringify({ restored: true, generation: live.generation, theme: 'default', layout: 'default', diwaliSections: 0, publishedAssets: 0 }));
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; }).finally(() => mongoose.disconnect());
