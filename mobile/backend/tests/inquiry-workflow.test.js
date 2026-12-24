const test = require('node:test');
const assert = require('node:assert/strict');

const env = require('../src/config/env');
const inquiryController = require('../src/controllers/inquiryController');
const commerceController = require('../src/controllers/commerceController');
const { createInquirySchema } = require('../src/validators/inquiry.validator');
const PlanOfferInquiry = require('../src/models/PlanOfferInquiry');
const Business = require('../src/models/Business');
const Plan = require('../src/models/Plan');
const Offer = require('../src/models/Offer');
const Notification = require('../src/models/Notification');

const OWNER_ID = '507f1f77bcf86cd799439011';
const BIZ_ID = '507f1f77bcf86cd799439012';
const PLAN_ID = '507f1f77bcf86cd799439013';
const INQ_ID = '507f1f77bcf86cd799439014';

const invoke = (handler, req) =>
  new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      body: undefined,
      status(code) { this.statusCode = code; return this; },
      json(payload) { this.body = payload; resolve(this); return this; },
    };
    handler({ params: {}, query: {}, body: {}, app: { get: () => undefined }, ...req }, res, reject);
  });

const queryChain = (result) => {
  const chain = {
    select: () => chain,
    populate: () => chain,
    sort: () => chain,
    limit: () => chain,
    lean: async () => result,
    then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
  };
  return chain;
};

test('createInquiry computes requestedAmount from Plan.price, rejects free plans, and hides private adminNotes', async (t) => {
  t.mock.method(Business, 'findOne', async () => ({ _id: BIZ_ID, owner: OWNER_ID, name: 'Test Biz', phone: '+919876543210' }));
  t.mock.method(Plan, 'findOne', async () => ({ _id: PLAN_ID, name: 'Growth', code: 'GROWTH', price: 999, durationDays: 30, billingPeriod: 'monthly' }));
  t.mock.method(PlanOfferInquiry, 'findOne', (filter) => {
    if (filter.idempotencyKey) return queryChain(null);
    return null;
  });
  let savedDoc = null;
  t.mock.method(PlanOfferInquiry, 'create', async (doc) => {
    savedDoc = { _id: INQ_ID, ...doc, adminNotes: 'INTERNAL SECRET NOTE' };
    return savedDoc;
  });
  t.mock.method(PlanOfferInquiry, 'findById', () => queryChain(savedDoc));
  t.mock.method(Notification, 'create', async () => ({ _id: 'n1' }));

  const res = await invoke(inquiryController.createInquiry, {
    user: { _id: OWNER_ID, name: 'Asha', phone: '+919876543210', email: 'asha@example.com' },
    body: {
      inquiryType: 'subscription_plan',
      businessId: BIZ_ID,
      planId: PLAN_ID,
      requestedAmount: 1, // ignored / stripped — server computes 999
      idempotencyKey: 'key-123',
      note: 'Call after 5pm',
    },
  });

  assert.equal(res.statusCode, 201);
  assert.equal(savedDoc.requestedAmount, 999);
  assert.equal(savedDoc.status, 'new');
  assert.match(savedDoc.inquiryCode, /^INQ-\d{8}-[A-F0-9]{6}$/);
  assert.equal(savedDoc.auditLog.length, 1);
  assert.equal(res.body.inquiry.adminNotes, undefined);
  assert.equal(res.body.inquiry.auditLog, undefined);
});

