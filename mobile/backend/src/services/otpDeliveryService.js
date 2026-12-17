const env = require('../config/env');
const ApiError = require('../utils/ApiError');

const SUPPORTED_PROVIDERS = new Set(['msg91', 'twilio', 'webhook']);

const getProvider = (config = env) => String(config.otpDeliveryProvider || '').trim().toLowerCase();

const isDeliveryConfigured = (config = env) => {
  const provider = getProvider(config);
  if (!SUPPORTED_PROVIDERS.has(provider)) return false;

  if (provider === 'msg91') {
    return Boolean(config.msg91AuthKey && config.msg91TemplateId);
  }
  if (provider === 'twilio') {
    return Boolean(config.twilioAccountSid && config.twilioAuthToken && config.twilioFrom);
  }
  if (provider === 'webhook') {
    try {
      const parsed = new URL(config.otpWebhookUrl || '');
      return parsed.protocol === 'https:' || (config.nodeEnv !== 'production' && parsed.protocol === 'http:');
    } catch {
      return false;
    }
  }
  return false;
};

const deliverViaWebhook = async ({ field, identifier, otp, expiresMinutes, config, fetcher }) => {
  const headers = { 'content-type': 'application/json' };
  if (config.otpWebhookSecret) {
    headers.authorization = `Bearer ${config.otpWebhookSecret}`;
  }
  const response = await fetcher(config.otpWebhookUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      channel: field,
      identifier,
      otp,
      expiresMinutes,
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    throw new ApiError(502, 'Unable to deliver verification OTP', 'OTP_DELIVERY_FAILED');
  }
  return { delivered: true, provider: 'webhook' };
};

const deliverViaMsg91 = async ({ field, identifier, otp, config, fetcher }) => {
  if (field !== 'phone') {
    throw new ApiError(503, 'Configured OTP provider does not support email delivery', 'OTP_DELIVERY_NOT_CONFIGURED');
  }
  const response = await fetcher('https://control.msg91.com/api/v5/otp', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authkey: config.msg91AuthKey,
    },
    body: JSON.stringify({
      template_id: config.msg91TemplateId,
      mobile: String(identifier).replace(/\D+/g, ''),
      otp,
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    throw new ApiError(502, 'Unable to deliver verification OTP', 'OTP_DELIVERY_FAILED');
  }
  return { delivered: true, provider: 'msg91' };
};

const deliverViaTwilio = async ({ field, identifier, otp, expiresMinutes, config, fetcher }) => {
  if (field !== 'phone') {
    throw new ApiError(503, 'Configured OTP provider does not support email delivery', 'OTP_DELIVERY_NOT_CONFIGURED');
  }
  const basic = Buffer.from(`${config.twilioAccountSid}:${config.twilioAuthToken}`).toString('base64');
  const body = new URLSearchParams({
    To: identifier,
    From: config.twilioFrom,
    Body: `Your InquiryExperts verification code is ${otp}. Valid for ${expiresMinutes} minutes.`,
  });
  const response = await fetcher(
    `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(config.twilioAccountSid)}/Messages.json`,
    {
      method: 'POST',
      headers: {
        authorization: `Basic ${basic}`,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body,
      signal: AbortSignal.timeout(8000),
    }
  );
  if (!response.ok) {
    throw new ApiError(502, 'Unable to deliver verification OTP', 'OTP_DELIVERY_FAILED');
  }
  return { delivered: true, provider: 'twilio' };
};

const deliverOtp = async ({ field, identifier, otp, expiresMinutes = env.otpExpiresMinutes, config = env, fetcher = fetch }) => {
  const provider = getProvider(config);
  const configured = isDeliveryConfigured(config);

  if (!configured) {
    if (config.nodeEnv === 'production') {
      throw new ApiError(503, 'OTP delivery provider is not configured for production', 'OTP_DELIVERY_NOT_CONFIGURED');
    }
    return { delivered: false, provider: provider || 'unconfigured' };
  }

  if (provider === 'webhook') {
    return deliverViaWebhook({ field, identifier, otp, expiresMinutes, config, fetcher });
  }
  if (provider === 'msg91') {
    return deliverViaMsg91({ field, identifier, otp, config, fetcher });
  }
  if (provider === 'twilio') {
    return deliverViaTwilio({ field, identifier, otp, expiresMinutes, config, fetcher });
  }

  throw new ApiError(503, 'OTP delivery provider is not configured for production', 'OTP_DELIVERY_NOT_CONFIGURED');
};

module.exports = {
  SUPPORTED_PROVIDERS,
  getProvider,
  isDeliveryConfigured,
  deliverOtp,
};
