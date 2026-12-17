const mongoose = require('mongoose');
const Setting = require('../models/Setting');
const Offer = require('../models/Offer');
const asyncHandler = require('../utils/asyncHandler');

const getHomeShowcase = asyncHandler(async (req, res) => {
  const cityId = req.query.cityId ? String(req.query.cityId) : '';
  const longitude = Number(req.query.longitude);
  const latitude = Number(req.query.latitude);
  const radiusKm = Math.min(Number(req.query.radiusKm || 10), 25);

  const loadShowcase = async () => {
    const setting = await Setting.findOne({ key: 'offers_home_showcase' }).select('value').lean();
    if (!setting) {
      return { success: true, configured: false, banner: null, trendingOffers: [] };
    }

    const ids = (setting.value?.trendingOfferIds || []).filter((id) => mongoose.Types.ObjectId.isValid(id));
    if (!ids.length) {
      return { success: true, configured: true, banner: setting.value.banner, trendingOffers: [] };
    }
    const now = new Date();
    const query = {
      _id: { $in: ids.map((id) => new mongoose.Types.ObjectId(id)) },
      status: 'approved', isActive: true,
      startsAt: { $lte: now }, expiresAt: { $gte: now },
    };
    if (cityId) query.city = new mongoose.Types.ObjectId(cityId);
    const found = await Offer.aggregate([
      { $geoNear: {
        key: 'location',
        near: { type: 'Point', coordinates: [longitude, latitude] },
        distanceField: 'distanceMeters', maxDistance: radiusKm * 1000,
        spherical: true, query,
      } },
      { $lookup: { from: 'cities', localField: 'city', foreignField: '_id', as: 'cityDocument' } },
      { $unwind: '$cityDocument' },
      { $match: { 'cityDocument.isActive': true, 'cityDocument.offersEnabled': true } },
      { $lookup: { from: 'businesses', localField: 'business', foreignField: '_id', as: 'businessDocument' } },
      { $unwind: '$businessDocument' },
      { $match: { 'businessDocument.isActive': true, 'businessDocument.verificationStatus': 'verified' } },
      { $addFields: { distanceKm: { $round: [{ $divide: ['$distanceMeters', 1000] }, 1] } } },
      { $project: { analytics: 0, moderatedBy: 0, moderationReason: 0, 'businessDocument.verificationNote': 0 } },
    ]);
    // Older showcase settings may still contain photo-only offers. Show only
    // finished user posters in these slots.
    const posters = found.filter((offer) =>
      (offer.cardDesign?.canvas?.width > 0 && offer.cardDesign?.canvas?.height > 0 && offer.cardDesign?.canvas?.elements?.length > 0)
      || (offer.cardDesign?.templateId === 'poster-upload' && offer.imageUrls?.[0])
    );
    // Keep the order set by the admin, not geo distance.
    const order = new Map(ids.map((id, index) => [String(id), index]));
    posters.sort((a, b) => order.get(String(a._id)) - order.get(String(b._id)));
    return { success: true, configured: true, banner: setting.value.banner, trendingOffers: posters };
  };

  // Public curated showcase: short 5s TTL + settings fence keeps admin edits immediate
  // while protecting Mongo from identical hot-spot bursts; live expiresAt is rechecked below.
  const result = await require('../services/cacheService').catalogs.remember(
    'settings',
    { showcase: true, cityId, longitude, latitude, radiusKm },
    loadShowcase,
    5000
  );

  const nowMs = Date.now();
  const trendingOffers = Array.isArray(result.trendingOffers)
    ? result.trendingOffers.filter((offer) => !offer.expiresAt || new Date(offer.expiresAt).getTime() >= nowMs)
    : [];
  res.json({ ...result, trendingOffers });
});

module.exports = { getHomeShowcase };
