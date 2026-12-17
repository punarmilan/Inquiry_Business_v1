// Task 8: Runtime compatibility verification across MongoDB 6, MongoDB 7.0, and local MongoDB 8.3.4.
const assert = require('node:assert/strict');
const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const mongoose = require('../../mobile/backend/node_modules/mongoose');

const docker = 'E:/Docker/resources/bin/docker.exe';
const mongodBin = 'C:/Program Files/MongoDB/Server/8.3/bin/mongod.exe';
const root = path.resolve(__dirname, '../..');
const outDir = path.join(root, 'tmp/phase12-step9');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const isPortOpen = (port) =>
  new Promise((resolve) => {
    const s = net.connect(port, '127.0.0.1');
    s.once('connect', () => { s.destroy(); resolve(true); });
    s.once('error', () => resolve(false));
  });

async function waitMongo(uri) {
  for (let i = 0; i < 60; i++) {
    try {
      await mongoose.connect(uri, { serverSelectionTimeoutMS: 1000 });
      return;
    } catch {
      await sleep(500);
    }
  }
  throw new Error('Timed out connecting to ' + uri);
}

async function probeTarget(label, uri) {
  await waitMongo(uri);
  const Offer = require('../../mobile/backend/src/models/Offer');
  const Business = require('../../mobile/backend/src/models/Business');
  const User = require('../../mobile/backend/src/models/User');
  const Category = require('../../mobile/backend/src/models/Category');
  await Promise.all([Offer.syncIndexes(), Business.syncIndexes(), User.syncIndexes(), Category.syncIndexes()]);

  const manifest = require('../phase12/index-manifest.cjs');
  for (const spec of manifest.filter((m) => m.collection === 'offers' || m.collection === 'businesses')) {
    const coll = mongoose.connection.db.collection(spec.collection);
    await coll.createIndex(spec.key, { ...spec.options, name: spec.name });
  }

  const offerIndexes = await Offer.collection.indexes();
  const rawGeoIdx = offerIndexes.find((i) => i.name === 'location_2dsphere');
  const pinnedGeoIdx = offerIndexes.find((i) => i.name === 'p12b_city_offer_geo');
  const cityId = new mongoose.Types.ObjectId();
  const ownerId = new mongoose.Types.ObjectId();
  const bizId = new mongoose.Types.ObjectId();
  await Business.create({
    _id: bizId,
    slug: `compat-${Date.now()}`,
    name: 'Compat Biz',
    category: 'Home',
    phone: '9999999999',
    address: 'Pune Central',
    owner: ownerId,
    city: cityId,
    isActive: true,
    verificationStatus: 'verified',
    location: { type: 'Point', coordinates: [73, 18] },
  });
  await Offer.create({
    business: bizId,
    owner: ownerId,
    subscription: new mongoose.Types.ObjectId(),
    city: cityId,
    title: 'Compat Offer',
    description: 'Step 9 compatibility check',
    category: 'Home',
    address: 'Pune Central',
    originalPrice: 100,
    offerPrice: 80,
    discountPercentage: 20,
    status: 'approved',
    isActive: true,
    startsAt: new Date('2026-01-01'),
    expiresAt: new Date('2030-01-01'),
    location: { type: 'Point', coordinates: [73, 18] },
  });

  const geoRows = await Offer.aggregate([
    {
      $geoNear: {
        near: { type: 'Point', coordinates: [73, 18] },
        key: 'location',
        distanceField: 'distanceMeters',
        spherical: true,
        query: { city: cityId, status: 'approved', isActive: true },
      },
    },
    {
      $lookup: {
        from: 'businesses',
        localField: 'business',
        foreignField: '_id',
        as: 'bizDoc',
      },
    },
  ]);

  const explain = await Offer.collection
    .find({ city: cityId, status: 'approved', isActive: true })
    .sort({ createdAt: -1 })
    .explain('executionStats');
  const serverInfo = await mongoose.connection.db.admin().serverInfo();
  await mongoose.disconnect();

  const row = {
    label,
    serverVersion: serverInfo.version,
    driverVersion: require('../../mobile/backend/node_modules/mongodb/package.json').version,
    mongooseVersion: mongoose.version,
    offerIndexCount: offerIndexes.length,
    defaultGeoIndex: rawGeoIdx ? { name: rawGeoIdx.name, version: rawGeoIdx['2dsphereIndexVersion'] } : null,
    pinnedGeoIndex: pinnedGeoIdx ? { name: pinnedGeoIdx.name, version: pinnedGeoIdx['2dsphereIndexVersion'], key: pinnedGeoIdx.key } : null,
    geoNearLookupCount: geoRows.length,
    bizJoined: Boolean(geoRows[0]?.bizDoc?.[0]?._id),
    explainOk: explain?.ok === 1,
  };
  assert.equal(row.geoNearLookupCount, 1);
  assert.equal(row.bizJoined, true);
  assert.equal(row.pinnedGeoIndex?.version, 3, `Expected pinned p12b_city_offer_geo v3 on ${label}, got ${row.pinnedGeoIndex?.version}`);
  return row;
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const results = [];

  for (const [label, image, port] of [
    ['docker-mongo-6', 'mongo:6', 27042],
    ['docker-mongo-7', 'mongo:7.0', 27043],
  ]) {
    const cid = execFileSync(docker, ['run', '-d', '--rm', '-p', `127.0.0.1:${port}:27017`, image], {
      encoding: 'utf8',
      windowsHide: true,
    }).trim();
    try {
      results.push(await probeTarget(label, `mongodb://127.0.0.1:${port}/step9_compat`));
    } finally {
      await mongoose.disconnect().catch(() => {});
      try { execFileSync(docker, ['rm', '-f', cid], { stdio: 'ignore', windowsHide: true }); } catch {}
    }
  }

  // Test ephemeral local host mongod 8.3.4 in clean temp dbpath
  const hostDbDir = path.join(outDir, 'mongo834-compat-db');
  fs.rmSync(hostDbDir, { recursive: true, force: true });
  fs.mkdirSync(hostDbDir, { recursive: true });
  let hostProc = null;
  try {
    if (!(await isPortOpen(27044))) {
      hostProc = spawn(
        mongodBin,
        [
          '--bind_ip', '127.0.0.1',
          '--port', '27044',
          '--dbpath', hostDbDir,
          '--wiredTigerCacheSizeGB', '0.25',
          '--quiet',
          '--logpath', path.join(outDir, 'mongod-834-compat.log'),
        ],
        { cwd: root, windowsHide: true, stdio: 'ignore' }
      );
      results.push(await probeTarget('host-mongo-8.3.4', 'mongodb://127.0.0.1:27044/step9_compat'));
    }
  } finally {
    await mongoose.disconnect().catch(() => {});
    if (hostProc && hostProc.exitCode === null) {
      hostProc.kill('SIGTERM');
      await new Promise((r) => {
        hostProc.once('exit', r);
        setTimeout(() => { if (hostProc.exitCode === null) try { hostProc.kill('SIGKILL'); } catch {} r(); }, 6000).unref();
      });
    }
    fs.rmSync(hostDbDir, { recursive: true, force: true });
  }

  fs.writeFileSync(path.join(outDir, 'mongo-compat-matrix.json'), JSON.stringify(results, null, 2));
  console.log('MONGO_COMPAT_MATRIX:', JSON.stringify(results));
}

main().catch((err) => {
  console.error('MONGO_COMPAT_MATRIX_ERR:', err);
  process.exitCode = 1;
});
