// Explicit loopback URI only; never reads application environment files.
const mongoose = require('../../mobile/backend/node_modules/mongoose');
const manifest = [...require('./schema-indexes.json').map(s => ({ ...s, name: s.options.name || Object.entries(s.key).map(([k,v]) => k + '_' + v).join('_') })), ...require('./index-manifest.cjs')];
function validateUri(raw) {
  if (!raw) throw Error('Explicit isolated local MongoDB URI required');
  const u = new URL(raw);
  if (u.protocol !== 'mongodb:' || !['127.0.0.1','localhost'].includes(u.hostname) || u.username || u.password || u.search || u.hash || !/^\/inquiryexperts_phase12_[a-z0-9_]+$/.test(u.pathname)) throw Error('Only isolated phase12 loopback databases allowed');
  return raw;
}
async function main() {
  if (require('./audit-indexes.cjs').audit().conflicts.length) throw Error('Schema snapshot drift requires review');
  await mongoose.connect(validateUri(process.argv[2]), { autoIndex: false, serverSelectionTimeoutMS: 3000 });
  for (const spec of manifest) {
    const collection = mongoose.connection.collection(spec.collection);
    const existing = await collection.indexes().catch(e => { if (e.code === 26) return []; throw e; });
    const same = existing.find(i => JSON.stringify(i.key) === JSON.stringify(spec.key));
    if (same) {
      const opts = spec.options || {};
      if (opts['2dsphereIndexVersion'] != null && same['2dsphereIndexVersion'] !== opts['2dsphereIndexVersion']) throw Error('Geospatial index version conflict; approved manual migration required');
      const conflict = ['unique','sparse','partialFilterExpression','expireAfterSeconds','collation'].some(k => JSON.stringify(same[k] ?? false) !== JSON.stringify(opts[k] ?? false));
      if (conflict) throw Error('Index options conflict; approved manual migration required');
      console.log(spec.name + ': existing key retained'); continue;
    }
    if (existing.some(i => i.name === spec.name)) throw Error('Index name conflict; manual review required');
    console.log(spec.name + (process.argv.includes('--apply') ? ': creating' : ': proposed (dry run)'));
    if (process.argv.includes('--apply')) await collection.createIndex(spec.key, { ...spec.options, name: spec.name });
  }
}
if (require.main === module) main().catch(() => { console.error('Index migration failed; inspect local index conflicts'); process.exitCode=1; }).finally(()=>mongoose.disconnect());
module.exports = { validateUri, main };
