const env = require('../config/env');
const ApiError = require('../utils/ApiError');
const { normalizeIndianPhone } = require('../utils/phoneValidation');

const SUPPORTED_PROVIDERS = new Set(['msg91', 'twilio', 'webhook', 'dreamz']);
const DEFAULT_REQUEST_TIMEOUT_MS = 8000;
const RETRYABLE_PRECONNECT_CODES = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN']);

const getProvider = (config = env) => String(config.otpDeliveryProvider || '').trim().toLowerCase();

const safeEndpointLabel = (rawUrl) => {
  try {
    const parsed = new URL(String(rawUrl || ''));
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return '<invalid-url>';
  }
};

const redactForLog = (value, secrets = []) => {
  let text = String(value ?? '');
  for (const secret of secrets) {
    const s = String(secret || '');
    if (s.length >= 3) {
      text = text.split(s).join('[REDACTED]');
    }
  }
  text = text.replace(/https?:\/\/[^\s"'<>]+/gi, (match) => safeEndpointLabel(match));
  text = text.replace(
    /((?:apikey|api_key|authkey|password|pass|username|user|secret|token|otp|mobile|phone)\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s&,;}]+)/gi,
    '$1[REDACTED]'
  );
  text = text.replace(/(authorization\s*:\s*)(?:bearer|basic)\s+[^\s,;]+/gi, '$1[REDACTED]');
  return text.slice(0, 300);
};

const normalizeSmsMobile = (identifier) => {
  const normalized = normalizeIndianPhone(identifier);
  if (!normalized) {
    throw new ApiError(422, 'Phone number must contain exactly 10 local digits', 'INVALID_PHONE');
  }
  return normalized.slice(1); // 91XXXXXXXXXX
};

const formatDreamzMessage = ({ template, otp, appHash = '' }) => {
  const rawTemplate = String(template || env.DEFAULT_DREAMZ_MESSAGE_TEMPLATE || '').trim();
  const safeOtp = String(otp || '').trim();
  const safeHash = String(appHash || '').trim();

  if (!rawTemplate.includes('{otp}')) {
    throw new ApiError(503, 'Dreamz SMS message template must include {otp}', 'OTP_DELIVERY_NOT_CONFIGURED');
  }
  if (!/^\d{4,8}$/.test(safeOtp)) {
    throw new ApiError(500, 'Generated OTP is invalid', 'OTP_GENERATION_INVALID');
  }

  let formatted = rawTemplate.replaceAll('{otp}', safeOtp).replaceAll('{app_hash}', safeHash);
  if (!safeHash) {
    formatted = formatted.replace(/[ \t]{2,}/g, ' ').trim();
  }
  if (!formatted.includes(safeOtp) || formatted.includes('{otp}') || formatted.includes('{app_hash}')) {
    throw new ApiError(503, 'Dreamz SMS message template formatting failed', 'OTP_DELIVERY_NOT_CONFIGURED');
  }
  return formatted;
};

const validateDreamzConfig = (config = env) =>
  env.validateDreamzEnv({
    DREAMZ_SMS_ENABLED: String(Boolean(config.dreamzSmsEnabled)),
    DREAMZ_SMS_URL: config.dreamzSmsUrl,
    DREAMZ_SMS_USERNAME: config.dreamzSmsUsername,
    DREAMZ_SMS_PASSWORD: config.dreamzSmsPassword,
    DREAMZ_SMS_APIKEY: config.dreamzSmsApiKey,
    DREAMZ_SMS_PEID: config.dreamzSmsPeid,
    DREAMZ_SMS_SENDER_ID: config.dreamzSmsSenderId,
    DREAMZ_SMS_TEMPLATE_ID: config.dreamzSmsTemplateId,
    DREAMZ_SMS_RESTYPE: config.dreamzSmsResType || 'json',
    DREAMZ_SMS_MESSAGE_TEMPLATE: config.dreamzSmsMessageTemplate,
    DREAMZ_SMS_APP_HASH: config.dreamzSmsAppHash,
  });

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
  if (provider === 'dreamz') {
    return validateDreamzConfig(config).ok;
  }
  return false;
};

const isDevOtpResponseAllowed = (config = env) =>
  (config.nodeEnv === 'development' || config.nodeEnv === 'test') &&
  !isDeliveryConfigured(config) &&
  (getProvider(config) === 'demo' || config.otpDevResponseEnabled === true);

const isRetryablePreConnectError = (error) => {
  if (!error) return false;
  if (error.name === 'TimeoutError' || error.name === 'AbortError') return false;
  const code = error.code || error.cause?.code;
  return Boolean(code && RETRYABLE_PRECONNECT_CODES.has(String(code).toUpperCase()));
};

const logProviderFailure = ({ logger, provider, status, url, reason, secrets }) => {
  if (!logger || typeof logger.error !== 'function') return;
  const safeUrl = url ? ` target=${safeEndpointLabel(url)}` : '';
  const safeStatus = status !== undefined ? ` status=${status}` : '';
  logger.error(`[otp] provider=${provider}${safeStatus}${safeUrl} reason=${redactForLog(reason, secrets)}`);
};

