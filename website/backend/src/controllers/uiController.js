const asyncHandler = require('../utils/asyncHandler');
const service = require('../services/uiConfigService');
const { validateConfig, SCHEMA_VERSION, RENDERER_VERSION } = require('../validators/ui.validator');
const assets = require('../services/uiAssetService');
const templates = require('../services/uiTemplateService');
const ApiError = require('../utils/ApiError');

const listAssets = asyncHandler(async (req, res) => res.json({ success: true, ...(await assets.listAssets(req.query)) }));
const createAsset = asyncHandler(async (req, res) => res.status(201).json({ success: true, asset: await assets.createAsset(req.body, req.admin._id) }));
const createImage = asyncHandler(async (req, res) => res.status(201).json({ success: true, asset: await assets.createImage(req.body, req.admin._id) }));
const imageContent = asyncHandler(async (req, res) => {
  const row = await assets.getImageContent(req.params.id);
  res.set('X-Content-Type-Options', 'nosniff');
  if (row.kind === 'svg') res.set('Content-Security-Policy', "sandbox; default-src 'none'; style-src 'unsafe-inline'");
  res.type(row.mimeType).send(Buffer.from(row.data));
});
const getAsset = asyncHandler(async (req, res) => res.json({ success: true, asset: await assets.getAsset(req.params.id) }));
const assetUsage = asyncHandler(async (req, res) => {
  const usage = await assets.getAssetUsage(req.params.id);
  const usedByTemplates = await templates.assetUsedByTemplates(req.params.id);
  res.json({ success: true, inUse: usage.inUse || usedByTemplates.length > 0, ...usage, templates: usedByTemplates });
});
const updateAsset = asyncHandler(async (req, res) => res.json({ success: true, asset: await assets.updateAsset(req.params.id, req.body) }));
const archiveAsset = asyncHandler(async (req, res) => {
  const usedByTemplates = await templates.assetUsedByTemplates(req.params.id);
  if (usedByTemplates.length) throw new ApiError(409, 'Asset is referenced by a saved template', 'UI_ASSET_IN_USE');
  res.json({ success: true, asset: await assets.archiveAsset(req.params.id, req.body) });
});

const listTemplates = asyncHandler(async (_req, res) => res.json({ success: true, data: await templates.listTemplates() }));
const createTemplate = asyncHandler(async (req, res) => res.status(201).json({ success: true, template: await templates.createTemplate(req.body, req.admin._id) }));
const updateTemplate = asyncHandler(async (req, res) => res.json({ success: true, template: await templates.updateTemplate(req.params.id, req.body, req.admin._id) }));
const deleteTemplate = asyncHandler(async (req, res) => res.json({ success: true, template: await templates.archiveTemplate(req.params.id, req.admin._id) }));

const listConfigs = asyncHandler(async (req, res) => res.json({ success: true, ...(await service.listConfigs(req.query)) }));
const getConfig = asyncHandler(async (req, res) => res.json({ success: true, config: await service.getConfig(req.params.id) }));
const createDraft = asyncHandler(async (req, res) => res.status(201).json({ success: true, config: await service.createDraft(req.body, req.admin._id) }));
const updateDraft = asyncHandler(async (req, res) => res.json({ success: true, config: await service.updateDraft(req.params.id, req.body, req.admin._id) }));
const validateInput = asyncHandler(async (req, res) => {
  const config = validateConfig(req.body.config);
  res.json({ success: true, valid: true, schemaVersion: SCHEMA_VERSION, rendererVersion: RENDERER_VERSION, config });
});
const validateDraft = asyncHandler(async (req, res) => res.json({ success: true, ...(await service.validateDraft(req.params.id, req.body.expectedDraftVersion)) }));
const publish = asyncHandler(async (req, res) => res.status(201).json({ success: true, ...(await service.publish(req.params.id, req.body, req.admin._id)) }));
const listReleases = asyncHandler(async (req, res) => res.json({ success: true, ...(await service.listReleases(req.query)) }));
const getRelease = asyncHandler(async (req, res) => res.json({ success: true, release: await service.getRelease(req.params.id) }));
const rollback = asyncHandler(async (req, res) => res.status(201).json({ success: true, ...(await service.rollback(req.params.id, req.body, req.admin._id)) }));

module.exports = {
  listConfigs, getConfig, createDraft, updateDraft, validateInput, validateDraft, publish, listReleases, getRelease, rollback,
  listAssets, createAsset, createImage, imageContent, getAsset, assetUsage, updateAsset, archiveAsset,
  listTemplates, createTemplate, updateTemplate, deleteTemplate,
};
