const Joi = require('joi');
const UITemplate = require('../models/UITemplate');
const ApiError = require('../utils/ApiError');
const { isValidStudioConfig, collectStudioAssetIds } = require('../validators/uiStudio');

const templateSchema = Joi.object({
  name: Joi.string().trim().min(1).max(80).pattern(/^[^<>\x00-\x1f]+$/).required(),
  description: Joi.string().trim().max(300).allow('').default(''),
  category: Joi.string().valid('festival', 'sale', 'seasonal', 'minimal', 'luxury', 'custom').default('custom'),
  accentColor: Joi.string().pattern(/^#[0-9a-f]{6}$/i).default('#118F91'),
  previewGradient: Joi.array().items(Joi.string().pattern(/^#[0-9a-f]{6}$/i)).length(2).default(['#062126', '#117477']),
  emoji: Joi.string().max(16).default('✨'),
  badge: Joi.string().max(24).allow('').default('Custom'),
  studio: Joi.object().custom((value, helpers) => isValidStudioConfig(value) ? value : helpers.error('any.invalid')).required(),
  feedColors: Joi.object({
    all: Joi.string().pattern(/^#[0-9a-f]{6}$/i),
    popular: Joi.string().pattern(/^#[0-9a-f]{6}$/i),
    offers: Joi.string().pattern(/^#[0-9a-f]{6}$/i),
    nearby: Joi.string().pattern(/^#[0-9a-f]{6}$/i),
  }).unknown(false).default({}),
}).options({ abortEarly: false, convert: false, allowUnknown: false });

const validateTemplate = (body) => {
  const { error, value } = templateSchema.validate(body);
  if (error) throw new ApiError(422, 'Invalid template configuration', 'UI_TEMPLATE_INVALID', error.details.map((d) => ({ path: d.path.join('.'), message: d.message })));
  return value;
};

const listTemplates = async () => UITemplate.find({ archived: false }).sort({ createdAt: -1 }).lean();
const createTemplate = async (body, actor) => {
  const input = validateTemplate(body);
  return UITemplate.create({ ...input, createdBy: actor, updatedBy: actor });
};
const updateTemplate = async (id, body, actor) => {
  const input = validateTemplate(body);
  const row = await UITemplate.findOneAndUpdate({ _id: id, archived: false }, { $set: { ...input, updatedBy: actor } }, { new: true, runValidators: true });
  if (!row) throw new ApiError(404, 'Template not found', 'UI_TEMPLATE_NOT_FOUND');
  return row;
};
const archiveTemplate = async (id, actor) => {
  const row = await UITemplate.findOneAndUpdate({ _id: id, archived: false }, { $set: { archived: true, updatedBy: actor } }, { new: true });
  if (!row) throw new ApiError(404, 'Template not found', 'UI_TEMPLATE_NOT_FOUND');
  return row;
};
const assetUsedByTemplates = async (assetId) => {
  const rows = await UITemplate.find({ archived: false }).select('name studio').lean();
  return rows.filter((t) => collectStudioAssetIds(t.studio).includes(String(assetId))).map((t) => ({ id: String(t._id), name: t.name }));
};

module.exports = { validateTemplate, listTemplates, createTemplate, updateTemplate, archiveTemplate, assetUsedByTemplates };
