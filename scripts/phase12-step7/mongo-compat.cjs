const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const mongoose = require('../../mobile/backend/node_modules/mongoose');

const docker = 'E:/Docker/resources/bin/docker.exe';
const root = path.resolve(__dirname, '../..');

async function main() {
  const cid = execFileSync(docker, ['run', '-d', '--rm', '-p', '127.0.0.1:27041:27017', 'mongo:7.0'], {
    encoding: 'utf8',
    windowsHide: true,
  }).trim();
  try {
    for (let i = 0; i < 40; i++) {
      try {
        await mongoose.connect('mongodb://127.0.0.1:27041/step7_mongo_compat', { serverSelectionTimeoutMS: 1000 });
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 500));
      }
    }
    const Offer = require('../../mobile/backend/src/models/Offer');
    const Business = require('../../mobile/backend/src/models/Business');
    await Promise.all([Offer.syncIndexes(), Business.syncIndexes()]);
    const offerIdxs = await Offer.collection.indexes();
    const geoIdx = offerIdxs.find((i) => i.name === 'p12b_city_offer_geo' || JSON.stringify(i.key).includes('2dsphere'));
    const cityId = new mongoose.Types.ObjectId();
    const ownerId = new mongoose.Types.ObjectId();
    const bizId = new mongoose.Types.ObjectId();
    await Business.create({
      _id: bizId,
      slug: 'compat-biz',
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
      description: 'Compat test',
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
    const nearRows = await Offer.aggregate([
      {
        $geoNear: {
          near: { type: 'Point', coordinates: [73, 18] },
          distanceField: 'distanceMeters',
          spherical: true,
          query: { city: cityId, status: 'approved', isActive: true },
        },
      },
    ]);
    const serverInfo = await mongoose.connection.db.admin().serverInfo();
    const result = {
      mongoServerVersion: serverInfo.version,
      mongodbDriverVersion: require('../../mobile/backend/node_modules/mongodb/package.json').version,
      mongooseVersion: mongoose.version,
      offerGeoIndex: geoIdx ? { name: geoIdx.name, version: geoIdx['2dsphereIndexVersion'], key: geoIdx.key } : null,
      geoNearReturned: nearRows.length,
    };
    fs.writeFileSync(path.join(root, 'tmp/phase12-step7/mongo-compat.json'), JSON.stringify(result, null, 2));
    console.log('MONGO_COMPAT:', JSON.stringify(result));
  } finally {
    await mongoose.disconnect().catch(() => {});
    try {
      execFileSync(docker, ['rm', '-f', cid], { stdio: 'ignore', windowsHide: true });
    } catch {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
