#!/usr/bin/env node
/**
 * Idempotent additive unique partial index creator for `payments` and `wallettransactions`.
 *
 * Defaults to --dry-run (read-only). Refuses to run against any database other than
 * the isolated staging database (`staging-mongodb/inquiryexperts_staging`) unless
 * --expected-db=<name> explicitly matches. Never drops or modifies documents.
 *
 * Run inside `ie-staging-website-backend-1` or `ie-staging-mobile-backend-1`:
 *   docker exec -i ie-staging-mobile-backend-1 node - --dry-run < create-payment-wallet-indexes.js
 *   docker exec -i ie-staging-mobile-backend-1 node - --apply   < create-payment-wallet-indexes.js
 *
 * Rollback (manual, only if ever needed):
 *   db.payments.dropIndex("providerPaymentId_1")
 *   db.wallettransactions.dropIndex("payment_1")
 */
const mongoose = require('mongoose');

const TARGETS = [
  {
    collection: 'payments',
    name: 'providerPaymentId_1',
    key: { providerPaymentId: 1 },
    options: {
      name: 'providerPaymentId_1',
      unique: true,
      partialFilterExpression: { providerPaymentId: { $type: 'string', $gt: '' } },
      background: true,
    },
    duplicatePipeline: [
      { $match: { providerPaymentId: { $type: 'string', $gt: '' } } },
      { $group: { _id: '$providerPaymentId', count: { $sum: 1 } } },
      { $match: { count: { $gt: 1 } } },
      { $count: 'duplicates' },
    ],
  },
  {
    collection: 'wallettransactions',
    name: 'payment_1',
    key: { payment: 1 },
    options: {
      name: 'payment_1',
      unique: true,
      partialFilterExpression: { payment: { $type: 'objectId' } },
      background: true,
    },
    duplicatePipeline: [
      { $match: { payment: { $type: 'objectId' } } },
      { $group: { _id: '$payment', count: { $sum: 1 } } },
      { $match: { count: { $gt: 1 } } },
      { $count: 'duplicates' },
    ],
  },
];

function parseArgs(argv) {
  const apply = argv.includes('--apply');
  const dryRun = !apply || argv.includes('--dry-run');
  const expectedHostArg = argv.find((a) => a.startsWith('--expected-host='));
  const expectedDbArg = argv.find((a) => a.startsWith('--expected-db='));
  return {
    apply: apply && !argv.includes('--dry-run'),
    dryRun,
    expectedHost: expectedHostArg ? expectedHostArg.split('=')[1] : 'staging-mongodb',
    expectedDb: expectedDbArg ? expectedDbArg.split('=')[1] : 'inquiryexperts_staging',
  };
}

function sameJson(a, b) {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

async function run() {
  const opts = parseArgs(process.argv.slice(2));
  const rawUri = process.env.MONGO_URI || '';
  if (!rawUri) throw new Error('MONGO_URI is not set.');
  const parsed = new URL(rawUri);
  const dbName = parsed.pathname.replace(/^\//, '');
  if (parsed.hostname !== opts.expectedHost || dbName !== opts.expectedDb) {
    throw new Error(`ABORT: connected target ${parsed.hostname}/${dbName} does not match expected ${opts.expectedHost}/${opts.expectedDb}`);
  }

  console.log(`MODE=${opts.apply ? 'APPLY' : 'DRY_RUN'} TARGET=${parsed.hostname}/${dbName}`);
  await mongoose.connect(rawUri, { autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 5000, maxPoolSize: 2 });
  try {
    const db = mongoose.connection.db;
    const collections = new Set((await db.listCollections().toArray()).map((c) => c.name));
    const plan = [];

    for (const target of TARGETS) {
      const colExists = collections.has(target.collection);
      if (!colExists) {
        console.log(`CREATE ${target.collection}.${target.name}: collection does not exist yet (will initialize empty collection + unique partial index; 0 duplicates)`);
        plan.push({ colExists: false, target });
        continue;
      }
      const col = db.collection(target.collection);
      const dupRows = await col.aggregate(target.duplicatePipeline, { maxTimeMS: 10000 }).toArray();
      const dupCount = dupRows[0]?.duplicates || 0;
      if (dupCount > 0) {
        throw new Error(`ABORT ${target.collection}.${target.name}: found ${dupCount} duplicate key group(s); resolve manually before creating unique index`);
      }
      const existing = await col.indexes();
      const sameKey = existing.find((idx) => sameJson(idx.key, target.key));
      if (sameKey) {
        const matches = sameKey.unique === true && sameJson(sameKey.partialFilterExpression, target.options.partialFilterExpression);
        if (!matches) {
          throw new Error(`ABORT ${target.collection}.${target.name}: conflicting index "${sameKey.name}" already exists (unique=${Boolean(sameKey.unique)})`);
        }
        console.log(`OK ${target.collection}.${sameKey.name}: matching unique partial index already exists (0 duplicates)`);
        continue;
      }
      if (existing.some((idx) => idx.name === target.name)) {
        throw new Error(`ABORT ${target.collection}.${target.name}: conflicting index name exists with a different key`);
      }
      console.log(`CREATE ${target.collection}.${target.name}: missing (0 duplicates)`);
      plan.push({ colExists: true, target });
    }

    if (opts.apply) {
      for (const { colExists, target } of plan) {
        if (!colExists) {
          try {
            await db.createCollection(target.collection);
            console.log(`INITIALIZED_COLLECTION ${target.collection}`);
          } catch (err) {
            if (err?.code !== 48) throw err; // NamespaceExists is safe/idempotent
          }
        }
        const created = await db.collection(target.collection).createIndex(target.key, target.options);
        console.log(`CREATED ${target.collection}.${created}`);
      }
      if (plan.length > 0) {
        console.log('ROLLBACK_COMMANDS:');
        for (const { target } of plan) {
          console.log(`  db.${target.collection}.dropIndex("${target.name}")`);
        }
      }
    } else {
      console.log(`DRY_RUN_COMPLETE: ${plan.length} index(es) would be created. Re-run with --apply after approval.`);
    }
  } finally {
    await mongoose.disconnect();
  }
}

run().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
