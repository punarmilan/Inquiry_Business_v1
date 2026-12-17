const catalog = require('../utils/catalog');
const bcrypt = require('bcryptjs');
const City = require('../models/City');
const Business = require('../models/Business');
const Offer = require('../models/Offer');
const Plan = require('../models/Plan');
const Subscription = require('../models/Subscription');
const Payment = require('../models/Payment');
const ServiceCategory = require('../models/ServiceCategory');
const Worker = require('../models/Worker');
const ProviderApplication = require('../models/ProviderApplication');
const ServiceBooking = require('../models/ServiceBooking');
const OfferTemplate = require('../models/OfferTemplate');
const TemplateAsset = require('../models/TemplateAsset');
const TemplateSticker = require('../models/TemplateSticker');
const User = require('../models/User');
const Notification = require('../models/Notification');
const Report = require('../models/Report');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { getPagination, paginatedResponse } = require('../utils/pagination');
const { isStrongPassword, PASSWORD_POLICY_MESSAGE } = require('../validators/password.validator');
const {
  acquireProvider,
  releaseProviderIfIdle,
  setManualAvailability,
} = require('../services/providerAvailabilityService');
const {
  deleteTemplateAssetFromCloudinary,
  uploadTemplateAssetToCloudinary,
} = require('../services/cloudinaryTemplateAssetService');

// No socket server on this service — this only persists the notification for the mobile
// app to pick up on its next fetch, unlike mobile-backend's notifyUser which also pushes
// live over Socket.IO. Best-effort: an admin action must never fail because of this.
const notifyUser = ({ userId, type, title, body, data }) =>
  Notification.create({ user: userId, type, title, body, data }).catch(() => {});

const isTemplateObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const numberOr = (value, fallback) => typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const normalizeTemplatePayload = (payload) => {
  if (!isTemplateObject(payload?.canvas) || !Array.isArray(payload.canvas.elements)) return payload;
  const canvas = payload.canvas;
  const width = numberOr(canvas.width, 1080);
  const height = numberOr(canvas.height, 1350);
  return {
    ...payload,
    canvas: {
      ...canvas,
      elements: canvas.elements.map((element, index) => {
        if (!isTemplateObject(element)) return element;
        const position = isTemplateObject(element.position) ? element.position : {};
        const size = isTemplateObject(element.size) ? element.size : {};
        const content = isTemplateObject(element.content) ? element.content : {};
        const x = numberOr(element.x, numberOr(position.x, 0));
        const y = numberOr(element.y, numberOr(position.y, 0));
        const elementWidth = numberOr(element.width, numberOr(size.width, width * 0.8));
        const elementHeight = numberOr(element.height, numberOr(size.height, 80));
        const field = typeof element.field === 'string' ? element.field : typeof element.key === 'string' ? element.key : typeof content.field === 'string' ? content.field : undefined;
        const imageUrl = typeof element.imageUrl === 'string' ? element.imageUrl : typeof element.src === 'string' ? element.src : typeof content.src === 'string' ? content.src : undefined;
        const text = typeof element.content === 'string' ? element.content : typeof element.text === 'string' ? element.text : typeof content.text === 'string' ? content.text : undefined;
        return {
          ...element,
          id: typeof element.id === 'string' && element.id ? element.id : `layer-${index + 1}`,
          x, y, width: elementWidth, height: elementHeight,
          position: { x, y }, size: { width: elementWidth, height: elementHeight },
          ...(field ? { field, key: field } : {}),
          ...(imageUrl ? { imageUrl, src: imageUrl } : {}),
          ...(text !== undefined ? { text } : {}),
        };
      }),
    },
  };
};

const readFields = require('../utils/readFields');
const paginated = async ({ model, filter = {}, query, populate = [], sort = { createdAt: -1, _id: -1 } }) => {
  populate = populate.map(item => typeof item === 'string' && readFields.populate[item] ? { path: item, select: readFields.populate[item] } : item);
  const select = readFields.byModel[model.modelName];
  if (query.paginationMode === 'cursor' || query.cursor) return require('../utils/historyPagination').findPage(model, filter, query, populate, { ...sort, _id: sort._id || -1 }, { select, lean: true });
  const { page, limit, skip } = getPagination(query);
  let cursor = model.find(filter).sort(sort).skip(skip).limit(limit).lean();
  if (select) cursor = cursor.select(select);
  populate.forEach((item) => (cursor = cursor.populate(item)));
  const [data, total] = await Promise.all([cursor, model.countDocuments(filter)]);
  return paginatedResponse({ data, total, page, limit });
};

