const express = require('express');
const controller = require('../controllers/offerController');
const homeShowcase = require('../controllers/homeShowcaseController');
const validate = require('../middleware/validate');
const { requireAuth } = require('../middleware/auth');
const {
  publicReadLimiter,
  searchLimiter,
  createPostLimiter,
  mediaUploadLimiter,
} = require('../middleware/rateLimiters');
const {
  nearbyOffersSchema, createOfferSchema, updateOfferSchema, offerIdSchema, offerDetailsSchema, analyticsSchema,
} = require('../validators/hyperlocal.validator');

const router = express.Router();
router.get('/nearby', publicReadLimiter, searchLimiter, validate(nearbyOffersSchema), controller.nearbyOffers);
router.get('/home-showcase', publicReadLimiter, searchLimiter, validate(nearbyOffersSchema), homeShowcase.getHomeShowcase);
router.get('/mine', publicReadLimiter, requireAuth, controller.listMine);
router.get('/saved', publicReadLimiter, requireAuth, controller.listSaved);
router.post('/', requireAuth, createPostLimiter, mediaUploadLimiter, validate(createOfferSchema), controller.createOffer);
router.put('/:id', requireAuth, createPostLimiter, mediaUploadLimiter, validate(updateOfferSchema), controller.updateOffer);
router.delete('/:id', requireAuth, createPostLimiter, validate(offerIdSchema), controller.deleteOffer);
router.post('/:id/save', requireAuth, publicReadLimiter, validate(offerIdSchema), controller.toggleSave);
router.post('/:id/analytics', publicReadLimiter, validate(analyticsSchema), controller.recordAnalytics);
router.get('/:id', publicReadLimiter, validate(offerDetailsSchema), controller.getOffer);
module.exports = router;
