const test = require('node:test');
const assert = require('node:assert/strict');
const controller = require('../src/controllers/inquiryController');
const { requireAdminRole } = require('../src/middleware/auth');
const PlanOfferInquiry = require('../src/models/PlanOfferInquiry');
const Payment = require('../src/models/Payment');
const Subscription = require('../src/models/Subscription');
const Offer = require('../src/models/Offer');
const Notification = require('../src/models/Notification');

const INQ_ID = '507f1f77bcf86cd799439014';
const OWNER_ID = '507f1f77bcf86cd799439011';
const BIZ_ID = '507f1f77bcf86cd799439012';
const PLAN_ID = '507f1f77bcf86cd799439013';
const ADMIN_ID = '507f1f77bcf86cd799439020';

const invoke = (handler, req) =>
  new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      body: undefined,
      status(code) { this.statusCode = code; return this; },
      json(payload) { this.body = payload; resolve(this); return this; },
    };
    handler({ params: { id: INQ_ID }, query: {}, body: {}, admin: { _id: ADMIN_ID, role: 'admin' }, ...req }, res, reject);
  });

const baseInquiry = (overrides = {}) => ({
  _id: INQ_ID,
  inquiryCode: 'INQ-20261224-ABC123',
  inquiryType: 'subscription_plan',
  business: BIZ_ID,
  owner: OWNER_ID,
  plan: PLAN_ID,
  planSnapshot: {
    name: 'Growth',
    code: 'GROWTH',
    price: 999,
    durationDays: 30,
    offerPostingLimit: 10,
    maximumActiveOffers: 5,
    featuredOfferAllowance: 1,
    imagesPerOffer: 4,
  },
  requestedAmount: 999,
  status: 'contacted',
  offlinePayment: { method: '', reference: '', verifiedAmount: null, verifiedAt: null },
  activation: { activatedAt: null },
  auditLog: [],
  ...overrides,
});

test('RBAC blocks staff role from verifying, activating, or rejecting inquiries', () => {
  const guard = requireAdminRole('admin', 'super-admin');
  let err = null;
  guard({ admin: { role: 'staff' } }, {}, (e) => { err = e; });
  assert.equal(err?.statusCode, 403);
  assert.equal(err?.code, 'ADMIN_ROLE_FORBIDDEN');

  let okErr = null;
  guard({ admin: { role: 'admin' } }, {}, (e) => { okErr = e; });
  assert.equal(okErr, undefined);
});

test('updateInquiryStatus allows forward workflow transitions and rejects jumping directly to activated', async (t) => {
  t.mock.method(PlanOfferInquiry, 'findById', async () => baseInquiry({ status: 'new' }));
  let captured = null;
  t.mock.method(PlanOfferInquiry, 'findOneAndUpdate', async (filter, update) => {
    captured = { filter, update };
    return { ...baseInquiry(), status: update.$set.status };
  });
  t.mock.method(Notification, 'create', async () => ({}));

  const ok = await invoke(controller.updateInquiryStatus, { body: { status: 'contacted', adminNotes: 'Called owner' } });
  assert.equal(ok.body.inquiry.status, 'contacted');
  assert.equal(captured.update.$push.auditLog.action, 'status_updated');

  await assert.rejects(
    invoke(controller.updateInquiryStatus, { body: { status: 'activated' } }),
    (err) => err.statusCode === 409 && err.code === 'INQUIRY_STATUS_INVALID'
  );
});

test('verifyOfflinePayment enforces amount match, duplicate reference check, and super-admin override', async (t) => {
  t.mock.method(PlanOfferInquiry, 'findById', async () => baseInquiry({ status: 'payment_pending' }));
  t.mock.method(PlanOfferInquiry, 'exists', async () => null);
  t.mock.method(Payment, 'exists', async () => null);
  t.mock.method(Notification, 'create', async () => ({}));

  // Regular admin cannot verify mismatched amount
  await assert.rejects(
    invoke(controller.verifyOfflinePayment, {
      admin: { _id: ADMIN_ID, role: 'admin' },
      body: { method: 'upi', reference: 'UTR123456', verifiedAmount: 500 },
    }),
    (err) => err.statusCode === 422 && err.code === 'AMOUNT_MISMATCH'
  );

  // Duplicate reference blocked across inquiries/payments
  t.mock.method(Payment, 'exists', async () => ({ _id: 'pay-dup' }));
  await assert.rejects(
    invoke(controller.verifyOfflinePayment, {
      body: { method: 'upi', reference: 'UTR-DUP', verifiedAmount: 999 },
    }),
    (err) => err.statusCode === 409 && err.code === 'PAYMENT_REFERENCE_DUPLICATE'
  );

  // Super-admin override succeeds with reason
  t.mock.method(Payment, 'exists', async () => null);
  let savedUpdate = null;
  t.mock.method(PlanOfferInquiry, 'findOneAndUpdate', async (_f, u) => {
    savedUpdate = u;
    return baseInquiry({ status: 'payment_verified', offlinePayment: { method: 'upi', reference: 'UTR999', verifiedAmount: 800, verifiedAt: new Date() } });
  });
  const ok = await invoke(controller.verifyOfflinePayment, {
    admin: { _id: ADMIN_ID, role: 'super-admin' },
    body: { method: 'upi', reference: 'UTR999', verifiedAmount: 800, amountOverrideReason: 'Festive discount approved' },
  });
  assert.equal(ok.body.inquiry.status, 'payment_verified');
  assert.equal(savedUpdate.$set['offlinePayment.amountOverrideReason'], 'Festive discount approved');
});

