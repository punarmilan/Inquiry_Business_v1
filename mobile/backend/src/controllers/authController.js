const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const User = require('../models/User');
const OtpVerification = require('../models/OtpVerification');
const RefreshToken = require('../models/RefreshToken');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { hashOtp, hashToken } = require('../utils/crypto');
const { issueTokenPair } = require('../utils/tokens');
const { normalizePhone } = require('../utils/phone');
const { verifyOauthProfile } = require('../services/oauthService');
const otpDeliveryService = require('../services/otpDeliveryService');
const stagingOtpAuthService = require('../services/stagingOtpAuthService');

const generateOtp = () => String(crypto.randomInt(1000, 10000));

// OAuth profile verification is shared with provider applications so both flows use the
// same server-side token and audience checks.

// Accounts are always created phone-first (see verifyOtp's register branch below) — email is
// only ever a secondary, optional identifier a user adds later from their profile. So an OTP
// request identifies the account by whichever of phone/email was sent (validators enforce
// exactly one), but only phone can ever *create* a new account.
const resolveIdentifier = (body) => {
  if (body.email) {
    return { field: 'email', value: String(body.email).trim().toLowerCase() };
  }
  return { field: 'phone', value: normalizePhone(body.phone) };
};

const loginWithPassword = asyncHandler(async (req, res) => {
  const { field, value } = resolveIdentifier(req.body);
  const { password } = req.body;

  const identifierValues = field === 'phone' && value.startsWith('+91') ? [value, value.slice(3)] : [value];
  const user = await User.findOne({ [field]: identifierValues.length === 1 ? value : { $in: identifierValues } });
  if (!user || !user.name) {
    throw new ApiError(404, 'No account found. Please register first.', 'USER_NOT_REGISTERED');
  }

  if (!user.isActive) {
    throw new ApiError(401, 'User session is no longer active', 'USER_INACTIVE');
  }

  if (user.isBlocked) {
    throw new ApiError(403, 'User is blocked', 'USER_BLOCKED');
  }

  if (!user.passwordHash) {
    throw new ApiError(401, 'Password login is not set up. Please use OTP login.', 'PASSWORD_NOT_SET');
  }

  const passwordMatches = await bcrypt.compare(password, user.passwordHash);
  if (!passwordMatches) {
    throw new ApiError(401, 'Invalid credentials', 'INVALID_CREDENTIALS');
  }

  const tokens = await issueTokenPair(user);
  res.json({
    success: true,
    user,
    isNewUser: false,
    ...tokens,
  });
});

// Google/Facebook login only ever authenticates an *existing* account whose profile already
// has this email attached — same rule as email-based OTP login (see resolveIdentifier above).
// It never creates a new account, since accounts are always created phone-first.
const oauthLogin = asyncHandler(async (req, res) => {
  const { provider, token } = req.body;
  const profile = await verifyOauthProfile(provider, token);

  const user = await User.findOne({ email: profile.email });
  if (!user || !user.name) {
    throw new ApiError(
      404,
      'No account found with this email. Please register with your phone number first.',
      'USER_NOT_REGISTERED'
    );
  }

  if (!user.isActive) {
    throw new ApiError(401, 'User session is no longer active', 'USER_INACTIVE');
  }

  if (user.isBlocked) {
    throw new ApiError(403, 'User is blocked', 'USER_BLOCKED');
  }

  const tokens = await issueTokenPair(user);
  res.json({
    success: true,
    user,
    isNewUser: false,
    ...tokens,
  });
});