// Isolated payload builder so exact Dreamz field names can be updated in one place
// once Dreamz Technology supplies its official HTTPS API specification.
const buildDreamzPayload = ({ mobile, message, config }) => {
  const params = new URLSearchParams();
  if (config.dreamzSmsApiKey) {
    params.set('apikey', config.dreamzSmsApiKey);
  }
  if (config.dreamzSmsUsername && config.dreamzSmsPassword) {
    params.set('username', config.dreamzSmsUsername);
    params.set('password', config.dreamzSmsPassword);
  }
  params.set('sendername', config.dreamzSmsSenderId);
  params.set('smstype', 'TRANS');
  params.set('numbers', mobile);
  params.set('message', message);
  params.set('peid', config.dreamzSmsPeid);
  params.set('templateid', config.dreamzSmsTemplateId);
  params.set('restype', config.dreamzSmsResType || 'json');
  return params;
};

const parseDreamzResponse = ({ response, rawText, resType }) => {
  if (!response.ok) {
    return { ok: false, reason: `http_${response.status}` };
  }
  const text = String(rawText || '').trim();
  if (!text) {
    return { ok: false, reason: 'empty_response' };
  }

  const contentType = String(response.headers?.get?.('content-type') || '').toLowerCase();
  const expectJson = resType === 'json' || contentType.includes('application/json') || text.startsWith('{') || text.startsWith('[');

  if (expectJson) {
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      return { ok: false, reason: 'invalid_json_response' };
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return { ok: false, reason: 'unexpected_json_shape' };
    }

    const status = String(data.status ?? data.Status ?? '').trim().toLowerCase();
    const type = String(data.type ?? '').trim().toLowerCase();
    const code = String(data.responseCode ?? data.code ?? data.statusCode ?? '').trim();
    const hasErrorField = Boolean(data.error || data.errors);
    const failedStatus = ['error', 'fail', 'failed', 'false', 'invalid', 'rejected', 'unauthorized'].includes(status);
    const explicitFailure = data.success === false || type === 'error' || failedStatus || hasErrorField;
    if (explicitFailure) {
      return { ok: false, reason: `provider_rejected_${status || code || 'error'}` };
    }

    const successStatus = ['success', 'ok', 'submitted', 'sent', 'queued', 'true', 'accepted'].includes(status);
    const successCode = ['200', '0', '00', '1', '3001'].includes(code);
    const hasMessageId = Boolean(
      data.messageId || data.msgid || data.msg_id || data.jobId || data.campid || data.data?.messageId || data.data?.msgid
    );
    if (data.success === true || type === 'success' || successStatus || successCode || hasMessageId) {
      return { ok: true };
    }
    return { ok: false, reason: 'unrecognized_json_response' };
  }

  if (/\b(err|error|fail|failed|invalid|unauth|denied|insufficient|reject|mismatch|expired)\b/i.test(text)) {
    return { ok: false, reason: 'provider_rejected_text' };
  }
  if (/\b(sent|submit|submitted|success|ok|queued|accepted|msg[_\s-]?id|id)\b/i.test(text) || /^\d{6,}$/.test(text)) {
    return { ok: true };
  }
  return { ok: false, reason: 'unrecognized_text_response' };
};

const deliverViaWebhook = async ({ field, identifier, otp, expiresMinutes, config, fetcher, timeoutMs, logger }) => {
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
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    logProviderFailure({
      logger,
      provider: 'webhook',
      status: response.status,
      url: config.otpWebhookUrl,
      reason: `http_${response.status}`,
      secrets: [otp, config.otpWebhookSecret, identifier],
    });
    throw new ApiError(502, 'Unable to deliver verification OTP', 'OTP_DELIVERY_FAILED');
  }
  return { delivered: true, provider: 'webhook' };
};