const normalizeLocalities = (localities = []) => {
  const unique = new Map();
  localities.forEach((value) => {
    const clean = value.trim().replace(/\s+/g, ' ');
    if (clean) unique.set(clean.toLocaleLowerCase('en-IN'), clean);
  });
  return [...unique.values()].sort((a, b) => a.localeCompare(b, 'en-IN'));
};
const normalizeLocalityImages = (images = [], localities = []) => {
  const allowed = new Set(localities.map((value) => value.toLocaleLowerCase('en-IN')));
  const unique = new Map();
  (Array.isArray(images) ? images : []).forEach((item) => {
    const name = String(item?.name || '').trim().replace(/\s+/g, ' ');
    const imageUrl = String(item?.imageUrl || '').trim();
    const key = name.toLocaleLowerCase('en-IN');
    if (name && imageUrl && allowed.has(key)) unique.set(key, { name, imageUrl });
  });
  return [...unique.values()].sort((a, b) => a.name.localeCompare(b.name, 'en-IN'));
};
const normalizeProviderPhone = (phone) => {
  const value = String(phone || '').replace(/[\s-]/g, '');
  if (/^0\d{9}$/.test(value)) return value;
  return /^\d{10}$/.test(value) ? `+91${value}` : value;
};
const normalizeArea = (value) => String(value || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-IN');

const listCities = asyncHandler(async (_req, res) => {
  const cities = await catalog(City.find().sort({ name: 1 }).lean());
  const ids = cities.map(city => city._id);
  const grouped = async (Model) => Model.aggregate([
    { $match: { city: { $in: ids } } }, { $group: { _id: '$city', count: { $sum: 1 } } },
  ]);
  const groups = ids.length ? await Promise.all([
    grouped(Business), grouped(Offer), grouped(Worker), grouped(ServiceBooking),
    ServiceCategory.aggregate([
      { $match: { cityAvailability: { $in: ids } } },
      { $project: { cities: { $setIntersection: [{ $ifNull: ['$cityAvailability', []] }, ids] } } },
      { $unwind: '$cities' }, { $group: { _id: '$cities', count: { $sum: 1 } } },
    ]),
  ]) : [];
  const totals = new Map();
  for (const rows of groups) for (const row of rows) totals.set(String(row._id), (totals.get(String(row._id)) || 0) + row.count);
  res.json({ success: true, data: cities.map(city => ({ ...city, dependentCount: totals.get(String(city._id)) || 0 })) });
});

const createCity = asyncHandler(async (req, res) => {
  const localities = normalizeLocalities(req.body.localities);
  const city = await City.create({
    ...req.body,
    localities,
    localityImages: normalizeLocalityImages(req.body.localityImages, localities),
    center: { type: 'Point', coordinates: [req.body.longitude, req.body.latitude] },
  });
  res.status(201).json({ success: true, city });
});
const updateCity = asyncHandler(async (req, res) => {
  const payload = { ...req.body };
  if (payload.localities) {
    payload.localities = normalizeLocalities(payload.localities);
    payload.localityImages = normalizeLocalityImages(payload.localityImages, payload.localities);
  } else if (payload.localityImages) {
    const current = await City.findById(req.params.id).select('localities');
    payload.localityImages = normalizeLocalityImages(payload.localityImages, current?.localities || []);
  }
  if (payload.longitude !== undefined) payload.center = { type: 'Point', coordinates: [payload.longitude, payload.latitude] };
  delete payload.longitude; delete payload.latitude;
  const city = await City.findByIdAndUpdate(req.params.id, { $set: payload }, { new: true, runValidators: true });
  if (!city) throw new ApiError(404, 'City not found', 'CITY_NOT_FOUND');
  res.json({ success: true, city });
});
const deleteCity = asyncHandler(async (req, res) => {
  const city = await City.findById(req.params.id);
  if (!city) throw new ApiError(404, 'City not found', 'CITY_NOT_FOUND');
  const dependentCount = await Promise.all([
    Business.countDocuments({ city: city._id }), Offer.countDocuments({ city: city._id }),
    Worker.countDocuments({ city: city._id }), ServiceBooking.countDocuments({ city: city._id }),
    ProviderApplication.countDocuments({ city: city._id }),
    ServiceCategory.countDocuments({ cityAvailability: city._id }),
  ]).then((counts) => counts.reduce((sum, count) => sum + count, 0));
  const forceDelete = String(req.query.force || '').toLowerCase() === 'true';
  if (dependentCount && !forceDelete) {
    throw new ApiError(409, 'City has related records. Confirm cascade deletion to permanently remove them.', 'CITY_HAS_DEPENDENCIES');
  }
  if (forceDelete) {
    const [businesses, bookings] = await Promise.all([
      Business.find({ city: city._id }).select('_id'),
      ServiceBooking.find({ city: city._id }).select('_id'),
    ]);
    const businessIds = businesses.map((item) => item._id);
    const bookingIds = bookings.map((item) => item._id);
    await Promise.all([
      Offer.deleteMany({ city: city._id }),
      Subscription.deleteMany({ business: { $in: businessIds } }),
      Payment.deleteMany({ $or: [{ business: { $in: businessIds } }, { booking: { $in: bookingIds } }] }),
      Business.deleteMany({ city: city._id }),
      Worker.deleteMany({ city: city._id }),
      ProviderApplication.deleteMany({ city: city._id }),
      ServiceBooking.deleteMany({ city: city._id }),
      ServiceCategory.updateMany({ cityAvailability: city._id }, { $pull: { cityAvailability: city._id } }),
    ]);
  }
  await city.deleteOne();
  res.json({ success: true, city });
});

const listWorkers = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.cityId) filter.city = req.query.cityId;
  if (req.query.status) filter.verificationStatus = req.query.status;
  if (typeof req.query.isActive === 'boolean') filter.isActive = req.query.isActive;
  if (req.query.search?.trim()) {
    const pattern = new RegExp(req.query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const [cities, categories] = await Promise.all([
      City.find({ name: pattern }).select('_id').lean(),
      ServiceCategory.find({ name: pattern }).select('_id').lean(),
    ]);
    filter.$or = [
      { name: pattern }, { phone: pattern }, { whatsapp: pattern },
      { city: { $in: cities.map((city) => city._id) } },
      { categories: { $in: categories.map((category) => category._id) } },
    ];
  }
  res.json({ success: true, ...(await paginated({ model: Worker, filter, query: req.query, populate: ['city', 'categories', 'user'], sort: { createdAt: -1, _id: -1 } })) });
});
const listProviderApplications = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.status) filter.status = req.query.status;
  if (req.query.cityId) filter.city = req.query.cityId;
  if (req.query.search) {
    const search = String(req.query.search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(search, 'i');
    filter.$or = [{ name: pattern }, { phone: pattern }, { email: pattern }];
  }
  res.json({
    success: true,
    ...(await paginated({ model: ProviderApplication, filter, query: req.query, populate: ['city', 'categories', 'reviewedBy', 'approvedUser', 'approvedWorker'] })),
  });
});
const approveProviderApplication = asyncHandler(async (req, res) => {
  const application = await ProviderApplication.findById(req.params.id).populate(['city', 'categories']);
  if (!application) throw new ApiError(404, 'Provider application not found', 'PROVIDER_APPLICATION_NOT_FOUND');
  if (application.status === 'approved' && application.approvedWorker) return res.json({ success: true, application });
  if (application.status !== 'pending') throw new ApiError(409, 'Only pending applications can be approved', 'PROVIDER_APPLICATION_NOT_PENDING');

  const providerPhone = normalizeProviderPhone(application.phone);
  if (!isStrongPassword(req.body.password)) throw new ApiError(422, PASSWORD_POLICY_MESSAGE, 'PROVIDER_PASSWORD_INVALID');
  const existingUser = await User.findOne({ phone: { $in: [providerPhone, providerPhone.replace(/^\+91/, '')] } });
  if (existingUser) throw new ApiError(409, 'This phone number already belongs to an account', 'PROVIDER_PHONE_IN_USE');

  const user = await User.create({
    name: application.name,
    phone: providerPhone,
    email: application.email || undefined,
    passwordHash: await bcrypt.hash(String(req.body.password), 12),
    role: 'worker', accountType: 'worker', isActive: true, termsAccepted: true, termsAcceptedAt: new Date(),
  });
  try {
    const worker = await Worker.create({
      user: user._id, name: application.name, phone: providerPhone,
      city: application.city._id, categories: application.categories.map((category) => category._id),
      experienceYears: application.experienceYears, serviceAreas: application.serviceAreas,
      availability: 'offline', isActive: true, verificationStatus: 'verified',
    });
    application.status = 'approved';
    application.reviewedBy = req.admin._id;
    application.reviewedAt = new Date();
    application.approvedUser = user._id;
    application.approvedWorker = worker._id;
    application.rejectionReason = '';
    await application.save();
    return res.json({ success: true, application: await application.populate(['city', 'categories', 'approvedWorker']) });
  } catch (error) {
    await User.deleteOne({ _id: user._id, role: 'worker' });
    throw error;
  }
});
const rejectProviderApplication = asyncHandler(async (req, res) => {
  const application = await ProviderApplication.findById(req.params.id);
  if (!application) throw new ApiError(404, 'Provider application not found', 'PROVIDER_APPLICATION_NOT_FOUND');
  if (application.status !== 'pending') throw new ApiError(409, 'Only pending applications can be rejected', 'PROVIDER_APPLICATION_NOT_PENDING');
  application.status = 'rejected'; application.rejectionReason = String(req.body.reason || '').trim();
  application.reviewedBy = req.admin._id; application.reviewedAt = new Date();
  await application.save();
  res.json({ success: true, application });
});
const createWorker = asyncHandler(async (req, res) => {
  const providerPhone = normalizeProviderPhone(req.body.phone);
  const providerWhatsapp = normalizeProviderPhone(req.body.whatsapp || '');
  const [city, categoryCount, existingWorker] = await Promise.all([
    City.findById(req.body.cityId),
    ServiceCategory.countDocuments({ _id: { $in: req.body.categoryIds }, isActive: true }),
    Worker.findOne({ phone: providerPhone }),
  ]);
  if (!city?.isActive || !city.servicesEnabled) throw new ApiError(422, 'Worker city must have services enabled', 'WORKER_CITY_UNAVAILABLE');
  if (categoryCount !== req.body.categoryIds.length) throw new ApiError(422, 'One or more service categories are invalid', 'WORKER_CATEGORY_INVALID');
  if (existingWorker) throw new ApiError(409, 'A provider with this phone already exists', 'WORKER_PHONE_IN_USE');
  const worker = await Worker.create({
    name: req.body.name, photoUrl: req.body.photoUrl, phone: providerPhone, whatsapp: providerWhatsapp,
    city: req.body.cityId, categories: req.body.categoryIds, experienceYears: req.body.experienceYears,
    serviceAreas: req.body.serviceAreas || [], availability: 'available', isActive: req.body.isActive ?? true,
    verificationStatus: 'verified', internalNotes: req.body.internalNotes,
  });
  return res.status(201).json({ success: true, worker: await worker.populate(['city', 'categories']) });
});
const updateWorker = asyncHandler(async (req, res) => {
  const worker = await Worker.findById(req.params.id).select('+internalNotes');
  if (!worker) throw new ApiError(404, 'Worker not found', 'WORKER_NOT_FOUND');
  if (req.body.cityId) {
    const city = await City.findOne({ _id: req.body.cityId, isActive: true, servicesEnabled: true });
    if (!city) throw new ApiError(422, 'Worker city must have services enabled', 'WORKER_CITY_UNAVAILABLE');
    worker.city = req.body.cityId;
  }
  if (req.body.categoryIds) worker.categories = req.body.categoryIds;
  if (req.body.phone !== undefined) worker.phone = normalizeProviderPhone(req.body.phone);
  if (req.body.whatsapp !== undefined) worker.whatsapp = normalizeProviderPhone(req.body.whatsapp);
  if (req.body.availability !== undefined) {
    const result = await setManualAvailability(worker._id, req.body.availability);
    if (!result.provider) {
      throw new ApiError(409, 'A provider with an active booking must remain busy', 'PROVIDER_HAS_ACTIVE_BOOKING');
    }
  }
  ['name', 'photoUrl', 'experienceYears', 'serviceAreas', 'isActive', 'verificationStatus', 'internalNotes'].forEach(
    (key) => req.body[key] !== undefined && (worker[key] = req.body[key])
  );
  await worker.save();
  if (worker.user) await User.updateOne({ _id: worker.user }, { $set: { name: worker.name, isActive: worker.isActive } });
  res.json({ success: true, worker: await Worker.findById(worker._id).select('+internalNotes') });
});
const deleteWorker = asyncHandler(async (req, res) => {
  const worker = await Worker.findByIdAndUpdate(
    req.params.id,
    { $set: { isActive: false, availability: 'offline' } },
    { new: true }
  );
  if (!worker) throw new ApiError(404, 'Worker not found', 'WORKER_NOT_FOUND');
  if (worker.user) await User.updateOne({ _id: worker.user }, { $set: { isActive: false } });
  res.json({ success: true, worker });
});
const hardDeleteWorker = asyncHandler(async (req, res) => {
  const worker = await Worker.findById(req.params.id);
  if (!worker) throw new ApiError(404, 'Provider not found', 'WORKER_NOT_FOUND');
  const linkedBooking = await ServiceBooking.exists({
    $or: [{ worker: worker._id }, { 'dispatchedProviders.provider': worker._id }],
  });
  if (linkedBooking) {
    throw new ApiError(409, 'This provider has booking history. Deactivate the provider to preserve booking and payment records.', 'WORKER_HAS_BOOKINGS');
  }

  // Assignment reserves a provider by setting availability to busy before it
  // saves the booking. Refuse deletion if an assignment won that race.
  const deleted = await Worker.findOneAndDelete({ _id: worker._id, availability: { $ne: 'busy' } });
  if (!deleted) {
    throw new ApiError(409, 'This provider is busy or has changed. Refresh the list and finish any assignment before deleting.', 'WORKER_DELETE_CONFLICT');
  }
  await Promise.all([
    User.updateMany({ savedProviders: deleted._id }, { $pull: { savedProviders: deleted._id } }),
    ProviderApplication.updateMany({ approvedWorker: deleted._id }, { $unset: { approvedWorker: '' } }),
    ...(deleted.user ? [User.updateOne({ _id: deleted.user }, { $set: { isActive: false } })] : []),
  ]);
  res.json({ success: true, deletedId: req.params.id });
});

