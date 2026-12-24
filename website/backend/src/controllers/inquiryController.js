const PlanOfferInquiry = require('../models/PlanOfferInquiry');
const Business = require('../models/Business');
const Offer = require('../models/Offer');
const Payment = require('../models/Payment');
const Subscription = require('../models/Subscription');
const Notification = require('../models/Notification');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { getPagination, paginatedResponse } = require('../utils/pagination');

const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const notifyUser = ({ userId, title, body, data }) =>
  Notification.create({ user: userId, type: 'payment_update', title, body, data }).catch(() => {});

const STATUS_TRANSITIONS = {
  new: ['new', 'contacted', 'payment_pending'],
  contacted: ['contacted', 'payment_pending'],
  payment_pending: ['payment_pending'],
};

const INQUIRY_POPULATE = [
  { path: 'business', select: 'name category logoUrl verificationStatus city phone whatsapp address' },
  { path: 'owner', select: 'name phone email photoUrl' },
  { path: 'plan', select: 'name code price durationDays billingPeriod offerPostingLimit maximumActiveOffers' },
  { path: 'offer', select: 'title status category originalPrice offerPrice discountPercentage isFeatured featuredUntil' },
  { path: 'offlinePayment.verifiedBy', select: 'name email role' },
  { path: 'activation.activatedBy', select: 'name email role' },
];

const getInquirySummary = asyncHandler(async (_req, res) => {
  const rows = await PlanOfferInquiry.aggregate([
    { $group: { _id: '$status', count: { $sum: 1 } } },
  ]);
  const counts = {
    new: 0,
    contacted: 0,
    payment_pending: 0,
    payment_verified: 0,
    activated: 0,
    rejected: 0,
  };
  for (const row of rows) {
    if (Object.prototype.hasOwnProperty.call(counts, row._id)) {
      counts[row._id] = row.count;
    }
  }
  const openTotal = counts.new + counts.contacted + counts.payment_pending + counts.payment_verified;
  res.json({ success: true, summary: { ...counts, openTotal } });
});

const listInquiries = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.status) filter.status = req.query.status;
  if (req.query.inquiryType) filter.inquiryType = req.query.inquiryType;

  if (req.query.cityId) {
    const businessIds = await Business.find({ city: req.query.cityId }).distinct('_id');
    filter.business = { $in: businessIds };
  }

  const term = String(req.query.search || '').trim();
  if (term) {
    const rx = new RegExp(escapeRegex(term), 'i');
    filter.$or = [
      { inquiryCode: rx },
      { 'contactSnapshot.name': rx },
      { 'contactSnapshot.phone': rx },
      { 'offlinePayment.reference': rx },
    ];
  }

  const { page, limit, skip } = getPagination(req.query);
  let cursor = PlanOfferInquiry.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean();
  for (const spec of INQUIRY_POPULATE) cursor = cursor.populate(spec);
  const [data, total] = await Promise.all([cursor, PlanOfferInquiry.countDocuments(filter)]);
  res.json({ success: true, ...paginatedResponse({ data, total, page, limit }) });
});

const getInquiry = asyncHandler(async (req, res) => {
  let q = PlanOfferInquiry.findById(req.params.id);
  for (const spec of INQUIRY_POPULATE) q = q.populate(spec);
  const inquiry = await q.lean();
  if (!inquiry) throw new ApiError(404, 'Inquiry not found', 'INQUIRY_NOT_FOUND');
  res.json({ success: true, inquiry });
});

const updateInquiryStatus = asyncHandler(async (req, res) => {
  const existing = await PlanOfferInquiry.findById(req.params.id);
  if (!existing) throw new ApiError(404, 'Inquiry not found', 'INQUIRY_NOT_FOUND');

  const nextStatus = req.body.status || existing.status;
  if (req.body.status && req.body.status !== existing.status) {
    const allowed = STATUS_TRANSITIONS[existing.status] || [];
    if (!allowed.includes(nextStatus)) {
      throw new ApiError(
        409,
        `Cannot move inquiry from "${existing.status}" to "${nextStatus}" using status update.`,
        'INQUIRY_STATUS_INVALID'
      );
    }
  }

  const set = { status: nextStatus };
  if (req.body.adminNotes !== undefined) set.adminNotes = req.body.adminNotes;

  const updated = await PlanOfferInquiry.findOneAndUpdate(
    { _id: existing._id, status: existing.status },
    {
      $set: set,
      $push: {
        auditLog: {
          action: req.body.status && req.body.status !== existing.status ? 'status_updated' : 'note_updated',
          fromStatus: existing.status,
          toStatus: nextStatus,
          actorId: req.admin._id,
          actorRole: req.admin.role,
          note: req.body.adminNotes !== undefined ? req.body.adminNotes.slice(0, 500) : `Status set to ${nextStatus}`,
          at: new Date(),
        },
      },
    },
    { new: true }
  );
  if (!updated) throw new ApiError(409, 'Inquiry changed while updating; please refresh.', 'INQUIRY_STATUS_CONFLICT');

  if (nextStatus !== existing.status) {
    notifyUser({
      userId: updated.owner,
      title: 'Inquiry status updated',
      body: `Inquiry ${updated.inquiryCode} is now ${nextStatus.replace(/_/g, ' ')}.`,
      data: { inquiryId: String(updated._id), inquiryCode: updated.inquiryCode, status: nextStatus, type: 'plan_offer_inquiry' },
    });
  }

  res.json({ success: true, inquiry: updated });
});

