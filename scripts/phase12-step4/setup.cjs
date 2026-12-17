// Additive fixture clone; no drops, deletes, external auth, payment, OTP or delivery calls.
const fs = require('node:fs');
const crypto = require('node:crypto');
const m = require('../../mobile/backend/node_modules/mongoose');
const bcrypt = require('../../mobile/backend/node_modules/bcryptjs');
const { validateUri } = require('../phase12/migrate-indexes.cjs');
const { step4Uri } = require('./guards.cjs');
async function main() {
  const source = JSON.parse(fs.readFileSync('tmp/phase12-step2/fixtures.json')).at(-1);
  const database = 'inquiryexperts_phase12_step4_' + Date.now();
  const uri = step4Uri('mongodb://127.0.0.1:27039/' + database);
  await m.connect(validateUri(source.uri), { autoIndex: false, serverSelectionTimeoutMS: 5000 });
  const from = m.connection.db, to = m.connection.getClient().db(database);
  if ((await to.listCollections().toArray()).length) throw Error('Refuse existing target');
  for (const { name } of await from.listCollections().toArray()) {
    if (name.startsWith('system.') || /refreshtoken/i.test(name)) continue;
    await from.collection(name).aggregate([{ $match: {} }, { $out: { db: database, coll: name } }]).toArray();
    for (const spec of await from.collection(name).indexes()) {
      if (spec.name === '_id_') continue;
      const { v, ns, key, ...options } = spec;
      await to.collection(name).createIndex(key, options);
    }
    console.log('Cloned synthetic ' + name);
  }
  const password = crypto.randomBytes(24).toString('base64url');
  const passwordHash = await bcrypt.hash(password, 10);
  const id = () => new m.Types.ObjectId();
  const actors = Array.from({ length: 1000 }, (_, i) => ({ _id: id(), email: `step4-${i}@example.com`, phone: 'step4-synthetic-' + i, name: 'Step4 Synthetic ' + i, passwordHash, isActive: true, isBlocked: false, role: 'user', savedOffers: [] }));
  await to.collection('users').insertMany(actors);
  const business = id(), subscription = id(), plan = id(), payment = id(), chat = id();
  await to.collection('businesses').insertOne({ _id: business, slug:'step4-synthetic-business', name: 'Step4 Synthetic Business', owner: actors[0]._id, city: new m.Types.ObjectId(source.city), isActive: true, verificationStatus: 'verified', location: { type: 'Point', coordinates: [73,18] }, createdAt: new Date() });
  await to.collection('subscriptions').insertOne({ _id: subscription, business, owner: actors[0]._id, plan, payment, status: 'active', startsAt: new Date('2020-01-01'), endsAt: new Date('2030-01-01'), quota: { offerPostingLimit: 10000, maximumActiveOffers: 10000, featuredOfferAllowance: 0, imagesPerOffer: 1 }, usage: { offersPosted: 0, featuredOffersUsed: 0 } });
  await to.collection('adminusers').updateOne({ _id: new m.Types.ObjectId(source.admin) }, { $set: { passwordHash, email:'synthetic-step4@example.com' } });
  const saved = await to.collection('offers').find({ owner: new m.Types.ObjectId(source.owner) }).limit(30).project({ _id: 1 }).toArray();
  await to.collection('users').updateMany({ _id: { $in: actors.map(a => a._id) } }, { $set: { savedOffers: saved.map(a => a._id) } });
  await to.collection('notifications').insertMany(actors.slice(0,20).flatMap(a => Array.from({ length: 25 }, () => ({ _id: id(), user: a._id, type: 'system', title: 'Synthetic', body: 'Local load fixture', createdAt: new Date(), isRead: false }))));
  await to.collection('chats').insertOne({ _id: chat, contextType: 'support', poster: actors[0]._id, applicant: actors[1]._id, unreadCount: { poster: 0, applicant: 0 }, lastMessageAt: new Date() });
  const counts = {};
  for (const name of ['users','offers','workers','payments','servicebookings','transactions','uireleases','notifications']) counts[name] = await to.collection(name).countDocuments();
  fs.mkdirSync('tmp/phase12-step4/private', { recursive: true });
  fs.writeFileSync('tmp/phase12-step4/private/fixture.json', JSON.stringify({ ...source, uri, database, businessWrite: String(business), chat: String(chat), actors: actors.map(a => ({ id: String(a._id), email: a.email })), password, signingKey: crypto.randomBytes(48).toString('hex'), refreshKey: crypto.randomBytes(48).toString('hex'), metricsKey: crypto.randomBytes(32).toString('hex') }));
  fs.writeFileSync('tmp/phase12-step4/dataset.json', JSON.stringify({ sourceRecordsPerMajorCollection: source.n, counts, mongoVersion: (await to.admin().serverInfo()).version, stats: await to.stats(), generatedAt: new Date().toISOString() }, null, 2));
  console.log('Step 4 isolated fixture ready; credentials written only to ignored private directory');
}
main().catch(e => { console.error(JSON.stringify({ name:e.name, code:e.code, codeName:e.codeName, keyPattern:e.keyPattern, stage:'fixture setup' })); process.exitCode = 1; }).finally(() => m.disconnect());
