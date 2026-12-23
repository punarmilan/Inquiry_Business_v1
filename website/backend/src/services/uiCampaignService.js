const Joi = require('joi');
const UICampaign = require('../models/UICampaign');
const City = require('../models/City');
const ApiError = require('../utils/ApiError');
const { getRelease } = require('./uiConfigService');
const { loadBase } = require('./uiRuntimeService');
const { resolveAssets } = require('./uiAssetService');
const { status, applyAnimation } = require('./uiCampaignRuntime');
const { getPagination, paginatedResponse } = require('../utils/pagination');

const id = Joi.string().pattern(/^[a-fA-F0-9]{24}$/);
const instant = Joi.string().isoDate().pattern(/(?:Z|[+-]\d{2}:\d{2})$/).required();
const validTimezone = (value, helpers) => {
  try { Intl.DateTimeFormat('en-US', { timeZone: value }); return value; }
  catch { return helpers.error('any.invalid'); }
};

const schema = Joi.object({
  identifier: Joi.string().pattern(/^[a-z0-9][a-z0-9-]{2,79}$/).required(),
  name: Joi.string().trim().min(1).max(120).pattern(/^[^<>\x00-\x1f]+$/).required(),
  description: Joi.string().trim().max(500).allow('').default(''),
  festival: Joi.string().valid('diwali', 'holi', 'christmas', 'new-year', 'custom').default('custom'),
  releaseId: id.required(), animationAssetId: id.allow(null).default(null),
  homePage: Joi.object(),
  startsAt: instant, endsAt: instant,
  timezone: Joi.string().max(64).custom(validTimezone).default('Asia/Kolkata'),
  cityIds: Joi.array().items(id).unique().max(100).default([]),
  targetTabs: Joi.array().items(Joi.string().valid('all', 'popular', 'offers', 'nearby')).unique().max(4).default([]),
  platforms: Joi.array().items(Joi.string().valid('android', 'ios')).unique().max(2).default([]),
  minAppVersion: Joi.string().max(32).pattern(/^([0-9]+(?:\.[0-9]+){0,3})?$/).allow('').default(''),
  paused: Joi.boolean().default(false),
  priority: Joi.number().integer().min(0).max(1000).default(0),
  state: Joi.string().valid('draft', 'scheduled', 'disabled').default('draft'),
  enabled: Joi.boolean().default(true),
  reason: Joi.string().trim().min(3).max(500).required(),
  expectedVersion: Joi.number().integer().min(1),
}).options({ abortEarly: false, convert: false, allowUnknown: false });

