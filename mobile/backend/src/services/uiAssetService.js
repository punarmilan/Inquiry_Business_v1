const UIAsset = require('../models/UIAsset');
const UIRevision = require('../models/UIRevision');
const ApiError = require('../utils/ApiError');
const { validateAnimation } = require('../validators/uiAnimation');
const { collectStudioAssetRefs, collectStudioAssetIds } = require('../validators/uiStudio');
const { getPagination, paginatedResponse } = require('../utils/pagination');

const tabImages = (page) => Object.values(page.feedTabs ?? {}).flatMap((tab) => [tab.iconImage, ...(tab.frames ?? [])]).filter(Boolean);
const tabReferences = (prefix, id) => ['all', 'popular', 'offers', 'nearby'].flatMap((feed) =>
  ['iconImage', 'frames'].map((field) => ({ [prefix + '.feedTabs.' + feed + '.' + field]: id })));
const assetIds = (base) => [...new Set(Object.values(base.pages).flatMap((page) => [
  ...tabImages(page),
  ...collectStudioAssetIds(page.studio),
  ...[...page.slots.beforeContent, ...page.slots.afterContent].map((block) =>
    ['lottie', 'image', 'homeCard'].includes(block.type) ? block.props.assetId : block.type === 'heroBanner' ? block.props.imageAssetId : null),
]).filter(Boolean))].sort();

const metadata = (row) => ({
  id: String(row._id),
  sha256: row.sha256,
  width: row.width,
  height: row.height,
  fps: row.fps,
  duration: row.duration,
  size: row.size,
  ...(row.kind === 'image' || row.kind === 'svg' ? { kind: row.kind, mimeType: row.mimeType } : {}),
  ...(row.kind === 'svg' || row.mimeType === 'image/webp' || row.mimeType === 'image/gif' ? {
    ...(typeof row.animated === 'boolean' ? { animated: row.animated } : {}),
    ...(typeof row.hasAlpha === 'boolean' ? { hasAlpha: row.hasAlpha } : {}),
    ...(typeof row.frameCount === 'number' ? { frameCount: row.frameCount } : {}),
  } : {}),
});

const resolveAssets = async (base) => {
  const ids = assetIds(base);
  if (!ids.length) return {};
  if (ids.length > require('../validators/uiVisual.json').maxAssets) throw new ApiError(422, 'Too many visual assets in this release', 'UI_ASSET_UNAVAILABLE');
  const rows = await UIAsset.find({ _id: { $in: ids }, enabled: true, archived: false }).select('-animation -data').lean();
  if (rows.length !== ids.length) throw new ApiError(422, 'A referenced asset is missing, disabled or archived', 'UI_ASSET_UNAVAILABLE');
  const byId = new Map(rows.map((row) => [String(row._id), row]));
  if (Object.values(base.pages).flatMap(tabImages).some((id) => !['image', 'svg'].includes(byId.get(id)?.kind))) {
    throw new ApiError(422, 'Choose images for tab artwork', 'UI_ASSET_UNAVAILABLE');
  }
  for (const page of Object.values(base.pages)) {
    for (const ref of collectStudioAssetRefs(page.studio)) {
      const row = byId.get(ref.id);
      if (ref.kind === 'image' && row?.kind !== 'image' && row?.kind !== 'svg') {
        throw new ApiError(422, 'Choose an image or SVG asset for this scene element', 'UI_ASSET_UNAVAILABLE');
      }
      if (ref.kind === 'lottie' && (row?.kind === 'image' || row?.kind === 'svg')) {
        throw new ApiError(422, 'Choose a Lottie animation for this scene element', 'UI_ASSET_UNAVAILABLE');
      }
    }
    for (const block of [...page.slots.beforeContent, ...page.slots.afterContent]) {
      const imageId = (block.type === 'image' || (block.type === 'homeCard' && block.props.media === 'image')) ? block.props.assetId : block.type === 'heroBanner' ? block.props.imageAssetId : null;
      if (imageId && !['image', 'svg'].includes(byId.get(imageId)?.kind)) throw new ApiError(422, 'Choose an image asset for this section', 'UI_ASSET_UNAVAILABLE');
      if ((block.type === 'lottie' || (block.type === 'homeCard' && block.props.media === 'lottie')) && ['image', 'svg'].includes(byId.get(block.props.assetId)?.kind)) {
        throw new ApiError(422, 'Choose a Lottie animation for this section', 'UI_ASSET_UNAVAILABLE');
      }
    }
  }
  return Object.fromEntries(rows.map((row) => [String(row._id), metadata(row)]));
};

const getAsset = async (id) => {
  const asset = await UIAsset.findById(id).lean();
  if (!asset) throw new ApiError(404, 'Asset not found', 'UI_ASSET_NOT_FOUND');
  return asset;
};