const listServiceCategories = asyncHandler(async (_req, res) =>
  res.json({ success: true, data: await catalog(ServiceCategory.find().populate('cityAvailability', 'name state').sort({ sortOrder: 1, name: 1 })) })
);
const createServiceCategory = asyncHandler(async (req, res) => {
  const category = await ServiceCategory.create(req.body);
  res.status(201).json({ success: true, category });
});
const updateServiceCategory = asyncHandler(async (req, res) => {
  const category = await ServiceCategory.findByIdAndUpdate(req.params.id, { $set: req.body }, { new: true, runValidators: true });
  if (!category) throw new ApiError(404, 'Service category not found', 'SERVICE_CATEGORY_NOT_FOUND');
  res.json({ success: true, category });
});
const deleteServiceCategory = asyncHandler(async (req, res) => {
  const category = await ServiceCategory.findById(req.params.id);
  if (!category) throw new ApiError(404, 'Service category not found', 'SERVICE_CATEGORY_NOT_FOUND');
  const dependentCount = await Promise.all([
    Worker.countDocuments({ categories: category._id }), ServiceBooking.countDocuments({ category: category._id }),
    ProviderApplication.countDocuments({ categories: category._id }),
  ]).then((counts) => counts.reduce((sum, count) => sum + count, 0));
  if (dependentCount) throw new ApiError(409, 'Category has related records. Deactivate it instead of permanently deleting it.', 'CATEGORY_HAS_DEPENDENCIES');
  await category.deleteOne();
  res.json({ success: true, category });
});