test('createInquiry rejects free plans, blocks duplicate open inquiries, and deduplicates idempotency keys', async (t) => {
  t.mock.method(Business, 'findOne', async () => ({ _id: BIZ_ID, owner: OWNER_ID, name: 'Biz', phone: '+919876543210' }));
  t.mock.method(Plan, 'findOne', async () => ({ _id: PLAN_ID, name: 'Free', code: 'FREE', price: 0, durationDays: 30 }));
  t.mock.method(PlanOfferInquiry, 'findOne', () => queryChain(null));

  await assert.rejects(
    invoke(inquiryController.createInquiry, {
      user: { _id: OWNER_ID, phone: '+919876543210' },
      body: { inquiryType: 'subscription_plan', businessId: BIZ_ID, planId: PLAN_ID },
    }),
    (err) => err.statusCode === 422 && err.code === 'FREE_PLAN_INSTANT_ACTIVATION'
  );

  t.mock.method(Plan, 'findOne', async () => ({ _id: PLAN_ID, name: 'Pro', code: 'PRO', price: 499, durationDays: 30 }));
  t.mock.method(PlanOfferInquiry, 'findOne', async () => ({ _id: INQ_ID, inquiryCode: 'INQ-OPEN', status: 'contacted' }));
  await assert.rejects(
    invoke(inquiryController.createInquiry, {
      user: { _id: OWNER_ID, phone: '+919876543210' },
      body: { inquiryType: 'subscription_plan', businessId: BIZ_ID, planId: PLAN_ID },
    }),
    (err) => err.statusCode === 409 && err.code === 'INQUIRY_ALREADY_OPEN'
  );

  t.mock.method(PlanOfferInquiry, 'findOne', () => queryChain({ _id: INQ_ID, inquiryCode: 'INQ-IDEM', status: 'new', adminNotes: 'secret' }));
  const dedupRes = await invoke(inquiryController.createInquiry, {
    user: { _id: OWNER_ID, phone: '+919876543210' },
    body: { inquiryType: 'subscription_plan', businessId: BIZ_ID, planId: PLAN_ID, idempotencyKey: 'idem-1' },
  });
  assert.equal(dedupRes.statusCode, 200);
  assert.equal(dedupRes.body.deduplicated, true);
  assert.equal(dedupRes.body.inquiry.adminNotes, undefined);
});

test('createInquiry validator requires plan for subscription_plan and blocks online wallet top-up when flag is false', async (t) => {
  assert.ok(createInquirySchema.validate({ body: { inquiryType: 'subscription_plan', businessId: BIZ_ID } }).error);
  assert.equal(
    createInquirySchema.validate({ body: { inquiryType: 'subscription_plan', businessId: BIZ_ID, planId: PLAN_ID } }).error,
    undefined
  );

  const orig = env.onlinePaymentsEnabled;
  t.after(() => { env.onlinePaymentsEnabled = orig; });
  env.onlinePaymentsEnabled = false;

  await assert.rejects(
    invoke(commerceController.createWalletTopupOrder, {
      user: { _id: OWNER_ID, wallet: { status: 'verified' } },
      body: { amount: 500 },
    }),
    (err) => err.statusCode === 503 && err.code === 'ONLINE_PAYMENTS_DISABLED'
  );
});

test('getMyInquiry enforces strict ownership and strips admin fields', async (t) => {
  t.mock.method(PlanOfferInquiry, 'findOne', (filter) =>
    queryChain(String(filter.owner) === OWNER_ID ? { _id: INQ_ID, inquiryCode: 'INQ-1', adminNotes: 'hidden', auditLog: [] } : null)
  );
  await assert.rejects(
    invoke(inquiryController.getMyInquiry, { params: { id: INQ_ID }, user: { _id: '507f1f77bcf86cd799439099' } }),
    (err) => err.statusCode === 404 && err.code === 'INQUIRY_NOT_FOUND'
  );
  const ok = await invoke(inquiryController.getMyInquiry, { params: { id: INQ_ID }, user: { _id: OWNER_ID } });
  assert.equal(ok.body.inquiry.inquiryCode, 'INQ-1');
  assert.equal(ok.body.inquiry.adminNotes, undefined);
  assert.equal(ok.body.inquiry.auditLog, undefined);
});

test('createInquiry supports offer_posting inquiries bound to owner offer', async (t) => {
  t.mock.method(Business, 'findOne', async () => ({ _id: BIZ_ID, owner: OWNER_ID, name: 'Biz', phone: '+919876543210' }));
  t.mock.method(Offer, 'findOne', async () => ({ _id: '507f1f77bcf86cd799439015', title: 'Diwali Sale', category: 'Food', originalPrice: 500, offerPrice: 299 }));
  t.mock.method(PlanOfferInquiry, 'findOne', () => queryChain(null));
  let docCreated;
  t.mock.method(PlanOfferInquiry, 'create', async (doc) => { docCreated = { _id: INQ_ID, ...doc }; return docCreated; });
  t.mock.method(PlanOfferInquiry, 'findById', () => queryChain(docCreated));
  t.mock.method(Notification, 'create', async () => ({ _id: 'n2' }));

  const res = await invoke(inquiryController.createInquiry, {
    user: { _id: OWNER_ID, phone: '+919876543210' },
    body: { inquiryType: 'offer_posting', businessId: BIZ_ID, offerId: '507f1f77bcf86cd799439015' },
  });
  assert.equal(res.statusCode, 201);
  assert.equal(docCreated.requestedAmount, 0);
  assert.equal(docCreated.offerSnapshot.title, 'Diwali Sale');
});
