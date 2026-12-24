const mongoose = require('mongoose');

const INQUIRY_TYPES = ['subscription_plan', 'offer_posting', 'featured_offer'];
const INQUIRY_STATUSES = ['new', 'contacted', 'payment_pending', 'payment_verified', 'activated', 'rejected'];
const OFFLINE_PAYMENT_METHODS = ['', 'cash', 'upi', 'bank_transfer', 'cheque', 'other'];

const auditEntrySchema = new mongoose.Schema(
  {
    action: { type: String, required: true, trim: true, maxlength: 60 },
    fromStatus: { type: String, default: '', trim: true, maxlength: 40 },
    toStatus: { type: String, default: '', trim: true, maxlength: 40 },
    actorId: { type: mongoose.Schema.Types.ObjectId, default: null },
    actorRole: { type: String, default: '', trim: true, maxlength: 40 },
    note: { type: String, default: '', trim: true, maxlength: 1000 },
    meta: { type: mongoose.Schema.Types.Mixed, default: {} },
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

// Mirrors website/backend/src/models/PlanOfferInquiry.js — same collection
// ("planofferinquiries"). Keeps offline payment verification & manual activation
// separate from historical Razorpay Payment documents while creating a verified
// Payment record upon activation for unified reporting and history preservation.
const planOfferInquirySchema = new mongoose.Schema(
  {
    inquiryCode: { type: String, required: true, unique: true, trim: true, uppercase: true },
    inquiryType: { type: String, enum: INQUIRY_TYPES, default: 'subscription_plan', required: true },
    business: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', required: true, index: true },
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    contactSnapshot: {
      name: { type: String, required: true, trim: true, maxlength: 120 },
      phone: { type: String, required: true, trim: true, maxlength: 24 },
      email: { type: String, trim: true, lowercase: true, maxlength: 200, default: '' },
      whatsapp: { type: String, trim: true, maxlength: 24, default: '' },
      note: { type: String, trim: true, maxlength: 1000, default: '' },
    },
    plan: { type: mongoose.Schema.Types.ObjectId, ref: 'Plan', default: null },
    planSnapshot: { type: mongoose.Schema.Types.Mixed, default: null },
    offer: { type: mongoose.Schema.Types.ObjectId, ref: 'Offer', default: null },
    offerSnapshot: { type: mongoose.Schema.Types.Mixed, default: null },
    requestedAmount: { type: Number, required: true, min: 0, default: 0 },
    currency: { type: String, enum: ['INR'], default: 'INR' },
    status: { type: String, enum: INQUIRY_STATUSES, default: 'new', index: true },
    adminNotes: { type: String, trim: true, maxlength: 2000, default: '' },
    offlinePayment: {
      method: { type: String, enum: OFFLINE_PAYMENT_METHODS, default: '' },
      reference: { type: String, trim: true, maxlength: 200, default: '' },
      verifiedAmount: { type: Number, min: 0, default: null },
      verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser', default: null },
      verifiedAt: { type: Date, default: null },
      verificationNote: { type: String, trim: true, maxlength: 1000, default: '' },
      amountOverrideReason: { type: String, trim: true, maxlength: 500, default: '' },
    },
    activation: {
      subscription: { type: mongoose.Schema.Types.ObjectId, ref: 'Subscription', default: null },
      payment: { type: mongoose.Schema.Types.ObjectId, ref: 'Payment', default: null },
      offer: { type: mongoose.Schema.Types.ObjectId, ref: 'Offer', default: null },
      activatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'AdminUser', default: null },
      activatedAt: { type: Date, default: null },
      startsAt: { type: Date, default: null },
      endsAt: { type: Date, default: null },
    },
    rejectionReason: { type: String, trim: true, maxlength: 500, default: '' },
    idempotencyKey: { type: String, trim: true, maxlength: 120, default: '' },
    auditLog: { type: [auditEntrySchema], default: [] },
  },
  { timestamps: true }
);

planOfferInquirySchema.index({ owner: 1, createdAt: -1 });
planOfferInquirySchema.index({ business: 1, status: 1, createdAt: -1 });
planOfferInquirySchema.index({ status: 1, createdAt: -1 });
planOfferInquirySchema.index({ inquiryType: 1, status: 1 });
planOfferInquirySchema.index(
  { owner: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string', $gt: '' } },
  }
);
planOfferInquirySchema.index(
  { 'offlinePayment.reference': 1 },
  {
    unique: true,
    partialFilterExpression: { 'offlinePayment.reference': { $type: 'string', $gt: '' } },
  }
);

const PlanOfferInquiry = mongoose.model('PlanOfferInquiry', planOfferInquirySchema);
PlanOfferInquiry.INQUIRY_TYPES = INQUIRY_TYPES;
PlanOfferInquiry.INQUIRY_STATUSES = INQUIRY_STATUSES;
PlanOfferInquiry.OFFLINE_PAYMENT_METHODS = OFFLINE_PAYMENT_METHODS;
module.exports = PlanOfferInquiry;