const listBusinesses = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.cityId) filter.city = req.query.cityId;
  if (req.query.status) filter.verificationStatus = req.query.status;
  res.json({ success: true, ...(await paginated({ model: Business, filter, query: req.query, populate: ['owner', 'city'] })) });
});
const moderateBusiness = asyncHandler(async (req, res) => {
  const business = await Business.findById(req.params.id);
  if (!business) throw new ApiError(404, 'Business not found', 'BUSINESS_NOT_FOUND');
  if (req.body.verificationStatus !== undefined) business.verificationStatus = req.body.verificationStatus;
  if (req.body.verificationNote !== undefined) business.verificationNote = req.body.verificationNote;
  if (req.body.isActive !== undefined) business.isActive = req.body.isActive;
  business.moderatedAt = new Date();
  business.moderatedBy = req.admin._id;
  if (business.verificationStatus === 'verified') {
    business.verifiedAt = new Date();
    business.verificationNote = '';
  } else {
    business.verifiedAt = null;
  }
  await business.save();
  if (business.verificationStatus === 'verified') {
    notifyUser({ userId: business.owner, type: 'business_approved', title: 'Business profile approved', body: `${business.name} is approved. You can now post offers.`, data: { businessId: business._id.toString() } });
  } else if (business.verificationStatus === 'rejected') {
    notifyUser({ userId: business.owner, type: 'business_rejected', title: 'Business profile needs changes', body: business.verificationNote || 'Please update your business profile and resubmit it.', data: { businessId: business._id.toString() } });
  }
  res.json({ success: true, business });
});
const hardDeleteBusiness = asyncHandler(async (req, res) => {
  const business = await Business.findById(req.params.id);
  if (!business) throw new ApiError(404, 'Business not found', 'BUSINESS_NOT_FOUND');
  const dependentCount = await Promise.all([
    Offer.countDocuments({ business: business._id }),
    Subscription.countDocuments({ business: business._id }),
    Payment.countDocuments({ business: business._id }),
  ]).then((counts) => counts.reduce((sum, count) => sum + count, 0));
  if (dependentCount) {
    throw new ApiError(409, 'Business has offers, subscriptions, or payments. Soft delete it to preserve those records.', 'BUSINESS_HAS_DEPENDENCIES');
  }
  await Report.deleteMany({ targetType: 'business', targetId: business._id });
  await business.deleteOne();
  res.json({ success: true, deletedId: req.params.id });
});