test('activateInquiry requires payment_verified, prevents duplicate activation, creates offline Payment & Subscription, and rolls back on failure', async (t) => {
  // Cannot activate before payment verification
  t.mock.method(PlanOfferInquiry, 'findById', async () => baseInquiry({ status: 'payment_pending' }));
  await assert.rejects(
    invoke(controller.activateInquiry, { body: {} }),
    (err) => err.statusCode === 409 && err.code === 'PAYMENT_VERIFICATION_REQUIRED'
  );

  // Happy path
  const verified = baseInquiry({
    status: 'payment_verified',
    offlinePayment: { method: 'upi', reference: 'UTR-OK-1', verifiedAmount: 999, verifiedAt: new Date(), verifiedBy: ADMIN_ID },
  });
  t.mock.method(PlanOfferInquiry, 'findById', async () => verified);
  t.mock.method(PlanOfferInquiry, 'findOneAndUpdate', async () => ({ ...verified, status: 'activated', activation: { activatedAt: new Date() } }));
  t.mock.method(PlanOfferInquiry, 'findByIdAndUpdate', async (_id, u) => ({ ...verified, status: 'activated', activation: u.$set }));
  let createdPay = null;
  t.mock.method(Payment, 'create', async (doc) => { createdPay = { _id: 'pay-new', ...doc }; return createdPay; });
  t.mock.method(Subscription, 'find', () => ({ select: () => ({ lean: async () => [{ _id: 'sub-old' }] }) }));
  t.mock.method(Subscription, 'updateMany', async () => ({}));
  let createdSub = null;
  t.mock.method(Subscription, 'create', async (doc) => { createdSub = { _id: 'sub-new', ...doc }; return createdSub; });
  t.mock.method(Notification, 'create', async () => ({}));

  const res = await invoke(controller.activateInquiry, { body: { note: 'Verified bank receipt' } });
  assert.equal(res.statusCode, 200);
  assert.equal(createdPay.provider, 'offline_admin');
  assert.equal(createdPay.providerPaymentId, 'UTR-OK-1');
  assert.equal(createdSub.quota.offerPostingLimit, 10);

  // Failure triggers compensation (deletes orphan new payment, restores prior active subscription & reverts inquiry)
  let deletedPay = false;
  let restoredSub = false;
  let revertedInq = false;
  t.mock.method(Subscription, 'create', async () => { throw new Error('SUB_WRITE_FAILED'); });
  t.mock.method(Payment, 'deleteOne', async () => { deletedPay = true; return { deletedCount: 1 }; });
  t.mock.method(Subscription, 'updateMany', async (_f, u) => { if (u.$set.status === 'active') restoredSub = true; return {}; });
  t.mock.method(PlanOfferInquiry, 'updateOne', async (_f, u) => { if (u.$set.status === 'payment_verified') revertedInq = true; return {}; });
  await assert.rejects(invoke(controller.activateInquiry, { body: {} }), /SUB_WRITE_FAILED/);
  assert.equal(deletedPay, true);
  assert.equal(restoredSub, true);
  assert.equal(revertedInq, true);
});

test('activateInquiry allows direct approval for free offer_posting inquiry without payment', async (t) => {
  const freeOfferInq = baseInquiry({
    inquiryType: 'offer_posting',
    plan: null,
    planSnapshot: null,
    offer: '507f1f77bcf86cd799439030',
    requestedAmount: 0,
    status: 'new',
  });
  t.mock.method(PlanOfferInquiry, 'findById', async () => freeOfferInq);
  t.mock.method(PlanOfferInquiry, 'findOneAndUpdate', async () => ({ ...freeOfferInq, status: 'activated' }));
  t.mock.method(PlanOfferInquiry, 'findByIdAndUpdate', async () => ({ ...freeOfferInq, status: 'activated' }));
  t.mock.method(Offer, 'findOneAndUpdate', async () => ({ _id: freeOfferInq.offer, status: 'approved' }));
  t.mock.method(Notification, 'create', async () => ({}));

  const res = await invoke(controller.activateInquiry, { body: {} });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.offer.status, 'approved');
  assert.equal(res.body.payment, null);
});

test('rejectInquiry blocks rejecting activated inquiries and records rejection reason', async (t) => {
  t.mock.method(PlanOfferInquiry, 'findById', async () => baseInquiry({ status: 'activated', activation: { activatedAt: new Date() } }));
  await assert.rejects(
    invoke(controller.rejectInquiry, { body: { reason: 'Too late' } }),
    (err) => err.statusCode === 409 && err.code === 'INQUIRY_ALREADY_ACTIVATED'
  );

  t.mock.method(PlanOfferInquiry, 'findById', async () => baseInquiry({ status: 'payment_pending' }));
  t.mock.method(PlanOfferInquiry, 'findOneAndUpdate', async (_f, u) => baseInquiry({ status: 'rejected', rejectionReason: u.$set.rejectionReason }));
  t.mock.method(Notification, 'create', async () => ({}));
  const res = await invoke(controller.rejectInquiry, { body: { reason: 'Payment not received' } });
  assert.equal(res.body.inquiry.status, 'rejected');
  assert.equal(res.body.inquiry.rejectionReason, 'Payment not received');
});