// Creates a new account straight from a verified Google/Facebook profile — the one exception
// to "accounts are always created phone-first via OTP". The tradeoff: phone ownership is NOT
// verified here (no OTP round-trip), only email ownership (via the OAuth token). Chosen
// deliberately to keep OAuth signup one-tap; the phone number is still required (calling,
// live location etc. depend on a real one) but the user can't prove they own it at this step.
const oauthRegister = asyncHandler(async (req, res) => {
  const { provider, token } = req.body;
  const profile = await verifyOauthProfile(provider, token);
  const verifiedEmail = String(profile.email || '').trim().toLowerCase();
  const normalizedPhone = normalizePhone(req.body.phone);
  const requestedEmail = String(req.body.email || '').trim().toLowerCase();
  if (!verifiedEmail || !requestedEmail || requestedEmail !== verifiedEmail) {
    throw new ApiError(422, 'Email must match the verified OAuth account email', 'OAUTH_EMAIL_MISMATCH');
  }

  const existingEmailUser = await User.findOne({ email: verifiedEmail });
  if (existingEmailUser && existingEmailUser.name) {
    throw new ApiError(409, 'An account already exists for this email. Please login instead.', 'EMAIL_ALREADY_REGISTERED');
  }

  let user = await User.findOne({ phone: normalizedPhone });
  if (user && user.name) {
    throw new ApiError(409, 'This phone number is already registered. Please login instead.', 'PHONE_ALREADY_REGISTERED');
  }

  if (!user) {
    user = new User({ phone: normalizedPhone });
  }
  user.name = profile.name || verifiedEmail.split('@')[0];
  user.email = verifiedEmail;
  user.accountType = 'employer';
  user.role = 'user';
  user.isActive = true;
  user.termsAccepted = true;
  user.termsAcceptedAt = new Date();
  await user.save();

  const tokens = await issueTokenPair(user);
  res.json({
    success: true,
    user,
    isNewUser: true,
    ...tokens,
  });
});

const sendOtp = asyncHandler(async (req, res) => {
  const { field, value: identifier } = resolveIdentifier(req.body);
  const { intent = 'login' } = req.body;

  if (field === 'email' && intent === 'register') {
    // Accounts are always created phone-first — there's no such thing as "register with
    // just an email", so this combination is never valid.
    throw new ApiError(422, 'Registration requires a phone number', 'PHONE_REQUIRED_FOR_REGISTRATION');
  }

  if (intent === 'login') {
    const user = await User.findOne({ [field]: identifier });
    if (!user || !user.name) {
      throw new ApiError(404, 'No account found. Please register first.', 'USER_NOT_REGISTERED');
    }
  }

  const deliveryConfigured = otpDeliveryService.isDeliveryConfigured();
  const allowDevOtp = otpDeliveryService.isDevOtpResponseAllowed();
  if (!deliveryConfigured && !allowDevOtp) {
    throw new ApiError(503, 'OTP delivery provider is not configured', 'OTP_DELIVERY_NOT_CONFIGURED');
  }

  if (env.otpResendCooldownSeconds > 0) {
    const cooldownSince = new Date(Date.now() - env.otpResendCooldownSeconds * 1000);
    const recentOtp = await OtpVerification.findOne({
      identifier,
      consumedAt: null,
      createdAt: { $gt: cooldownSince },
    })
      .sort({ createdAt: -1 })
      .lean();
    if (recentOtp) {
      const elapsedSeconds = Math.floor((Date.now() - new Date(recentOtp.createdAt).getTime()) / 1000);
      const retryAfterSeconds = Math.max(env.otpResendCooldownSeconds - elapsedSeconds, 1);
      res.set('Retry-After', String(retryAfterSeconds));
      throw new ApiError(429, 'Please wait before requesting another verification code', 'OTP_COOLDOWN_ACTIVE', {
        retryAfterSeconds,
      });
    }
  }

  const otp = generateOtp();

  await OtpVerification.deleteMany({ identifier, consumedAt: null });
  const verificationRecord = await OtpVerification.create({
    identifier,
    otpHash: hashOtp(identifier, otp),
    expiresAt: new Date(Date.now() + env.otpExpiresMinutes * 60 * 1000),
  });

  try {
    await otpDeliveryService.deliverOtp({
      field,
      identifier,
      otp,
      expiresMinutes: env.otpExpiresMinutes,
    });
  } catch (error) {
    await OtpVerification.deleteOne({ _id: verificationRecord._id }).catch(() => {});
    throw error;
  }

  let stagingDisplay = null;
  const stagingHeadersPresent = stagingOtpAuthService.hasStagingOtpHeaders(req.headers);
  if (stagingHeadersPresent) {
    res.set('Cache-Control', 'no-store');
    res.set('Pragma', 'no-cache');
    stagingDisplay = await stagingOtpAuthService.authorizeOtpDisplay({
      headers: req.headers,
      method: 'POST',
      routePath: '/auth/send-otp',
      identifier,
      intent,
      otp,
    });
  }

  const returnOtp = allowDevOtp || Boolean(stagingDisplay?.authorized && stagingDisplay.otp);
  if (returnOtp) {
    res.set('Cache-Control', 'no-store');
    res.set('Pragma', 'no-cache');
  }

  res.json({
    success: true,
    ...(returnOtp ? { otp: allowDevOtp ? otp : stagingDisplay.otp } : {}),
    ...(stagingHeadersPresent
      ? {
          stagingOtpAuthorized: Boolean(stagingDisplay?.authorized),
          ...(stagingDisplay?.notice ? { stagingOtpNotice: stagingDisplay.notice } : {}),
        }
      : {}),
    expiresInSeconds: env.otpExpiresMinutes * 60,
    cooldownSeconds: env.otpResendCooldownSeconds,
    message: 'Verification code sent',
  });
});