const verifyOfflinePayment = asyncHandler(async (req, res) => {
  const existing = await PlanOfferInquiry.findById(req.params.id);
  if (!existing) throw new ApiError(404, 'Inquiry not found', 'INQUIRY_NOT_FOUND');

  if (!['new', 'contacted', 'payment_pending'].includes(existing.status) || existing.offlinePayment?.verifiedAt) {
    throw new ApiError(409, 'Offline payment can only be verified for an unverified pending inquiry.', 'INQUIRY_NOT_VERIFIABLE');
  }

  const verifiedAmount = Number(req.body.verifiedAmount);
  const requestedAmount = Number(existing.requestedAmount || 0);
  const overrideReason = String(req.body.amountOverrideReason || '').trim();

  if (verifiedAmount !== requestedAmount) {
    if (req.admin.role !== 'super-admin' || overrideReason.length < 5) {
      throw new ApiError(
        422,
        `Verified amount (₹${verifiedAmount}) does not match requested amount (₹${requestedAmount}). Super-admin override with a reason is required.`,
        'AMOUNT_MISMATCH'
      );
    }
  }

  const reference = String(req.body.reference).trim();
  const [dupInquiry, dupPayment] = await Promise.all([
    PlanOfferInquiry.exists({ 'offlinePayment.reference': reference, _id: { $ne: existing._id } }),
    Payment.exists({ providerPaymentId: reference }),
  ]);
  if (dupInquiry || dupPayment) {
    throw new ApiError(409, 'This offline payment reference has already been used.', 'PAYMENT_REFERENCE_DUPLICATE');
  }

  const now = new Date();
  let updated;
  try {
    updated = await PlanOfferInquiry.findOneAndUpdate(
      {
        _id: existing._id,
        status: { $in: ['new', 'contacted', 'payment_pending'] },
        'offlinePayment.verifiedAt': null,
      },
      {
        $set: {
          status: 'payment_verified',
          'offlinePayment.method': req.body.method,
          'offlinePayment.reference': reference,
          'offlinePayment.verifiedAmount': verifiedAmount,
          'offlinePayment.verifiedBy': req.admin._id,
          'offlinePayment.verifiedAt': now,
          'offlinePayment.verificationNote': String(req.body.note || '').trim(),
          'offlinePayment.amountOverrideReason': verifiedAmount !== requestedAmount ? overrideReason : '',
        },
        $push: {
          auditLog: {
            action: 'payment_verified',
            fromStatus: existing.status,
            toStatus: 'payment_verified',
            actorId: req.admin._id,
            actorRole: req.admin.role,
            note: String(req.body.note || `Offline ${req.body.method} payment verified (${reference})`).slice(0, 1000),
            meta: {
              method: req.body.method,
              reference,
              requestedAmount,
              verifiedAmount,
              overridden: verifiedAmount !== requestedAmount,
            },
            at: now,
          },
        },
      },
      { new: true }
    );
  } catch (error) {
    if (error?.code === 11000) {
      throw new ApiError(409, 'This offline payment reference has already been used.', 'PAYMENT_REFERENCE_DUPLICATE');
    }
    throw error;
  }
  if (!updated) throw new ApiError(409, 'Inquiry payment was already verified or status changed.', 'INQUIRY_NOT_VERIFIABLE');

  notifyUser({
    userId: updated.owner,
    title: 'Offline payment verified',
    body: `Payment for inquiry ${updated.inquiryCode} (₹${verifiedAmount}) has been verified. Activation is next.`,
    data: { inquiryId: String(updated._id), inquiryCode: updated.inquiryCode, status: 'payment_verified', type: 'plan_offer_inquiry' },
  });

  res.json({ success: true, inquiry: updated });
});

