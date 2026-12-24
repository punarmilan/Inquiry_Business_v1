#!/usr/bin/env node
/**
 * Idempotent additive index migration for `planofferinquiries`.
 *
 * Defaults to --dry-run (strictly read-only). Refuses to run unless the connected
 * MongoDB host & database EXACTLY match --expected-host and --expected-db
 * (defaults to staging-mongodb / inquiryexperts_staging; for production Atlas pass
 * --expected-host=<atlas-host> --expected-db=kaamsaathi --confirm-apply=APPLY_INQUIRY_INDEXES).
 *
 * Never modifies or deletes documents or unrelated indexes.
 *
 * Usage inside backend container:
 *   docker exec -i <backend-container> node - --dry-run < deploy/vps/create-inquiry-indexes.js
 *   docker exec -i <backend-container> node - --apply --confirm-apply=APPLY_INQUIRY_INDEXES < deploy/vps/create-inquiry-indexes.js
 *
 * Production Atlas example (dry-run first, apply only after approval + backup):
 *   docker exec -i ie-production-mobile-backend-1 node - --dry-run --expected-host=ac-cvbozir-shard-00-01.gvc7kqy.mongodb.net --expected-db=kaamsaathi < create-inquiry-indexes.js
 *
 * Rollback (manual, non-destructive to documents):
 *   db.planofferinquiries.dropIndex("inquiryCode_1")
 *   db.planofferinquiries.dropIndex("owner_1_idempotencyKey_1")
 *   db.planofferinquiries.dropIndex("offlinePayment.reference_1")
 *   (and any secondary compound indexes listed in ROLLBACK_COMMANDS below)
 */
const mongoose = require('mongoose');

const COLLECTION = 'planofferinquiries';

const INDEX_SPECS = [
  { name: 'inquiryCode_1', key: { inquiryCode: 1 }, options: { name: 'inquiryCode_1', unique: true, background: true } },
  { name: 'business_1', key: { business: 1 }, options: { name: 'business_1', background: true } },
  { name: 'owner_1', key: { owner: 1 }, options: { name: 'owner_1', background: true } },
  { name: 'status_1', key: { status: 1 }, options: { name: 'status_1', background: true } },
  { name: 'owner_1_createdAt_-1', key: { owner: 1, createdAt: -1 }, options: { name: 'owner_1_createdAt_-1', background: true } },
  { name: 'business_1_status_1_createdAt_-1', key: { business: 1, status: 1, createdAt: -1 }, options: { name: 'business_1_status_1_createdAt_-1', background: true } },
  { name: 'status_1_createdAt_-1', key: { status: 1, createdAt: -1 }, options: { name: 'status_1_createdAt_-1', background: true } },
  { name: 'inquiryType_1_status_1', key: { inquiryType: 1, status: 1 }, options: { name: 'inquiryType_1_status_1', background: true } },
  {
    name: 'owner_1_idempotencyKey_1',
    key: { owner: 1, idempotencyKey: 1 },
    options: {
      name: 'owner_1_idempotencyKey_1',
      unique: true,
      partialFilterExpression: { idempotencyKey: { $type: 'string', $gt: '' } },
      background: true,
    },
    duplicatePipeline: [
      { $match: { idempotencyKey: { $type: 'string', $gt: '' } } },
      { $group: { _id: { owner: '$owner', idempotencyKey: '$idempotencyKey' }, count: { $sum: 1 } } },
      { $match: { count: { $gt: 1 } } },
      { $count: 'duplicates' },
    ],
  },
  {
    name: 'offlinePayment.reference_1',
    key: { 'offlinePayment.reference': 1 },
    options: {
      name: 'offlinePayment.reference_1',
      unique: true,
      partialFilterExpression: { 'offlinePayment.reference': { $type: 'string', $gt: '' } },
      background: true,
    },
    duplicatePipeline: [
      { $match: { 'offlinePayment.reference': { $type: 'string', $gt: '' } } },
      { $group: { _id: '$offlinePayment.reference', count: { $sum: 1 } } },
      { $match: { count: { $gt: 1 } } },
      { $count: 'duplicates' },
    ],
  },
];

function parseArgs(argv) {
  const applyRequested = argv.includes('--apply') && !argv.includes('--dry-run');
  const getArg = (prefix, fallback = '') => {
    const found = argv.find((a) => a.startsWith(prefix));
    return found ? found.slice(prefix.length) : fallback;
  };
  return {
    apply: applyRequested,
    expectedHost: getArg('--expected-host=', 'staging-mongodb'),
    expectedDb: getArg('--expected-db=', 'inquiryexperts_staging'),
    confirmApply: getArg('--confirm-apply=', ''),
  };
}