const verifyOtp = asyncHandler(async (req, res) => {
  const { field, value: identifier } = resolveIdentifier(req.body);
  const { otp, intent = 'login' } = req.body;

  const record = await OtpVerification.findOne({ identifier, consumedAt: null }).sort({ createdAt: -1 });
  if (!record) {
    throw new ApiError(400, 'Invalid OTP', 'OTP_INVALID');
  }

  if (record.expiresAt.getTime() < Date.now()) {
    throw new ApiError(400, 'Expired OTP', 'OTP_EXPIRED');
  }

  if (record.attempts >= env.otpMaxAttempts) {
    throw new ApiError(429, 'Maximum OTP attempts exceeded', 'OTP_ATTEMPTS_EXCEEDED');
  }

  const now = new Date();
  const expectedHash = hashOtp(identifier, otp);
  const consumedRecord = await OtpVerification.findOneAndUpdate(
    {
      _id: record._id,
      consumedAt: null,
      otpHash: expectedHash,
      attempts: { $lt: env.otpMaxAttempts },
      expiresAt: { $gt: now },
    },
    { $set: { consumedAt: now } },
    { new: true }
  );

  if (!consumedRecord) {
    const failedUpdate = await OtpVerification.findOneAndUpdate(
      {
        _id: record._id,
        consumedAt: null,
        attempts: { $lt: env.otpMaxAttempts },
        expiresAt: { $gt: now },
      },
      { $inc: { attempts: 1 } },
      { new: true }
    );
    if (!failedUpdate) {
      const latest = await OtpVerification.findById(record._id).lean();
      if (latest && latest.expiresAt && new Date(latest.expiresAt).getTime() < Date.now()) {
        throw new ApiError(400, 'Expired OTP', 'OTP_EXPIRED');
      }
      if (latest && latest.attempts >= env.otpMaxAttempts) {
        throw new ApiError(429, 'Maximum OTP attempts exceeded', 'OTP_ATTEMPTS_EXCEEDED');
      }
      throw new ApiError(400, 'Invalid or already used OTP', 'OTP_INVALID');
    }
    if (failedUpdate.attempts >= env.otpMaxAttempts) {
      throw new ApiError(429, 'Maximum OTP attempts exceeded', 'OTP_ATTEMPTS_EXCEEDED');
    }
    const remainingAttempts = Math.max(env.otpMaxAttempts - failedUpdate.attempts, 0);
    throw new ApiError(400, 'Invalid OTP', 'OTP_INVALID', { remainingAttempts });
  }

  let user = await User.findOne({ [field]: identifier });

  if (field === 'email' && (!user || !user.name)) {
    throw new ApiError(404, 'No account found. Please register first.', 'USER_NOT_REGISTERED');
  }

  if (intent === 'login' && (!user || !user.name)) {
    throw new ApiError(404, 'No account found. Please register first.', 'USER_NOT_REGISTERED');
  }

  if (!user) {
    user = await User.create({ phone: identifier, isActive: true });
  }

  if (user.isBlocked) {
    throw new ApiError(403, 'User is blocked', 'USER_BLOCKED');
  }

  const isNewUser = !user.name;

  const tokens = await issueTokenPair(user);
  res.json({
    success: true,
    user,
    isNewUser,
    ...tokens,
  });
});