const activateInquiry = asyncHandler(async (req, res) => {
  const existing = await PlanOfferInquiry.findById(req.params.id);
  if (!existing) throw new ApiError(404, 'Inquiry not found', 'INQUIRY_NOT_FOUND');

  if (existing.status === 'activated' || existing.activation?.activatedAt) {
    throw new ApiError(409, 'This inquiry has already been activated.', 'INQUIRY_ALREADY_ACTIVATED');
  }

  // Free offer-posting approvals without a paid plan do not require offline payment first.
  const isFreeOfferApproval =
    existing.inquiryType === 'offer_posting' && !existing.plan && Number(existing.requestedAmount) === 0 && Boolean(existing.offer);
  const allowedStatuses = isFreeOfferApproval
    ? ['new', 'contacted', 'payment_pending', 'payment_verified']
    : ['payment_verified'];

  if (!allowedStatuses.includes(existing.status)) {
    throw new ApiError(409, 'Verify the offline payment before activating this inquiry.', 'PAYMENT_VERIFICATION_REQUIRED');
  }
  if (existing.plan && !existing.planSnapshot?.durationDays) {
    throw new ApiError(422, 'Inquiry plan snapshot is missing duration metadata.', 'PLAN_SNAPSHOT_MISSING');
  }

  const now = new Date();
  const claimed = await PlanOfferInquiry.findOneAndUpdate(
    { _id: existing._id, status: { $in: allowedStatuses }, 'activation.activatedAt': null },
    {
      $set: {
        status: 'activated',
        'activation.activatedBy': req.admin._id,
        'activation.activatedAt': now,
      },
      $push: {
        auditLog: {
          action: 'activated',
          fromStatus: existing.status,
          toStatus: 'activated',
          actorId: req.admin._id,
          actorRole: req.admin.role,
          note: String(req.body.note || (isFreeOfferApproval ? 'Free offer approved' : 'Plan/offer activated after offline verification')).slice(0, 1000),
          at: now,
        },
      },
    },
    { new: true }
  );
  if (!claimed) {
    throw new ApiError(409, 'This inquiry was already activated or modified; please refresh.', 'INQUIRY_ALREADY_ACTIVATED');
  }

  let createdPayment = null;
  let createdSubscription = null;
  let previousActiveSubIds = [];
  let approvedOffer = null;
  let startsAt = now;
  let endsAt = null;

  try {
    if (claimed.plan && claimed.planSnapshot) {
      const amount = claimed.offlinePayment?.verifiedAmount ?? claimed.requestedAmount ?? 0;
      const offlineRef = claimed.offlinePayment?.reference || `OFL-${claimed.inquiryCode}`;
      const orderId = `OFL-${claimed.inquiryCode}`;
      createdPayment = await Payment.create({
        orderId,
        user: claimed.owner,
        business: claimed.business,
        type: 'subscription',
        plan: claimed.plan,
        amount,
        currency: 'INR',
        provider: 'offline_admin',
        providerPaymentId: offlineRef,
        status: 'verified',
        planSnapshot: claimed.planSnapshot,
        verifiedAt: claimed.offlinePayment?.verifiedAt || now,
        verifiedBy: claimed.offlinePayment?.verifiedBy || req.admin._id,
        metadata: {
          inquiryId: String(claimed._id),
          inquiryCode: claimed.inquiryCode,
          offlineMethod: claimed.offlinePayment?.method || '',
          verificationNote: claimed.offlinePayment?.verificationNote || '',
          activationNote: String(req.body.note || '').trim(),
        },
      });

      endsAt = new Date(startsAt);
      endsAt.setUTCDate(endsAt.getUTCDate() + Number(claimed.planSnapshot.durationDays));

      const priorActive = await Subscription.find({ business: claimed.business, status: 'active' }).select('_id').lean();
      previousActiveSubIds = priorActive.map((s) => s._id);
      if (previousActiveSubIds.length > 0) {
        await Subscription.updateMany(
          { _id: { $in: previousActiveSubIds }, status: 'active' },
          { $set: { status: 'cancelled' } }
        );
      }
      createdSubscription = await Subscription.create({
        business: claimed.business,
        owner: claimed.owner,
        plan: claimed.plan,
        payment: createdPayment._id,
        status: 'active',
        startsAt,
        endsAt,
        quota: {
          offerPostingLimit: claimed.planSnapshot.offerPostingLimit,
          maximumActiveOffers: claimed.planSnapshot.maximumActiveOffers,
          featuredOfferAllowance: claimed.planSnapshot.featuredOfferAllowance,
          imagesPerOffer: claimed.planSnapshot.imagesPerOffer,
        },
        usage: { offersPosted: 0, featuredOffersUsed: 0 },
      });
    }

    if (claimed.offer) {
      const offerUpdate = {
        status: 'approved',
        moderationReason: '',
        moderatedBy: req.admin._id,
        moderatedAt: now,
      };
      if (claimed.inquiryType === 'featured_offer') {
        const featuredDays = Number(req.body.featuredDays || claimed.planSnapshot?.durationDays || 7);
        const featuredUntil = new Date(now);
        featuredUntil.setUTCDate(featuredUntil.getUTCDate() + featuredDays);
        offerUpdate.isFeatured = true;
        offerUpdate.featuredUntil = featuredUntil;
        if (!endsAt) endsAt = featuredUntil;
      }
      approvedOffer = await Offer.findOneAndUpdate(
        { _id: claimed.offer, business: claimed.business },
        { $set: offerUpdate },
        { new: true }
      );
    }

    const finalInquiry = await PlanOfferInquiry.findByIdAndUpdate(
      claimed._id,
      {
        $set: {
          'activation.payment': createdPayment?._id || null,
          'activation.subscription': createdSubscription?._id || null,
          'activation.offer': approvedOffer?._id || null,
          'activation.startsAt': startsAt,
          'activation.endsAt': endsAt,
        },
      },
      { new: true }
    );

    notifyUser({
      userId: claimed.owner,
      title: createdSubscription ? 'Subscription plan activated' : 'Offer approved',
      body: createdSubscription
        ? `Your plan (${claimed.planSnapshot?.name || 'Plan'}) for inquiry ${claimed.inquiryCode} is now active.`
        : `Your offer inquiry ${claimed.inquiryCode} has been approved and activated.`,
      data: {
        inquiryId: String(claimed._id),
        inquiryCode: claimed.inquiryCode,
        status: 'activated',
        paymentId: createdPayment ? String(createdPayment._id) : undefined,
        offerId: approvedOffer ? String(approvedOffer._id) : undefined,
        type: 'plan_offer_inquiry',
      },
    });

    res.json({
      success: true,
      inquiry: finalInquiry || claimed,
      payment: createdPayment,
      subscription: createdSubscription,
      offer: approvedOffer,
    });
  } catch (error) {
    // Compensate cleanly so a partial failure never leaves a stranded activated inquiry or orphan payment.
    if (createdPayment && !createdSubscription) {
      await Payment.deleteOne({ _id: createdPayment._id }).catch(() => {});
    }
    if (!createdSubscription && previousActiveSubIds.length > 0) {
      await Subscription.updateMany(
        { _id: { $in: previousActiveSubIds }, status: 'cancelled' },
        { $set: { status: 'active' } }
      ).catch(() => {});
    }
    await PlanOfferInquiry.updateOne(
      { _id: claimed._id, status: 'activated' },
      {
        $set: {
          status: existing.status,
          'activation.activatedBy': null,
          'activation.activatedAt': null,
        },
        $push: {
          auditLog: {
            action: 'activation_rolled_back',
            fromStatus: 'activated',
            toStatus: existing.status,
            actorId: req.admin._id,
            actorRole: req.admin.role,
            note: `Activation failed and reverted: ${error.code || error.name || 'ERROR'}`,
            at: new Date(),
          },
        },
      }
    ).catch(() => {});
    throw error;
  }
});

