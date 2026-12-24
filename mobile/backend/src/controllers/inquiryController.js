const crypto = require('crypto');
const PlanOfferInquiry = require('../models/PlanOfferInquiry');
const Business = require('../models/Business');
const Plan = require('../models/Plan');
const Offer = require('../models/Offer');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const history = require('../utils/historyPagination');
const { notifyUser } = require('../services/notificationService');

const OPEN_STATUSES = ['new', 'contacted', 'payment_pending', 'payment_verified'];

// Never leak private internal adminNotes, raw audit entries, or staff identities to owners.
const OWNER_SELECT =
  'inquiryCode inquiryType business owner contactSnapshot plan planSnapshot offer offerSnapshot requestedAmount currency status offlinePayment.method offlinePayment.reference offlinePayment.verifiedAmount offlinePayment.verifiedAt activation.subscription activation.payment activation.offer activation.activatedAt activation.startsAt activation.endsAt rejectionReason createdAt updatedAt';

const generateInquiryCode = () => {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `INQ-${datePart}-${rand}`;
};

const planSnapshotOf = (plan) => ({
  name: plan.name,
  code: plan.code,
  price: Number(plan.price),
  billingPeriod: plan.billingPeriod,
  durationDays: plan.durationDays,
  offerPostingLimit: plan.offerPostingLimit,
  maximumActiveOffers: plan.maximumActiveOffers,
  featuredOfferAllowance: plan.featuredOfferAllowance,
  imagesPerOffer: plan.imagesPerOffer,
});

const offerSnapshotOf = (offer) => ({
  title: offer.title,
  description: String(offer.description || '').slice(0, 400),
  category: offer.category,
  originalPrice: offer.originalPrice,
  offerPrice: offer.offerPrice,
  discountPercentage: offer.discountPercentage,
  locality: offer.locality || '',
  startsAt: offer.startsAt,
  expiresAt: offer.expiresAt,
});

const sanitizeForOwner = (doc) => {
  if (!doc) return doc;
  const obj = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  delete obj.adminNotes;
  delete obj.auditLog;
  delete obj.idempotencyKey;
  if (obj.offlinePayment) {
    obj.offlinePayment = {
      method: obj.offlinePayment.method || '',
      reference: obj.offlinePayment.reference || '',
      verifiedAmount: obj.offlinePayment.verifiedAmount ?? null,
      verifiedAt: obj.offlinePayment.verifiedAt ?? null,
    };
  }
  if (obj.activation) {
    obj.activation = {
      subscription: obj.activation.subscription ?? null,
      payment: obj.activation.payment ?? null,
      offer: obj.activation.offer ?? null,
      activatedAt: obj.activation.activatedAt ?? null,
      startsAt: obj.activation.startsAt ?? null,
      endsAt: obj.activation.endsAt ?? null,
    };
  }
  return obj;
};

