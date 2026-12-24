const express = require('express');
const controller = require('../controllers/inquiryController');
const validate = require('../middleware/validate');
const { requireAuth } = require('../middleware/auth');
const { financialLimiter } = require('../middleware/rateLimiters');
const { createInquirySchema, listMyInquiriesSchema, inquiryIdSchema } = require('../validators/inquiry.validator');

const router = express.Router();
router.post('/', requireAuth, financialLimiter, validate(createInquirySchema), controller.createInquiry);
router.get('/mine', requireAuth, validate(listMyInquiriesSchema), controller.listMyInquiries);
router.get('/:id', requireAuth, validate(inquiryIdSchema), controller.getMyInquiry);

module.exports = router;
