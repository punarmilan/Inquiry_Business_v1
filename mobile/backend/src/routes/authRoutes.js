const express = require('express');
const authController = require('../controllers/authController');
const validate = require('../middleware/validate');
const {
  loginLimiter,
  otpLimiter,
  otpIpLimiter,
  oauthLimiter,
  refreshLimiter,
} = require('../middleware/rateLimiters');
const {
  loginWithPasswordSchema,
  oauthLoginSchema,
  oauthRegisterSchema,
  sendOtpSchema,
  verifyOtpSchema,
  refreshSchema,
} = require('../validators/auth.validator');

const router = express.Router();

// validate runs first so otpLimiter keys off a parsed, trimmed phone number.
router.post('/login', loginLimiter, validate(loginWithPasswordSchema), authController.loginWithPassword);
router.post('/oauth', oauthLimiter, validate(oauthLoginSchema), authController.oauthLogin);
router.post('/oauth-register', oauthLimiter, validate(oauthRegisterSchema), authController.oauthRegister);
router.post('/send-otp', otpIpLimiter, validate(sendOtpSchema), otpLimiter, authController.sendOtp);
router.post('/verify-otp', otpIpLimiter, validate(verifyOtpSchema), otpLimiter, authController.verifyOtp);
router.post('/refresh', refreshLimiter, validate(refreshSchema), authController.refresh);
router.post('/logout', refreshLimiter, validate(refreshSchema), authController.logout);

module.exports = router;