const createInquiry = asyncHandler(async (req, res) => {
  const ownerId = req.user._id;
  const inquiryType = req.body.inquiryType || 'subscription_plan';
  const idempotencyKey = String(req.body.idempotencyKey || '').trim();

  if (idempotencyKey) {
    const existingByKey = await PlanOfferInquiry.findOne({ owner: ownerId, idempotencyKey })
      .populate('business', 'name logoUrl verificationStatus')
      .populate('plan', 'name code price durationDays billingPeriod')
      .populate('offer', 'title status category');
    if (existingByKey) {
      return res.status(200).json({
        success: true,
        deduplicated: true,
        inquiry: sanitizeForOwner(existingByKey),
      });
    }
  }

  const business = await Business.findOne({ _id: req.body.businessId, owner: ownerId, isActive: true });
  if (!business) throw new ApiError(404, 'Business not found', 'BUSINESS_NOT_FOUND');

  let plan = null;
  let planSnapshot = null;
  let requestedAmount = 0;
  if (req.body.planId) {
    plan = await Plan.findOne({ _id: req.body.planId, isActive: true });
    if (!plan) throw new ApiError(404, 'Plan not found', 'PLAN_NOT_FOUND');
    // Free plans activate instantly without creating an offline payment inquiry.
    if (inquiryType === 'subscription_plan' && Number(plan.price) === 0) {
      throw new ApiError(
        422,
        'This plan is free and activates instantly without submitting an inquiry.',
        'FREE_PLAN_INSTANT_ACTIVATION'
      );
    }
    planSnapshot = planSnapshotOf(plan);
    // Amount is ALWAYS server-computed from the authoritative plan record.
    requestedAmount = Number(plan.price);
  }

  let offer = null;
  let offerSnapshot = null;
  if (req.body.offerId) {
    offer = await Offer.findOne({ _id: req.body.offerId, owner: ownerId, business: business._id, isActive: true });
    if (!offer) throw new ApiError(404, 'Offer not found for this business', 'OFFER_NOT_FOUND');
    offerSnapshot = offerSnapshotOf(offer);
  }

  // Prevent duplicate open inquiries for the same business, type, plan, and offer.
  const duplicateOpen = await PlanOfferInquiry.findOne({
    owner: ownerId,
    business: business._id,
    inquiryType,
    plan: plan ? plan._id : null,
    offer: offer ? offer._id : null,
    status: { $in: OPEN_STATUSES },
  });
  if (duplicateOpen) {
    throw new ApiError(
      409,
      `You already have an open inquiry (${duplicateOpen.inquiryCode}) for this selection.`,
      'INQUIRY_ALREADY_OPEN',
      { inquiryId: String(duplicateOpen._id), inquiryCode: duplicateOpen.inquiryCode, status: duplicateOpen.status }
    );
  }

  const contactName = String(req.body.contactName || req.user.name || business.name || 'Business Owner').trim().slice(0, 120);
  const contactPhone = String(req.body.contactPhone || req.user.phone || business.phone || '').trim().slice(0, 24);
  if (!contactPhone) {
    throw new ApiError(422, 'A valid contact phone number is required.', 'CONTACT_PHONE_REQUIRED');
  }

  const now = new Date();
  let inquiry;
  try {
    inquiry = await PlanOfferInquiry.create({
      inquiryCode: generateInquiryCode(),
      inquiryType,
      business: business._id,
      owner: ownerId,
      contactSnapshot: {
        name: contactName,
        phone: contactPhone,
        email: String(req.body.contactEmail ?? req.user.email ?? business.email ?? '').trim().toLowerCase().slice(0, 200),
        whatsapp: String(req.body.whatsapp ?? business.whatsapp ?? contactPhone).trim().slice(0, 24),
        note: String(req.body.note || '').trim().slice(0, 1000),
      },
      plan: plan ? plan._id : null,
      planSnapshot,
      offer: offer ? offer._id : null,
      offerSnapshot,
      requestedAmount,
      currency: 'INR',
      status: 'new',
      idempotencyKey,
      auditLog: [
        {
          action: 'created',
          fromStatus: '',
          toStatus: 'new',
          actorId: ownerId,
          actorRole: 'business_owner',
          note: String(req.body.note || 'Inquiry submitted by business owner').slice(0, 1000),
          meta: { inquiryType, requestedAmount, planCode: plan?.code || null },
          at: now,
        },
      ],
    });
  } catch (error) {
    if (error?.code === 11000 && idempotencyKey) {
      const raced = await PlanOfferInquiry.findOne({ owner: ownerId, idempotencyKey })
        .populate('business', 'name logoUrl verificationStatus')
        .populate('plan', 'name code price durationDays billingPeriod')
        .populate('offer', 'title status category');
      if (raced) {
        return res.status(200).json({ success: true, deduplicated: true, inquiry: sanitizeForOwner(raced) });
      }
    }
    throw error;
  }

  notifyUser({
    io: req.app?.get?.('io'),
    userId: ownerId,
    type: 'payment_update',
    title: 'Inquiry sent to Admin',
    body: `Your inquiry ${inquiry.inquiryCode} has been submitted. Our team will contact you to complete offline verification.`,
    data: { inquiryId: String(inquiry._id), inquiryCode: inquiry.inquiryCode, status: 'new', type: 'plan_offer_inquiry' },
  }).catch(() => {});

  const populated = await PlanOfferInquiry.findById(inquiry._id)
    .select(OWNER_SELECT)
    .populate('business', 'name logoUrl verificationStatus')
    .populate('plan', 'name code price durationDays billingPeriod')
    .populate('offer', 'title status category');

  res.status(201).json({
    success: true,
    inquiry: sanitizeForOwner(populated || inquiry),
  });
});

const listMyInquiries = asyncHandler(async (req, res) => {
  const baseFilter = { owner: req.user._id };
  if (req.query.status) baseFilter.status = req.query.status;
  if (req.query.businessId) baseFilter.business = req.query.businessId;
  if (req.query.inquiryType) baseFilter.inquiryType = req.query.inquiryType;

  const paging = history.read(req.query, baseFilter);
  const rows = await PlanOfferInquiry.find(paging.filter)
    .select(OWNER_SELECT)
    .populate('business', 'name logoUrl verificationStatus')
    .populate('plan', 'name code price durationDays billingPeriod')
    .populate('offer', 'title status category')
    .sort(paging.sort)
    .limit(paging.limit + 1)
    .lean();

  const page = history.result(rows, paging);
  res.json({ success: true, data: page.data.map(sanitizeForOwner), pagination: page.pagination });
});

const getMyInquiry = asyncHandler(async (req, res) => {
  const inquiry = await PlanOfferInquiry.findOne({ _id: req.params.id, owner: req.user._id })
    .select(OWNER_SELECT)
    .populate('business', 'name logoUrl verificationStatus')
    .populate('plan', 'name code price durationDays billingPeriod')
    .populate('offer', 'title status category')
    .lean();
  if (!inquiry) throw new ApiError(404, 'Inquiry not found', 'INQUIRY_NOT_FOUND');
  res.json({ success: true, inquiry: sanitizeForOwner(inquiry) });
});

module.exports = { createInquiry, listMyInquiries, getMyInquiry, OPEN_STATUSES };
