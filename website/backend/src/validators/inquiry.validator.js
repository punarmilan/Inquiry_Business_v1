const { Joi, objectId, pagination } = require('./common');
const { INQUIRY_TYPES, INQUIRY_STATUSES, OFFLINE_PAYMENT_METHODS } = require('../models/PlanOfferInquiry');

const idParams = Joi.object({ id: objectId.required() });
const VALID_METHODS = OFFLINE_PAYMENT_METHODS.filter(Boolean);

const listInquiries = Joi.object({
  query: Joi.object({
    ...pagination,
    status: Joi.string().valid(...INQUIRY_STATUSES),
    inquiryType: Joi.string().valid(...INQUIRY_TYPES),
    cityId: objectId,
    search: Joi.string().trim().max(120),
  }),
});

const updateInquiryStatus = Joi.object({
  params: idParams,
  body: Joi.object({
    status: Joi.string().valid('new', 'contacted', 'payment_pending'),
    adminNotes: Joi.string().trim().allow('').max(2000),
  }).min(1),
});

const verifyOfflinePayment = Joi.object({
  params: idParams,
  body: Joi.object({
    method: Joi.string().valid(...VALID_METHODS).required(),
    reference: Joi.string().trim().min(3).max(200).required(),
    verifiedAmount: Joi.number().min(0).required(),
    note: Joi.string().trim().allow('').max(1000),
    amountOverrideReason: Joi.string().trim().allow('').max(500),
  }),
});

const activateInquiry = Joi.object({
  params: idParams,
  body: Joi.object({
    note: Joi.string().trim().allow('').max(500),
    featuredDays: Joi.number().integer().min(1).max(365),
  }),
});

const rejectInquiry = Joi.object({
  params: idParams,
  body: Joi.object({
    reason: Joi.string().trim().min(3).max(500).required(),
  }),
});

module.exports = {
  idParams,
  listInquiries,
  updateInquiryStatus,
  verifyOfflinePayment,
  activateInquiry,
  rejectInquiry,
};
