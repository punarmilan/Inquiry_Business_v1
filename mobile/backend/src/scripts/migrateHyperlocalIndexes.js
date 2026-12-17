// Single authoritative, explicit local-only migration. No environment URI fallback.
const { main } = require('../../../../scripts/phase12/migrate-indexes.cjs');
const mongoose = require('mongoose');
main().catch(() => { console.error('Migration failed; review explicit local URI and index conflicts'); process.exitCode = 1; }).finally(() => mongoose.disconnect());