const deliverViaMsg91 = async ({ field, identifier, otp, config, fetcher, timeoutMs, logger }) => {
  if (field !== 'phone') {
    throw new ApiError(503, 'Configured OTP provider does not support email delivery', 'OTP_DELIVERY_NOT_CONFIGURED');
  }
  const url = 'https://control.msg91.com/api/v5/otp';
  const response = await fetcher(url, {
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
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    logProviderFailure({
      logger,
      provider: 'msg91',
      status: response.status,
      url,
      reason: `http_${response.status}`,
      secrets: [otp, config.msg91AuthKey, identifier],
    });
    throw new ApiError(502, 'Unable to deliver verification OTP', 'OTP_DELIVERY_FAILED');
  }
  return { delivered: true, provider: 'msg91' };
};

const deliverViaTwilio = async ({ field, identifier, otp, expiresMinutes, config, fetcher, timeoutMs, logger }) => {
  if (field !== 'phone') {
    throw new ApiError(503, 'Configured OTP provider does not support email delivery', 'OTP_DELIVERY_NOT_CONFIGURED');
  }
  const basic = Buffer.from(`${config.twilioAccountSid}:${config.twilioAuthToken}`).toString('base64');
  const body = new URLSearchParams({
    To: identifier,
    From: config.twilioFrom,
    Body: `Your InquiryExperts verification code is ${otp}. Valid for ${expiresMinutes} minutes.`,
  });
  const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(config.twilioAccountSid)}/Messages.json`;
  const response = await fetcher(url, {
    method: 'POST',
    headers: {
      authorization: `Basic ${basic}`,
      'content-type': 'application/x-www-form-urlencoded',
    },
    body,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    logProviderFailure({
      logger,
      provider: 'twilio',
      status: response.status,
      url,
      reason: `http_${response.status}`,
      secrets: [otp, config.twilioAccountSid, config.twilioAuthToken, basic, identifier],
    });
    throw new ApiError(502, 'Unable to deliver verification OTP', 'OTP_DELIVERY_FAILED');
  }
  return { delivered: true, provider: 'twilio' };
};

const deliverViaDreamz = async ({ field, identifier, otp, config, fetcher, timeoutMs, logger }) => {
  if (field !== 'phone') {
    throw new ApiError(503, 'Configured OTP provider does not support email delivery', 'OTP_DELIVERY_NOT_CONFIGURED');
  }

  const validation = validateDreamzConfig(config);
  if (!validation.ok) {
    throw new ApiError(503, 'Dreamz SMS provider is not properly configured', 'OTP_DELIVERY_NOT_CONFIGURED');
  }

  const mobile = normalizeSmsMobile(identifier);
  const message = formatDreamzMessage({
    template: config.dreamzSmsMessageTemplate,
    otp,
    appHash: config.dreamzSmsAppHash,
  });
  const payload = buildDreamzPayload({ mobile, message, config });
  const secrets = [
    otp,
    config.dreamzSmsPassword,
    config.dreamzSmsApiKey,
    config.dreamzSmsUsername,
    identifier,
    mobile,
    config.dreamzSmsUrl,
  ];

  // Retry at most once ONLY for deterministic pre-connection errors (DNS/refused)
  // so timeouts or ambiguous drops never trigger duplicate SMS delivery.
  let response;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      response = await fetcher(config.dreamzSmsUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          accept: config.dreamzSmsResType === 'json' ? 'application/json' : 'text/plain',
        },
        body: payload.toString(),
        signal: AbortSignal.timeout(timeoutMs),
      });
      break;
    } catch (error) {
      if (attempt === 0 && isRetryablePreConnectError(error)) {
        continue;
      }
      const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
      logProviderFailure({
        logger,
        provider: 'dreamz',
        url: config.dreamzSmsUrl,
        reason: timedOut ? 'request_timeout' : error?.code || error?.name || 'network_error',
        secrets,
      });
      throw new ApiError(
        timedOut ? 504 : 502,
        timedOut ? 'SMS delivery timed out' : 'Unable to deliver verification OTP',
        timedOut ? 'OTP_DELIVERY_TIMEOUT' : 'OTP_DELIVERY_FAILED'
      );
    }
  }

  const rawText = await response.text().catch(() => '');
  const parsed = parseDreamzResponse({
    response,
    rawText,
    resType: config.dreamzSmsResType || 'json',
  });
  if (!parsed.ok) {
    logProviderFailure({
      logger,
      provider: 'dreamz',
      status: response.status,
      url: config.dreamzSmsUrl,
      reason: parsed.reason,
      secrets,
    });
    throw new ApiError(502, 'Unable to deliver verification OTP', 'OTP_DELIVERY_FAILED');
  }

  return { delivered: true, provider: 'dreamz' };
};

const deliverOtp = async ({
  field,
  identifier,
  otp,
  expiresMinutes = env.otpExpiresMinutes,
  config = env,
  fetcher = fetch,
  timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
  logger = console,
}) => {
  const provider = getProvider(config);
  const configured = isDeliveryConfigured(config);

  if (!configured) {
    if (isDevOtpResponseAllowed(config)) {
      return { delivered: false, provider: provider || 'unconfigured' };
    }
    throw new ApiError(503, 'OTP delivery provider is not configured', 'OTP_DELIVERY_NOT_CONFIGURED');
  }

  if (provider === 'webhook') {
    return deliverViaWebhook({ field, identifier, otp, expiresMinutes, config, fetcher, timeoutMs, logger });
  }
  if (provider === 'msg91') {
    return deliverViaMsg91({ field, identifier, otp, config, fetcher, timeoutMs, logger });
  }
  if (provider === 'twilio') {
    return deliverViaTwilio({ field, identifier, otp, expiresMinutes, config, fetcher, timeoutMs, logger });
  }
  if (provider === 'dreamz') {
    return deliverViaDreamz({ field, identifier, otp, config, fetcher, timeoutMs, logger });
  }

  throw new ApiError(503, 'OTP delivery provider is not configured', 'OTP_DELIVERY_NOT_CONFIGURED');
};

module.exports = {
  SUPPORTED_PROVIDERS,
  getProvider,
  redactForLog,
  normalizeSmsMobile,
  formatDreamzMessage,
  validateDreamzConfig,
  isDeliveryConfigured,
  isDevOtpResponseAllowed,
  deliverOtp,
};