const listOffers = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.cityId) filter.city = req.query.cityId;
  if (req.query.search) filter.title = { $regex: req.query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
  if (req.query.search) filter.title = { $regex: req.query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
  if (req.query.status === 'live') Object.assign(filter, { status: 'approved', isActive: true, startsAt: { $lte: new Date() }, expiresAt: { $gte: new Date() } });
  else if (req.query.status === 'expired') filter.expiresAt = { $lt: new Date() };
  else if (req.query.status === 'featured') filter.isFeatured = true;
  else if (req.query.status) filter.status = req.query.status;
  res.json({ success: true, ...(await paginated({ model: Offer, filter, query: req.query, populate: ['business', 'owner', 'city', 'subscription'] })) });
});
const moderateOffer = asyncHandler(async (req, res) => {
  const offer = await Offer.findById(req.params.id);
  if (!offer) throw new ApiError(404, 'Offer not found', 'OFFER_NOT_FOUND');
  if (req.body.action === 'approve') { offer.status = 'approved'; offer.isActive = true; offer.moderationReason = ''; }
  if (req.body.action === 'reject') {
    if (!req.body.reason) throw new ApiError(422, 'Rejection reason is required', 'REJECTION_REASON_REQUIRED');
    offer.status = 'rejected'; offer.moderationReason = req.body.reason;
  }
  if (req.body.action === 'suspend') { offer.status = 'suspended'; offer.isActive = false; offer.moderationReason = req.body.reason || ''; }
  if (req.body.action === 'restore') { offer.status = 'approved'; offer.isActive = true; offer.moderationReason = ''; }
  if (req.body.action === 'feature') {
    if (!req.body.featuredUntil || new Date(req.body.featuredUntil) <= new Date()) throw new ApiError(422, 'A future featuredUntil is required', 'FEATURE_DATE_REQUIRED');
    offer.isFeatured = true; offer.featuredUntil = req.body.featuredUntil; offer.priorityRank = req.body.priorityRank || 1;
  }
  if (req.body.action === 'unfeature') { offer.isFeatured = false; offer.featuredUntil = null; offer.priorityRank = 0; }
  offer.moderatedBy = req.admin._id; offer.moderatedAt = new Date();
  await offer.save();
  if (req.body.action === 'approve' || req.body.action === 'restore') {
    notifyUser({ userId: offer.owner, type: 'offer_approved', title: req.body.action === 'restore' ? 'Offer restored' : 'Offer approved', body: `"${offer.title}" is now live.`, data: { offerId: offer._id.toString() } });
  } else if (req.body.action === 'reject') {
    notifyUser({ userId: offer.owner, type: 'offer_rejected', title: 'Offer rejected', body: offer.moderationReason, data: { offerId: offer._id.toString() } });
  }
  res.json({ success: true, offer });
});

const hardDeleteOffer = asyncHandler(async (req, res) => {
  const offer = await Offer.findById(req.params.id);
  if (!offer) throw new ApiError(404, 'Offer not found', 'OFFER_NOT_FOUND');
  await Promise.all([
    User.collection.updateMany({ savedOffers: offer._id }, { $pull: { savedOffers: offer._id } }),
    Report.deleteMany({ targetType: 'offer', targetId: offer._id }),
  ]);
  await offer.deleteOne();
  res.json({ success: true, deletedId: req.params.id });
});

const listOfferTemplates = asyncHandler(async (_req, res) => {
  const templates = await catalog(OfferTemplate.find().sort({ sortOrder: 1, createdAt: -1 }));
  res.json({ success: true, data: templates });
});
const createOfferTemplate = asyncHandler(async (req, res) => {
  const duplicate = await OfferTemplate.exists({ slug: req.body.slug });
  if (duplicate) throw new ApiError(409, 'A template with this slug already exists', 'TEMPLATE_SLUG_EXISTS');
  const template = await OfferTemplate.create({ ...normalizeTemplatePayload(req.body), createdBy: req.admin._id, updatedBy: req.admin._id });
  res.status(201).json({ success: true, template });
});
const updateOfferTemplate = asyncHandler(async (req, res) => {
  const template = await OfferTemplate.findById(req.params.id);
  if (!template) throw new ApiError(404, 'Offer template not found', 'TEMPLATE_NOT_FOUND');
  if (req.body.slug && req.body.slug !== template.slug && await OfferTemplate.exists({ slug: req.body.slug, _id: { $ne: template._id } })) {
    throw new ApiError(409, 'A template with this slug already exists', 'TEMPLATE_SLUG_EXISTS');
  }
  Object.assign(template, normalizeTemplatePayload(req.body));
  template.version = (template.version || 1) + 1;
  template.updatedBy = req.admin._id;
  await template.save();
  res.json({ success: true, template });
});
const deleteOfferTemplate = asyncHandler(async (req, res) => {
  const template = await OfferTemplate.findById(req.params.id);
  if (!template) throw new ApiError(404, 'Offer template not found', 'TEMPLATE_NOT_FOUND');
  template.isActive = false;
  template.updatedBy = req.admin._id;
  template.version = (template.version || 1) + 1;
  await template.save();
  res.json({ success: true, template });
});

const listTemplateStickers = asyncHandler(async (_req, res) => {
  const stickers = await catalog(TemplateSticker.find().sort({ sortOrder: 1, createdAt: -1 }));
  res.json({ success: true, data: stickers });
});
const createTemplateSticker = asyncHandler(async (req, res) => {
  const duplicate = await TemplateSticker.exists({ slug: req.body.slug });
  if (duplicate) throw new ApiError(409, 'A sticker with this slug already exists', 'STICKER_SLUG_EXISTS');
  const sticker = await TemplateSticker.create({ ...req.body, createdBy: req.admin._id, updatedBy: req.admin._id });
  res.status(201).json({ success: true, sticker });
});
const updateTemplateSticker = asyncHandler(async (req, res) => {
  const sticker = await TemplateSticker.findById(req.params.id);
  if (!sticker) throw new ApiError(404, 'Sticker not found', 'STICKER_NOT_FOUND');
  if (req.body.slug && req.body.slug !== sticker.slug && await TemplateSticker.exists({ slug: req.body.slug, _id: { $ne: sticker._id } })) {
    throw new ApiError(409, 'A sticker with this slug already exists', 'STICKER_SLUG_EXISTS');
  }
  Object.assign(sticker, req.body);
  sticker.updatedBy = req.admin._id;
  await sticker.save();
  res.json({ success: true, sticker });
});
const deleteTemplateSticker = asyncHandler(async (req, res) => {
  const sticker = await TemplateSticker.findById(req.params.id);
  if (!sticker) throw new ApiError(404, 'Sticker not found', 'STICKER_NOT_FOUND');
  sticker.isActive = false;
  sticker.updatedBy = req.admin._id;
  await sticker.save();
  res.json({ success: true, sticker });
});

