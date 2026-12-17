const express = require('express');
const controller = require('../controllers/commerceController');
const validate = require('../middleware/validate');
const { requireAuth } = require('../middleware/auth');
const { publicReadLimiter, financialLimiter } = require('../middleware/rateLimiters');
const { createPaymentOrderSchema, createServicePaymentOrderSchema, createWalletTopupOrderSchema, retryPaymentSchema, razorpayVerifySchema, offerIdSchema } = require('../validators/hyperlocal.validator');

const router = express.Router();
router.get('/plans', publicReadLimiter, controller.listPlans);
router.get('/subscriptions/mine', requireAuth, controller.listMySubscriptions);
router.get('/payments/mine', requireAuth, controller.listMyPayments);
router.get('/payments/:id/status', requireAuth, validate(offerIdSchema), controller.getPaymentStatus);
router.post('/payments/subscription-orders', requireAuth, financialLimiter, validate(createPaymentOrderSchema), controller.createSubscriptionOrder);
router.post('/payments/service-orders', requireAuth, financialLimiter, validate(createServicePaymentOrderSchema), controller.createServiceOrder);
router.post('/payments/wallet-topup-orders', requireAuth, financialLimiter, validate(createWalletTopupOrderSchema), controller.createWalletTopupOrder);
router.post('/payments/:id/retry', requireAuth, financialLimiter, validate(retryPaymentSchema), controller.retryPayment);
// The app's own leg after the native RazorpayCheckout SDK resolves — authed (unlike
// the browser callback below, which has no app login), and carries a real signature.
router.post('/payments/:id/razorpay-verify', requireAuth, financialLimiter, validate(razorpayVerifySchema), controller.verifyNativePayment);
router.post('/payments/:id/confirm', requireAuth, financialLimiter, validate(offerIdSchema), controller.rejectClientVerification);
router.post('/payments/:id/sync', requireAuth, financialLimiter, validate(offerIdSchema), controller.syncPayment);
// Browser leg of a Razorpay payment. Deliberately not behind requireAuth (the
// phone's browser has no app login) and not behind validate(), which would strip
// Razorpay's body fields; both check their own credentials (signed link / HMAC).
router.get('/payments/:id/razorpay-checkout', controller.razorpayCheckoutPage);
router.post('/payments/:id/razorpay-callback', controller.razorpayCallback);
module.exports = router;