const invalid = (message) => new ApiError(422, message, 'UI_CAMPAIGN_INVALID');
const validate = (body) => {
  const { error, value } = schema.validate(body);
  if (error) throw invalid(error.details.map((item) => item.message).join('; '));
  if (value.homePage) {
    value.homePage = require('../validators/ui.validator').validateConfig(value.homePage);
    if (value.homePage.kind !== 'page' || value.homePage.key !== 'offersHome') throw invalid('Select a home page for this campaign');
  }
  if (+new Date(value.endsAt) <= +new Date(value.startsAt)) throw invalid('End must be after start');
  value.releaseId = value.releaseId.toLowerCase();
  if (value.animationAssetId) value.animationAssetId = value.animationAssetId.toLowerCase();
  value.cityIds = value.cityIds.map((cityId) => cityId.toLowerCase());
  if (new Set(value.cityIds).size !== value.cityIds.length) throw invalid('Select unique city IDs');
  return value;
};
const get = async (campaignId) => {
  const row = await UICampaign.findById(campaignId).lean();
  if (!row) throw new ApiError(404, 'Campaign not found', 'UI_CAMPAIGN_NOT_FOUND');
  return row;
};
const inspect = async (input, excludeId) => {
  const release = await getRelease(input.releaseId);
  const base = applyAnimation(await loadBase(release), input);
  const assets = await resolveAssets(base);
  if (input.cityIds.length) {
    const cities = await City.find({ _id: { $in: input.cityIds }, isActive: true }).lean();
    if (cities.length !== input.cityIds.length) throw invalid('Select supported active cities');
  }
  const overlaps = await UICampaign.find({ state: 'scheduled', enabled: true, paused: { $ne: true }, startsAt: { $lt: new Date(input.endsAt) }, endsAt: { $gt: new Date(input.startsAt) } })
    .select('name priority cityIds platforms targetTabs').lean();
  const conflicts = overlaps.filter((row) => {
    if (String(row._id) === String(excludeId)) return false;
    const cityOverlap = !input.cityIds.length || !row.cityIds.length || input.cityIds.some((cityId) => row.cityIds.map(String).includes(cityId));
    const platformOverlap = !input.platforms?.length || !row.platforms?.length || input.platforms.some((p) => row.platforms.includes(p));
    return cityOverlap && platformOverlap;
  });
  return { base, assets, conflicts: conflicts.map((row) => ({ id: String(row._id), name: row.name, priority: row.priority })) };
};
const preview = async (body, excludeId) => { const input = validate(body); return inspect(input, excludeId); };
const save = async (campaignId, body, actor) => {
  const input = validate(body);
  const previous = campaignId ? await get(campaignId) : null;
  if (previous?.homePage && !input.homePage) input.homePage = previous.homePage;
  if (previous && previous.version !== input.expectedVersion) throw new ApiError(409, 'Campaign changed; reload before retrying', 'UI_CAMPAIGN_CONFLICT');
  if (!previous && input.expectedVersion) throw invalid('New campaigns cannot specify expectedVersion');
  const deactivating = previous && (!input.enabled || input.state !== 'scheduled' || input.paused)
    && JSON.stringify(input.homePage) === JSON.stringify(previous.homePage)
    && input.releaseId === String(previous.releaseId)
    && String(input.animationAssetId) === String(previous.animationAssetId)
    && JSON.stringify(input.cityIds) === JSON.stringify(previous.cityIds.map(String));
  const { conflicts } = deactivating ? { conflicts: [] } : await inspect(input, campaignId);
  if (input.state === 'scheduled' && input.enabled && !input.paused) {
    if (+new Date(input.endsAt) <= Date.now()) throw invalid('Cannot schedule an expired campaign');
    if (conflicts.some((row) => row.priority === input.priority)) throw new ApiError(409, 'Overlapping campaigns must have different priorities', 'UI_CAMPAIGN_OVERLAP');
  }
  const { reason, expectedVersion, ...fields } = input;
  const version = (previous?.version || 0) + 1;
  const entry = { actor, at: new Date(), reason, version, changes: fields };
  try {
    const row = previous ? await UICampaign.findOneAndUpdate({ _id: campaignId, version: expectedVersion },
      { $set: { ...fields, updatedBy: actor }, $inc: { version: 1 }, $push: { audit: entry } }, { new: true, runValidators: true })
      : await UICampaign.create({ ...fields, version, createdBy: actor, updatedBy: actor, audit: [entry] });
    if (!row) throw new ApiError(409, 'Campaign changed; reload before retrying', 'UI_CAMPAIGN_CONFLICT');
    const value = row.toObject ? row.toObject() : row;
    return { ...value, status: status(value) };
  } catch (error) { if (error.code === 11000) throw new ApiError(409, 'Campaign identifier already exists', 'UI_CAMPAIGN_DUPLICATE'); throw error; }
};
const setPaused = async (campaignId, paused, expectedVersion, reason, actor) => {
  const previous = await get(campaignId);
  if (previous.version !== expectedVersion) throw new ApiError(409, 'Campaign changed; reload before retrying', 'UI_CAMPAIGN_CONFLICT');
  const entry = { actor, at: new Date(), reason: reason || (paused ? 'Paused campaign' : 'Resumed campaign'), version: previous.version + 1, changes: { paused } };
  const row = await UICampaign.findOneAndUpdate({ _id: campaignId, version: expectedVersion },
    { $set: { paused: Boolean(paused), updatedBy: actor }, $inc: { version: 1 }, $push: { audit: entry } }, { new: true, runValidators: true });
  if (!row) throw new ApiError(409, 'Campaign changed; reload before retrying', 'UI_CAMPAIGN_CONFLICT');
  const value = row.toObject ? row.toObject() : row;
  return { ...value, status: status(value) };
};
const duplicate = async (campaignId, actor) => {
  const source = await get(campaignId);
  const identifier = `${source.identifier.slice(0, 56)}-copy-${Date.now().toString(36).slice(-5)}`;
  const copy = {
    identifier,
    name: `${source.name} (Copy)`.slice(0, 120),
    description: source.description || '',
    festival: source.festival,
    releaseId: source.releaseId,
    homePage: source.homePage,
    animationAssetId: source.animationAssetId,
    startsAt: source.startsAt,
    endsAt: source.endsAt,
    timezone: source.timezone || 'Asia/Kolkata',
    cityIds: source.cityIds || [],
    targetTabs: source.targetTabs || [],
    platforms: source.platforms || [],
    minAppVersion: source.minAppVersion || '',
    paused: false,
    priority: source.priority,
    state: 'draft',
    enabled: true,
    version: 1,
    createdBy: actor,
    updatedBy: actor,
    audit: [{ actor, at: new Date(), reason: `Duplicated from ${source.identifier}`, version: 1, changes: { sourceId: String(source._id) } }],
  };
  const row = await UICampaign.create(copy);
  const value = row.toObject ? row.toObject() : row;
  return { ...value, status: status(value) };
};
const list = async (query) => {
  const { page, limit, skip } = getPagination(query);
  const [rows, total] = await Promise.all([UICampaign.find({}).select('-audit').sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(), UICampaign.countDocuments({})]);
  return paginatedResponse({ data: rows.map((row) => ({ ...row, status: status(row) })), total, page, limit });
};
module.exports = { validate, inspect, preview, save, setPaused, duplicate, list, get };
