const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const backend = createRequire(path.resolve(__dirname, '../../mobile/backend/package.json'));
const mongoose = backend('mongoose');
const Offer = backend('./src/models/Offer');
const Setting = backend('./src/models/Setting');
const expectedIds = ['6aa7a95b4974ad4d346d861c', '6aa256156ba113451ffe3849', '6a954447298ce8943cebf70f', '6aa25ef06ba113451ffe3a1a', '6a954532298ce8943cebf74f', '6a953d338864ae757e1643c7'];
const expiresAt = new Date('2026-11-29T23:59:59.999+05:30');
const receiptPath = path.join(__dirname, 'receipt.json');
async function main() {
  await mongoose.connect(backend('./src/config/env').mongoUri);
  const setting = await Setting.findOne({ key: 'offers_home_showcase' }).select('value').lean();
  const selectedIds = [...new Set((setting?.value?.trendingOfferIds || []).map(String))];
  if (selectedIds.length !== 6 || selectedIds.some((id) => !expectedIds.includes(id))) throw new Error('The showcase selection changed; review before renewing.');
  if (expiresAt <= new Date()) throw new Error('The requested renewal end date has passed.');
  const offers = await Offer.find({ _id: { $in: selectedIds } }).select('title status isActive startsAt expiresAt').lean();
  if (offers.length !== 6 || offers.some((offer) => offer.status !== 'approved' || !offer.isActive)) throw new Error('The previous six active, approved offers could not be verified.');
  const receipt = { renewed: false, requestedAt: new Date().toISOString(), localExpiry: '29 November 2026, 23:59:59 IST', expiresAt: expiresAt.toISOString(), original: offers.map((offer) => ({ id: String(offer._id), title: offer.title, startsAt: offer.startsAt, expiresAt: offer.expiresAt })), updated: [] };
  const save = () => fs.writeFileSync(receiptPath, JSON.stringify(receipt, null, 2) + '\n');
  save();
  for (const offer of offers) {
    const result = await Offer.updateOne({ _id: offer._id, status: 'approved', isActive: true, expiresAt: offer.expiresAt }, { $set: { expiresAt } }, { runValidators: true });
    if (result.matchedCount !== 1) throw new Error('An offer changed during renewal; completed updates are recorded in the receipt.');
    receipt.updated.push(String(offer._id)); save();
  }
  const query = '?latitude=18.647346&longitude=73.763773&cityId=6a91496e552e0dd7053ca0d3&radiusKm=10';
  const response = await fetch(`http://127.0.0.1:5000/offers/home-showcase${query}`, { signal: AbortSignal.timeout(5000) });
  const showcase = await response.json();
  const visible = showcase.trendingOffers?.map((offer) => String(offer._id)) || [];
  if (!response.ok || visible.length !== 6 || selectedIds.some((id) => !visible.includes(id))) throw new Error(`Renewed offers are not all visible in Trending: ${visible.length}/6.`);
  if (visible.some((id, index) => id !== selectedIds[index])) throw new Error('Trending order changed unexpectedly.');
  const nearbyResponse = await fetch(`http://127.0.0.1:5000/offers/nearby${query}`, { signal: AbortSignal.timeout(5000) });
  const nearby = await nearbyResponse.json();
  receipt.renewed = true; receipt.verifiedAt = new Date().toISOString(); receipt.visibleTrendingIds = visible; receipt.nearbyCount = nearby.data?.length || 0; save();
  console.log(JSON.stringify({ renewed: offers.length, localExpiry: receipt.localExpiry, visibleTrendingCards: visible.length, nearbyOffers: receipt.nearbyCount, orderPreserved: true }));
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; }).finally(() => mongoose.disconnect());
