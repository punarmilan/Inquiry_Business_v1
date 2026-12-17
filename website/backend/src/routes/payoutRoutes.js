const express = require('express');
const payoutController = require('../controllers/payoutController');
const validate = require('../middleware/validate');
const { requireAdminAuth, requireAdminRole } = require('../middleware/auth');
const { listPayoutsSchema, payoutIdSchema } = require('../validators/payout.validator');

const router = express.Router();

router.use(requireAdminAuth);
router.use(requireAdminRole('admin', 'super-admin'));

router.get('/', validate(listPayoutsSchema), payoutController.listPayouts);
router.put('/:id/pay', validate(payoutIdSchema), payoutController.markPayoutPaid);

module.exports = router;
