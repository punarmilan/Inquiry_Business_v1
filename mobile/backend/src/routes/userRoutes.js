const express = require('express');
const userController = require('../controllers/userController');
const validate = require('../middleware/validate');
const { requireAuth } = require('../middleware/auth');
const { mediaUploadLimiter, financialLimiter } = require('../middleware/rateLimiters');
const { upsertProfileSchema, accountTypeRequestSchema } = require('../validators/user.validator');
const { walletAmountSchema, listWalletTransactionsSchema } = require('../validators/wallet.validator');
const { Joi, objectId } = require('../validators/common');

const router = express.Router();

const userIdSchema = Joi.object({
  body: Joi.object({}),
  query: Joi.object({}),
  params: Joi.object({
    id: objectId.required(),
  }).required(),
});

router.get('/profile', requireAuth, userController.getProfile);
router.post('/profile', requireAuth, mediaUploadLimiter, validate(upsertProfileSchema), userController.upsertProfile);
router.put('/profile', requireAuth, mediaUploadLimiter, validate(upsertProfileSchema), userController.updateProfile);
router.delete('/profile', requireAuth, userController.deleteAccount);
router.get('/:id/rating', requireAuth, validate(userIdSchema), userController.getUserRating);
router.get('/:id/profile', requireAuth, validate(userIdSchema), userController.getPublicProfile);

router.post(
  '/account-type/request',
  requireAuth,
  validate(accountTypeRequestSchema),
  userController.requestAccountTypeChange
);
router.delete('/account-type/request', requireAuth, userController.cancelAccountTypeChangeRequest);

router.get('/wallet/transactions', requireAuth, validate(listWalletTransactionsSchema), userController.listWalletTransactions);
router.post('/wallet/add-money', requireAuth, financialLimiter, validate(walletAmountSchema), userController.addMoney);
router.post('/wallet/withdraw', requireAuth, financialLimiter, validate(walletAmountSchema), userController.requestWithdrawal);

module.exports = router;