const rejectInquiry = asyncHandler(async (req, res) => {
  const existing = await PlanOfferInquiry.findById(req.params.id);
  if (!existing) throw new ApiError(404, 'Inquiry not found', 'INQUIRY_NOT_FOUND');
  if (existing.status === 'activated' || existing.activation?.activatedAt) {
    throw new ApiError(409, 'Activated inquiries cannot be rejected.', 'INQUIRY_ALREADY_ACTIVATED');
  }
  if (existing.status === 'rejected') {
    throw new ApiError(409, 'This inquiry is already rejected.', 'INQUIRY_ALREADY_REJECTED');
  }

  const now = new Date();
  const reason = String(req.body.reason).trim();
  const updated = await PlanOfferInquiry.findOneAndUpdate(
    { _id: existing._id, status: { $nin: ['activated', 'rejected'] } },
    {
      $set: { status: 'rejected', rejectionReason: reason },
      $push: {
        auditLog: {
          action: 'rejected',
          fromStatus: existing.status,
          toStatus: 'rejected',
          actorId: req.admin._id,
          actorRole: req.admin.role,
          note: reason,
          at: now,
        },
      },
    },
    { new: true }
  );
  if (!updated) throw new ApiError(409, 'Inquiry status changed while rejecting; please refresh.', 'INQUIRY_STATUS_CONFLICT');

  notifyUser({
    userId: updated.owner,
    title: 'Inquiry rejected',
    body: `Inquiry ${updated.inquiryCode} was rejected. ${reason}`.slice(0, 300),
    data: { inquiryId: String(updated._id), inquiryCode: updated.inquiryCode, status: 'rejected', type: 'plan_offer_inquiry' },
  });

  res.json({ success: true, inquiry: updated });
});

module.exports = {
  getInquirySummary,
  listInquiries,
  getInquiry,
  updateInquiryStatus,
  verifyOfflinePayment,
  activateInquiry,
  rejectInquiry,
};