const decodeTemplateAsset = (dataUrl) => {
  if (typeof dataUrl !== 'string') throw new ApiError(422, 'An image data URL is required', 'TEMPLATE_ASSET_DATA_REQUIRED');
  const match = dataUrl.match(/^data:(image\/(?:png|jpe?g|webp|gif));base64,([a-z0-9+/=\s]+)$/i);
  if (!match) throw new ApiError(422, 'Only PNG, JPEG, WEBP or GIF data URLs are supported', 'TEMPLATE_ASSET_FORMAT_INVALID');
  const data = Buffer.from(match[2].replace(/\s/g, ''), 'base64');
  if (!data.length || data.length > 8_000_000) throw new ApiError(422, 'Image must be smaller than 8 MB', 'TEMPLATE_ASSET_TOO_LARGE');
  const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  const signatureValid = mimeType === 'image/png'
    ? data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    : mimeType === 'image/jpeg'
      ? data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff
      : mimeType === 'image/webp'
        ? data.length >= 12 && data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP'
        : mimeType === 'image/gif'
          ? data.length >= 6 && ['GIF87a', 'GIF89a'].includes(data.toString('ascii', 0, 6))
          : false;
  if (!signatureValid) throw new ApiError(422, 'Image content does not match its declared type', 'TEMPLATE_ASSET_CONTENT_INVALID');
  return { data, mimeType };
};

const uploadTemplateAsset = asyncHandler(async (req, res) => {
  const { dataUrl, name } = req.body || {};
  const { data, mimeType } = decodeTemplateAsset(dataUrl);
  const asset = await uploadTemplateAssetToCloudinary({ dataUrl, name, mimeType, size: data.length });
  res.status(201).json({ success: true, asset });
});

const getTemplateAsset = asyncHandler(async (req, res) => {
  const asset = await TemplateAsset.findById(req.params.id).select('mimeType data');
  if (!asset) throw new ApiError(404, 'Template asset not found', 'TEMPLATE_ASSET_NOT_FOUND');
  res.set('Content-Type', asset.mimeType);
  res.set('Cache-Control', 'public, max-age=31536000, immutable');
  res.set('Cross-Origin-Resource-Policy', 'cross-origin');
  res.send(asset.data);
});

const deleteTemplateAsset = asyncHandler(async (req, res) => {
  if (await deleteTemplateAssetFromCloudinary(req.params.id)) {
    res.json({ success: true, asset: { _id: req.params.id } });
    return;
  }
  const asset = await TemplateAsset.findById(req.params.id).select('_id');
  if (!asset) throw new ApiError(404, 'Template asset not found', 'TEMPLATE_ASSET_NOT_FOUND');
  await asset.deleteOne();
  res.json({ success: true, asset: { _id: asset._id } });
});

const listPlans = asyncHandler(async (_req, res) => res.json({ success: true, data: await catalog(Plan.find().sort({ sortOrder: 1, price: 1 })) }));
const createPlan = asyncHandler(async (req, res) => { const plan = await Plan.create(req.body); res.status(201).json({ success: true, plan }); });
const updatePlan = asyncHandler(async (req, res) => {
  const plan = await Plan.findByIdAndUpdate(req.params.id, { $set: req.body }, { new: true, runValidators: true });
  if (!plan) throw new ApiError(404, 'Plan not found', 'PLAN_NOT_FOUND');
  res.json({ success: true, plan });
});
// Permanent delete. To hide a plan without losing anything, disable it instead
// (PUT /plans/:id { isActive: false }). Payments keep a snapshot of the plan, but a
// subscription must keep pointing at its plan, so a plan with history is never deleted.
const deletePlan = asyncHandler(async (req, res) => {
  const plan = await Plan.findById(req.params.id);
  if (!plan) throw new ApiError(404, 'Plan not found', 'PLAN_NOT_FOUND');
  const [payments, subscriptions] = await Promise.all([
    Payment.countDocuments({ plan: plan._id }),
    Subscription.countDocuments({ plan: plan._id }),
  ]);
  if (payments || subscriptions) {
    throw new ApiError(
      409,
      `This plan has ${payments} payment(s) and ${subscriptions} subscription(s), so it cannot be deleted. Disable it instead: it stays in history but is hidden from the app.`,
      'PLAN_IN_USE'
    );
  }
  await plan.deleteOne();
  res.json({ success: true, plan });
});

const listBookings = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.cityId) filter.city = req.query.cityId;
  if (req.query.status) filter.status = req.query.status;
  res.json({ success: true, ...(await paginated({ model: ServiceBooking, filter, query: req.query, populate: ['customer', 'city', 'category', 'worker'] })) });
});
const assignWorker = asyncHandler(async (req, res) => {
  const booking = await ServiceBooking.findById(req.params.id);
  if (!booking) throw new ApiError(404, 'Booking not found', 'BOOKING_NOT_FOUND');
  const worker = await acquireProvider(req.body.workerId, {
    city: booking.city,
    categories: booking.category,
  });
  if (!worker) {
    throw new ApiError(422, 'Worker must be verified, available, and match booking city/category', 'WORKER_ASSIGNMENT_INVALID');
  }
  const claimed = await ServiceBooking.findOneAndUpdate(
    { _id: booking._id, worker: null, status: { $in: ['requested', 'confirmed'] } },
    {
      $set: { worker: worker._id, status: 'assigned' },
      $push: { statusHistory: { status: 'assigned', at: new Date(), by: req.admin._id } },
    },
    { new: true, runValidators: true }
  );
  if (!claimed) {
    await releaseProviderIfIdle(worker._id);
    throw new ApiError(409, 'This booking is no longer available for assignment', 'BOOKING_ALREADY_ASSIGNED');
  }
  notifyUser({ userId: claimed.customer, type: 'worker_assigned', title: 'Worker assigned', body: `${worker.name} has been assigned to your booking.`, data: { bookingId: claimed._id.toString() } });
  res.json({ success: true, booking: claimed });
});

