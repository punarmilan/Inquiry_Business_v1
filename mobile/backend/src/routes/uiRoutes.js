const express = require('express');
const controller = require('../controllers/uiController');
const schemas = require('../validators/ui.validator');
const { runtimeLimiter } = require('../middleware/rateLimiters');

const router = express.Router();
router.get('/runtime', runtimeLimiter, schemas.validate(schemas.runtime), controller.runtime);
router.get('/assets/:id', runtimeLimiter, schemas.validate(schemas.assetRead), controller.asset);

module.exports = router;