const listAssets = async (query) => {
  const { page, limit, skip } = getPagination(query);
  const filter = { archived: false };
  if (query.folder) filter.folder = query.folder;
  if (query.kind) filter.kind = query.kind;
  if (query.favorite === 'true') filter.favorite = true;
  if (query.favorite === 'false') filter.favorite = false;
  if (query.tag) filter.tags = query.tag;
  if (query.search) {
    const escaped = String(query.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [{ name: { $regex: escaped, $options: 'i' } }, { tags: { $regex: escaped, $options: 'i' } }];
  }
  const [data, total] = await Promise.all([
    UIAsset.find(filter).select('-animation -data').sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    UIAsset.countDocuments(filter),
  ]);
  return paginatedResponse({ data, total, page, limit });
};

const createAsset = async ({ name, mimeType, animation, folder = '', tags = [] }, actor) =>
  UIAsset.create({ name, mimeType, folder, tags, ...validateAnimation(animation), createdBy: actor });

const createImage = async ({ name, folder = '', tags = [], ...input }, actor) => {
  const row = await UIAsset.create({ name, folder, tags, ...require('../validators/uiImage').validateImage(input), createdBy: actor });
  return {
    ...metadata(row),
    _id: row._id, name: row.name, folder: row.folder, tags: row.tags, favorite: row.favorite,
    enabled: row.enabled, archived: row.archived, assetVersion: row.assetVersion,
    ...(row.svgContent ? { svgContent: row.svgContent } : {}),
  };
};

const getImageContent = async (id) => {
  const row = await UIAsset.findById(id).select('+data').lean();
  if (!row || (row.kind !== 'image' && row.kind !== 'svg') || !row.data) throw new ApiError(404, 'Image not found', 'UI_ASSET_NOT_FOUND');
  const stored = row.data;
  row.data = Buffer.isBuffer(stored) ? stored : typeof stored === 'string' ? Buffer.from(stored, 'base64') : Buffer.from(typeof stored.value === 'function' ? stored.value() : stored.buffer || stored);
  if (row.data.length !== row.size || require('node:crypto').createHash('sha256').update(row.data).digest('hex') !== row.sha256) throw new ApiError(503, 'Image is unavailable', 'UI_ASSET_UNAVAILABLE');
  return row;
};

const updateAsset = async (id, { expectedVersion, name, enabled, folder, tags, favorite }) => {
  const patch = { name, enabled };
  if (folder !== undefined) patch.folder = folder;
  if (tags !== undefined) patch.tags = tags;
  if (favorite !== undefined) patch.favorite = favorite;
  const asset = await UIAsset.findOneAndUpdate({ _id: id, assetVersion: expectedVersion, archived: false }, { $set: patch, $inc: { assetVersion: 1 } }, { new: true, runValidators: true });
  if (!asset) throw new ApiError(409, 'Asset changed; reload before retrying', 'UI_ASSET_CONFLICT');
  return asset;
};

const getAssetUsage = async (id) => {
  const target = String(id);
  const [campaigns, revisions] = await Promise.all([
    require('../models/UICampaign').find({}).select('name identifier state enabled startsAt endsAt animationAssetId homePage').lean(),
    UIRevision.find({}).select('kind key status draftVersion config').lean(),
  ]);
  const usedByCampaigns = campaigns.filter((c) => {
    if (String(c.animationAssetId) === target) return true;
    const p = c.homePage;
    if (!p) return false;
    if (tabImages(p).includes(target) || collectStudioAssetIds(p.studio).includes(target)) return true;
    return [...(p.slots?.beforeContent || []), ...(p.slots?.afterContent || [])].some((b) => b.props?.assetId === target || b.props?.imageAssetId === target);
  }).map((c) => ({ id: String(c._id), name: c.name, identifier: c.identifier, state: c.state }));
  const usedByRevisions = revisions.filter((r) => {
    const p = r.config;
    if (!p || p.kind !== 'page') return false;
    if (tabImages(p).includes(target) || collectStudioAssetIds(p.studio).includes(target)) return true;
    return [...(p.slots?.beforeContent || []), ...(p.slots?.afterContent || [])].some((b) => b.props?.assetId === target || b.props?.imageAssetId === target);
  }).map((r) => ({ id: String(r._id), key: r.key, status: r.status, draftVersion: r.draftVersion }));
  return { inUse: usedByCampaigns.length > 0 || usedByRevisions.length > 0, campaigns: usedByCampaigns, revisions: usedByRevisions };
};

const archiveAsset = async (id, { expectedVersion }) => {
  if (await require('../models/UICampaign').exists({ $or: [
    ...tabReferences('homePage', id),
    { animationAssetId: id },
    { 'homePage.slots.beforeContent.props.assetId': id },
    { 'homePage.slots.afterContent.props.assetId': id },
    { 'homePage.slots.beforeContent.props.imageAssetId': id },
    { 'homePage.slots.afterContent.props.imageAssetId': id },
  ] })) {
    throw new ApiError(409, 'Asset is referenced by a retained campaign', 'UI_ASSET_IN_USE');
  }
  if (await UIRevision.exists({ $or: [...tabReferences('config', id), { 'config.slots.beforeContent.props.assetId': id }, { 'config.slots.afterContent.props.assetId': id }, { 'config.slots.beforeContent.props.imageAssetId': id }, { 'config.slots.afterContent.props.imageAssetId': id }] })) {
    throw new ApiError(409, 'Asset is referenced by a draft or retained release', 'UI_ASSET_IN_USE');
  }
  const usage = await getAssetUsage(id);
  if (usage.inUse) throw new ApiError(409, 'Asset is referenced by a studio scene in a draft, release or campaign', 'UI_ASSET_IN_USE');
  const asset = await UIAsset.findOneAndUpdate({ _id: id, assetVersion: expectedVersion, archived: false }, { $set: { archived: true, enabled: false }, $inc: { assetVersion: 1 } }, { new: true, runValidators: true });
  if (!asset) throw new ApiError(409, 'Asset changed; reload before retrying', 'UI_ASSET_CONFLICT');
  return asset;
};

module.exports = { assetIds, metadata, resolveAssets, getAsset, listAssets, createAsset, createImage, getImageContent, updateAsset, archiveAsset, getAssetUsage };