function sameJson(a, b) {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

async function run() {
  const opts = parseArgs(process.argv.slice(2));
  const rawUri = String(process.env.MONGO_URI || '').trim();
  if (!rawUri) throw new Error('MONGO_URI is not set.');
  const parsed = new URL(rawUri);
  const dbName = parsed.pathname.replace(/^\//, '');
  const hostMatch =
    parsed.hostname === opts.expectedHost ||
    (parsed.protocol === 'mongodb+srv:' && parsed.hostname.endsWith(opts.expectedHost));
  if (!hostMatch || dbName !== opts.expectedDb) {
    throw new Error(`ABORT: connected target ${parsed.hostname}/${dbName} does not match expected ${opts.expectedHost}/${opts.expectedDb}`);
  }
  if (opts.apply && opts.confirmApply !== 'APPLY_INQUIRY_INDEXES') {
    throw new Error('ABORT: --apply requires --confirm-apply=APPLY_INQUIRY_INDEXES');
  }

  console.log(`MODE=${opts.apply ? 'APPLY' : 'DRY_RUN'} TARGET=${parsed.hostname}/${dbName}`);
  await mongoose.connect(rawUri, {
    autoIndex: false,
    autoCreate: false,
    serverSelectionTimeoutMS: 5000,
    maxPoolSize: 2,
    readPreference: opts.apply ? 'primary' : 'primary',
  });
  try {
    const db = mongoose.connection.db;
    const cols = new Set((await db.listCollections().toArray()).map((c) => c.name));
    const colExists = cols.has(COLLECTION);
    const toCreate = [];

    if (!colExists) {
      console.log(`INIT ${COLLECTION}: collection does not exist yet (will initialize empty collection + ${INDEX_SPECS.length} additive indexes)`);
      for (const spec of INDEX_SPECS) toCreate.push(spec);
    } else {
      const col = db.collection(COLLECTION);
      const existing = await col.indexes();
      for (const spec of INDEX_SPECS) {
        if (spec.duplicatePipeline) {
          const dups = await col.aggregate(spec.duplicatePipeline, { maxTimeMS: 10000 }).toArray();
          const dupCount = dups[0]?.duplicates || 0;
          if (dupCount > 0) {
            throw new Error(`ABORT ${COLLECTION}.${spec.name}: found ${dupCount} duplicate key group(s)`);
          }
        }
        const sameKey = existing.find((idx) => sameJson(idx.key, spec.key));
        if (sameKey) {
          const uniqueOk = Boolean(sameKey.unique) === Boolean(spec.options.unique);
          const partialOk = sameJson(sameKey.partialFilterExpression, spec.options.partialFilterExpression);
          if (!uniqueOk || !partialOk) {
            throw new Error(`ABORT ${COLLECTION}.${spec.name}: conflicting index "${sameKey.name}" already exists`);
          }
          console.log(`OK ${COLLECTION}.${sameKey.name}: matching index already exists`);
          continue;
        }
        if (existing.some((idx) => idx.name === spec.name)) {
          throw new Error(`ABORT ${COLLECTION}.${spec.name}: conflicting index name exists with different key`);
        }
        console.log(`CREATE ${COLLECTION}.${spec.name}: missing (0 duplicates)`);
        toCreate.push(spec);
      }
    }

    if (!opts.apply) {
      console.log(`DRY_RUN_COMPLETE: ${toCreate.length} index(es) would be created on ${COLLECTION}.`);
      return;
    }

    if (!colExists) {
      try {
        await db.createCollection(COLLECTION);
        console.log(`INITIALIZED_COLLECTION ${COLLECTION}`);
      } catch (err) {
        if (err?.code !== 48) throw err;
      }
    }
    const createdNames = [];
    for (const spec of toCreate) {
      const created = await db.collection(COLLECTION).createIndex(spec.key, spec.options);
      createdNames.push(created);
      console.log(`CREATED ${COLLECTION}.${created}`);
    }
    if (createdNames.length > 0) {
      console.log('ROLLBACK_COMMANDS:');
      for (const name of createdNames) {
        console.log(`  db.${COLLECTION}.dropIndex("${name}")`);
      }
    }
    console.log(`APPLY_COMPLETE: ${createdNames.length} index(es) created on ${COLLECTION}.`);
  } finally {
    await mongoose.disconnect();
  }
}

run().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
