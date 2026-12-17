const express = require('express');
const controller = require('../controllers/businessController');
const validate = require('../middleware/validate');
const { requireAuth } = require('../middleware/auth');
const {
  publicReadLimiter,
  createPostLimiter,
  mediaUploadLimiter,
} = require('../middleware/rateLimiters');
const { createBusinessSchema, updateBusinessSchema, offerIdSchema } = require('../validators/hyperlocal.validator');

const router = express.Router();
router.get('/mine', publicReadLimiter, requireAuth, controller.listMine);
router.post('/', requireAuth, createPostLimiter, mediaUploadLimiter, validate(createBusinessSchema), controller.createBusiness);
router.put('/:id', requireAuth, createPostLimiter, mediaUploadLimiter, validate(updateBusinessSchema), controller.updateBusiness);
router.get('/:id', publicReadLimiter, validate(offerIdSchema), controller.getBusiness);
module.exports = router;