const forwardBooking = asyncHandler(async (req, res) => {
  const booking = await ServiceBooking.findById(req.params.id).populate('category', 'name').populate('city', 'name');
  if (!booking) throw new ApiError(404, 'Booking not found', 'BOOKING_NOT_FOUND');
  if (!['requested', 'confirmed'].includes(booking.status) || booking.worker) throw new ApiError(409, 'This booking is no longer open for provider responses', 'BOOKING_NOT_OPEN');
  const requestedIds = Array.isArray(req.body.workerIds) ? req.body.workerIds : [];
  const workers = await Worker.find({ _id: { $in: requestedIds }, city: booking.city._id, categories: booking.category._id, isActive: true, verificationStatus: 'verified', availability: 'available' }).select('_id name user serviceAreas availability');
  const locality = normalizeArea(booking.locality);
  // Older bookings may not have a locality because the area selector was added
  // later. Let admin route those legacy bookings by city/category and show the
  // missing-area warning in the dashboard; new bookings still validate locality.
  const eligible = workers.filter((worker) => !locality || (worker.serviceAreas || []).some((area) => normalizeArea(area) === locality));
  if (!eligible.length) throw new ApiError(422, 'Select at least one approved provider serving this area', 'NO_MATCHING_PROVIDERS');
  booking.status = 'confirmed';
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
  booking.dispatchedProviders = eligible.map((worker) => ({ provider: worker._id, status: 'invited', sentAt: new Date(), expiresAt }));
  booking.statusHistory.push({ status: 'confirmed', at: new Date(), by: req.admin._id, note: `Forwarded to ${eligible.length} provider(s)` });
  await booking.save();
  await Promise.all(
    eligible.map((worker) =>
      notifyUser({
        userId: worker.user,
        type: 'provider_booking_request',
        title: 'New service request',
        body: `${booking.category.name} request in ${booking.locality || booking.city.name}. Respond within 1 hour.`,
        data: { bookingId: booking._id.toString() },
      })
    )
  );
  res.json({ success: true, booking });
});
const updateBookingStatus = asyncHandler(async (req, res) => {
  const existingBooking = await ServiceBooking.findById(req.params.id);
  if (!existingBooking) throw new ApiError(404, 'Booking not found', 'BOOKING_NOT_FOUND');
  const allowed = {
    requested: ['confirmed', 'cancelled'], confirmed: ['cancelled'], assigned: ['in_progress', 'cancelled'],
    in_progress: ['completed'], completed: [], cancelled: [],
  };
  if (!allowed[existingBooking.status]?.includes(req.body.status)) throw new ApiError(409, 'Invalid booking status transition', 'BOOKING_STATUS_INVALID');
  const set = { status: req.body.status };
  if (req.body.finalPrice !== undefined) set.finalPrice = req.body.finalPrice;
  const booking = await ServiceBooking.findOneAndUpdate(
    { _id: existingBooking._id, status: existingBooking.status },
    {
      $set: set,
      $push: { statusHistory: { status: req.body.status, at: new Date(), by: req.admin._id, note: req.body.note || '' } },
    },
    { new: true, runValidators: true }
  );
  if (!booking) throw new ApiError(409, 'Booking status changed; refresh and try again', 'BOOKING_STATUS_CONFLICT');
  if (booking.worker && ['completed', 'cancelled'].includes(booking.status)) {
    if (booking.status === 'completed') await Worker.updateOne({ _id: booking.worker }, { $inc: { completedBookings: 1 } });
    await releaseProviderIfIdle(booking.worker);
  }
  if (booking.status === 'confirmed') {
    notifyUser({ userId: booking.customer, type: 'booking_confirmed', title: 'Booking confirmed', body: `Booking #${booking.bookingNumber || booking._id} has been confirmed.`, data: { bookingId: booking._id.toString() } });
  } else if (booking.status === 'completed') {
    notifyUser({ userId: booking.customer, type: 'booking_completed', title: 'Service completed', body: `Booking #${booking.bookingNumber || booking._id} is complete.`, data: { bookingId: booking._id.toString() } });
  }
  res.json({ success: true, booking });
});