const refresh = asyncHandler(async (req, res) => {
  const { refreshToken } = req.body;
  let payload;

  try {
    payload = jwt.verify(refreshToken, env.jwtRefreshSecret);
  } catch (_error) {
    throw new ApiError(401, 'Invalid or expired refresh token', 'REFRESH_TOKEN_INVALID');
  }

  if (payload.type !== 'refresh') {
    throw new ApiError(401, 'Invalid token type', 'REFRESH_TOKEN_INVALID_TYPE');
  }

  const now = new Date();
  const tokenHash = hashToken(refreshToken);
  const storedToken = await RefreshToken.findOneAndUpdate(
    {
      user: payload.sub,
      tokenHash,
      revokedAt: null,
      expiresAt: { $gt: now },
    },
    { $set: { revokedAt: now } },
    { new: true }
  );

  if (!storedToken) {
    const existingToken = await RefreshToken.findOne({ user: payload.sub, tokenHash }).lean();
    if (existingToken && existingToken.revokedAt) {
      await RefreshToken.updateMany({ user: payload.sub, revokedAt: null }, { $set: { revokedAt: now } });
    }
    throw new ApiError(401, 'Refresh token has been revoked or expired', 'REFRESH_TOKEN_REVOKED');
  }

  const user = await User.findById(payload.sub);
  if (!user || !user.isActive || user.isBlocked) {
    throw new ApiError(401, 'User session is no longer active', 'USER_INACTIVE');
  }

  const tokens = await issueTokenPair(user);
  res.json({ success: true, ...tokens });
});

const logout = asyncHandler(async (req, res) => {
  const { refreshToken } = req.body;
  if (refreshToken) {
    await RefreshToken.updateOne(
      { tokenHash: hashToken(refreshToken), revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );
  }
  res.json({ success: true, message: 'Logged out' });
});

const enrollStagingOtpTester = asyncHandler(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.set('Pragma', 'no-cache');
  const result = await stagingOtpAuthService.redeemEnrollmentCode({
    enrollmentCode: req.body.enrollmentCode,
  });
  if (!result.ok) {
    if (result.status === 404) {
      throw new ApiError(404, 'Route not found', 'ROUTE_NOT_FOUND');
    }
    throw new ApiError(result.status, 'Staging tester enrollment failed', result.code);
  }
  res.json({
    success: true,
    sessionId: result.sessionId,
    deviceId: result.deviceId,
    sessionSecret: result.sessionSecret,
    allowedIdentifiers: result.allowedIdentifiers,
    expiresAt: result.expiresAt,
    expiresInSeconds: result.expiresInSeconds,
  });
});

const stagingOtpTesterStatus = asyncHandler(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.set('Pragma', 'no-cache');
  const result = await stagingOtpAuthService.getSessionStatus({
    headers: req.headers,
    method: 'POST',
    routePath: '/auth/staging-otp/status',
  });
  if (!result.ok) {
    if (result.status === 404) {
      throw new ApiError(404, 'Route not found', 'ROUTE_NOT_FOUND');
    }
    throw new ApiError(result.status, 'Staging tester session is not active', result.code);
  }
  res.json({
    success: true,
    active: true,
    allowedIdentifiers: result.allowedIdentifiers,
    expiresAt: result.expiresAt,
    remainingSeconds: result.remainingSeconds,
  });
});

const logoutStagingOtpTester = asyncHandler(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.set('Pragma', 'no-cache');
  const result = await stagingOtpAuthService.revokeSessionByRequest({
    headers: req.headers,
    method: 'POST',
    routePath: '/auth/staging-otp/logout',
  });
  if (!result.ok) {
    if (result.status === 404) {
      throw new ApiError(404, 'Route not found', 'ROUTE_NOT_FOUND');
    }
    throw new ApiError(result.status, 'Staging tester session is not active', result.code);
  }
  res.json({ success: true, revoked: true });
});

module.exports = {
  loginWithPassword,
  oauthLogin,
  oauthRegister,
  sendOtp,
  verifyOtp,
  refresh,
  logout,
  enrollStagingOtpTester,
  stagingOtpTesterStatus,
  logoutStagingOtpTester,
};
