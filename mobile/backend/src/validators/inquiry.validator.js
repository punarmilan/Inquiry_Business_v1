const { Joi, objectId, indianPhone, pagination } = require('./common');
const { INQUIRY_TYPES, INQUIRY_STATUSES } = require('../models/PlanOfferInquiry');

const createInquirySchema = Joi.object({
  body: Joi.object({
    inquiryType: Joi.string().valid(...INQUIRY_TYPES).default('subscription_plan'),
    businessId: objectId.required(),
    planId: objectId.allow(null, ''),
    offerId: objectId.allow(null, ''),
    contactName: Joi.string().trim().min(2).max(120),
    contactPhone: indianPhone,
    contactEmail: Joi.string().trim().email().allow('').max(200),
    whatsapp: indianPhone.allow(''),
    note: Joi.string().trim().allow('').max(1000),
    idempotencyKey: Joi.string().trim().allow('').max(120),
  }).custom((value, helpers) => {
    if (value.inquiryType === 'subscription_plan' && !value.planId) {
      return helpers.message('Please select a subscription plan for a plan inquiry.');
    }
    if (value.inquiryType === 'featured_offer' && !value.offerId && !value.planId) {
      return helpers.message('Select an offer or plan for a featured offer inquiry.');
    }
    return value;
  }),
});

const listMyInquiriesSchema = Joi.object({
  query: Joi.object({
    ...pagination,
    status: Joi.string().valid(...INQUIRY_STATUSES),
    businessId: objectId,
    inquiryType: Joi.string().valid(...INQUIRY_TYPES),
  }),
});

const inquiryIdSchema = Joi.object({
  params: Joi.object({ id: objectId.required() }),
});

module.exports = { createInquirySchema, listMyInquiriesSchema, inquiryIdSchema };