const listPayments = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.status) filter.status = req.query.status;
  res.json({ success: true, ...(await paginated({ model: Payment, filter, query: req.query, populate: ['user', 'business', 'plan', 'booking'] })) });
});
const verifyPayment = asyncHandler(async (req, res) => {
  const existing = await Payment.findOne({ _id: req.params.id, status: 'pending_verification' });
  if (!existing) throw new ApiError(404, 'Pending payment not found', 'PAYMENT_NOT_PENDING');
  if (!['subscription', 'service'].includes(existing.type)) throw new ApiError(422, 'Unsupported payment activation type', 'PAYMENT_TYPE_UNSUPPORTED');
  const duplicate = await Payment.exists({ providerPaymentId: req.body.providerPaymentId, _id: { $ne: existing._id } });
  if (duplicate) throw new ApiError(409, 'Provider payment reference already used', 'PAYMENT_REFERENCE_DUPLICATE');
  if (existing.type === 'subscription' && (!existing.planSnapshot || !existing.business)) {
    throw new ApiError(422, 'Subscription payment snapshot is missing', 'PAYMENT_SNAPSHOT_MISSING');
  }
  let booking = null;
  if (existing.type === 'service') {
    booking = await ServiceBooking.findOne({ _id: existing.booking, customer: existing.user, status: 'completed' });
    if (!booking || Number(existing.amount) !== Number(booking.finalPrice ?? booking.priceEstimate)) {
      throw new ApiError(422, 'Service payment does not match completed booking', 'SERVICE_PAYMENT_MISMATCH');
    }
  }
  const payment = await Payment.findOneAndUpdate(
    { _id: existing._id, status: 'pending_verification' },
    {
      $set: {
        status: 'verified',
        providerPaymentId: req.body.providerPaymentId,
        providerOrderId: req.body.providerOrderId || existing.providerOrderId,
        verifiedAt: new Date(),
        verifiedBy: req.admin._id,
        metadata: { ...(existing.metadata || {}), verificationNote: req.body.note || '' },
      },
    },
    { new: true }
  );
  if (!payment) throw new ApiError(404, 'Pending payment not found', 'PAYMENT_NOT_PENDING');

  let subscription = null;
  try {
    if (payment.type === 'subscription') {
      const startsAt = new Date();
      const endsAt = new Date(startsAt);
      endsAt.setUTCDate(endsAt.getUTCDate() + payment.planSnapshot.durationDays);
      await Subscription.updateMany({ business: payment.business, status: 'active' }, { $set: { status: 'cancelled' } });
      subscription = await Subscription.create({
        business: payment.business, owner: payment.user, plan: payment.plan, payment: payment._id, status: 'active', startsAt, endsAt,
        quota: { offerPostingLimit: payment.planSnapshot.offerPostingLimit, maximumActiveOffers: payment.planSnapshot.maximumActiveOffers, featuredOfferAllowance: payment.planSnapshot.featuredOfferAllowance, imagesPerOffer: payment.planSnapshot.imagesPerOffer },
        usage: { offersPosted: 0, featuredOffersUsed: 0 },
      });
    } else if (booking) {
      booking.paymentStatus = 'paid';
      await booking.save();
    }
  } catch (error) {
    await Payment.updateOne(
      { _id: payment._id, status: 'verified' },
      { $set: { status: 'pending_verification', verifiedAt: null, verifiedBy: null } }
    ).catch(() => {});
    throw error;
  }

  notifyUser({
    userId: payment.user,
    type: 'payment_update',
    title: 'Payment verified',
    body: payment.type === 'subscription' ? 'Your subscription plan is now active.' : 'Your service payment has been verified.',
    data: { paymentId: payment._id.toString(), type: payment.type },
  });
  res.json({ success: true, payment, subscription });
});
// Rejects a payment that is still waiting for verification (e.g. an order that was never
// actually paid). The record is kept as "failed" with the reason; nothing is activated.
const declinePayment = asyncHandler(async (req, res) => {
  // Atomic on the status, so it cannot race with Verify.
  const payment = await Payment.findOneAndUpdate(
    { _id: req.params.id, status: 'pending_verification' },
    { $set: { status: 'failed', failureReason: req.body.reason } },
    { new: true }
  );
  if (!payment) throw new ApiError(404, 'Pending payment not found', 'PAYMENT_NOT_PENDING');
  if (payment.type === 'service' && payment.booking) {
    // Creating the order put the booking on "pending"; release it so the customer can pay again.
    await ServiceBooking.updateOne({ _id: payment.booking, paymentStatus: 'pending' }, { $set: { paymentStatus: 'unpaid' } });
  }
  notifyUser({
    userId: payment.user,
    type: 'payment_update',
    title: 'Payment declined',
    body: `Your payment ${payment.orderId} was declined. ${req.body.reason}`.slice(0, 300),
    data: { paymentId: payment._id.toString(), type: payment.type },
  });
  res.json({ success: true, payment });
});
// Payments are financial records: only one that was declined or failed (nothing was
// activated) can be deleted. A pending payment has to be declined first.
const deletePayment = asyncHandler(async (req, res) => {
  const payment = await Payment.findById(req.params.id);
  if (!payment) throw new ApiError(404, 'Payment not found', 'PAYMENT_NOT_FOUND');
  if (payment.status !== 'failed' || (await Subscription.exists({ payment: payment._id }))) {
    throw new ApiError(409, 'Only declined or failed payments can be deleted. Decline a pending payment first.', 'PAYMENT_NOT_DELETABLE');
  }
  const { deletedCount } = await Payment.deleteOne({ _id: payment._id, status: 'failed' });
  if (!deletedCount) throw new ApiError(409, 'This payment changed while deleting. Please refresh and try again.', 'PAYMENT_NOT_DELETABLE');
  res.json({ success: true, payment: { _id: payment._id } });
});
const refundPayment = asyncHandler(async (req, res) => {
  const payment = await Payment.findOneAndUpdate(
    { _id: req.params.id, status: 'verified' },
    { $set: { status: 'refunded', failureReason: req.body.reason } },
    { new: true }
  );
  if (!payment) throw new ApiError(404, 'Verified payment not found', 'PAYMENT_NOT_VERIFIED');
  if (payment.type === 'subscription') await Subscription.updateOne({ payment: payment._id, status: 'active' }, { $set: { status: 'cancelled' } });
  res.json({ success: true, payment });
});

module.exports = {
  listCities, createCity, updateCity, deleteCity, listWorkers, listProviderApplications, approveProviderApplication, rejectProviderApplication, createWorker, updateWorker, deleteWorker, hardDeleteWorker,
  listServiceCategories, createServiceCategory, updateServiceCategory, deleteServiceCategory, listBusinesses, moderateBusiness,
  listOffers, moderateOffer, listOfferTemplates, createOfferTemplate, updateOfferTemplate, deleteOfferTemplate, listTemplateStickers, createTemplateSticker, updateTemplateSticker, deleteTemplateSticker, uploadTemplateAsset, getTemplateAsset, deleteTemplateAsset, decodeTemplateAsset, listPlans, createPlan, updatePlan, deletePlan, listBookings, assignWorker, forwardBooking, updateBookingStatus,
  listPayments, verifyPayment, declinePayment, deletePayment, refundPayment,
};
module.exports.hardDeleteOffer = hardDeleteOffer;
module.exports.hardDeleteBusiness = hardDeleteBusiness;
