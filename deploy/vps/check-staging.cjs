// Consume the effective Compose model only via pipe. Never print parsing errors.
const fs = require('node:fs');
try {
  const { services } = JSON.parse(fs.readFileSync(0, 'utf8'));
  const atlasHostPath = '/etc/inquiry/staging/atlas-host';
  const atlasHost = fs.existsSync(atlasHostPath) ? fs.readFileSync(atlasHostPath, 'utf8').trim() : '';

  if (services.mongodb) throw Error('Staging must never attach the production mongodb service');

  for (const name of ['mobile-backend', 'website-backend']) {
    const env = services[name]?.environment || {};
    const rawUri = String(env.MONGO_URI || '').trim();
    if (!rawUri || /hospital123/i.test(rawUri) || /\/inquiryexperts(?:\?|$)/i.test(rawUri)) {
      throw Error('Staging database cannot reference production names or credentials');
    }
    const uri = new URL(rawUri);
    if (uri.protocol === 'mongodb+srv:') {
      if (!atlasHost || uri.host !== atlasHost || !atlasHost.endsWith('.mongodb.net') ||
          uri.pathname !== '/inquiry_staging' || uri.search || uri.hash || !uri.username || !uri.password) {
        throw Error('Staging Atlas URI must match /etc/inquiry/staging/atlas-host');
      }
    } else if (uri.protocol === 'mongodb:') {
      const dbEnv = services['staging-mongodb']?.environment || {};
      const rootUser = String(dbEnv.MONGO_INITDB_ROOT_USERNAME || '');
      const rootPass = String(dbEnv.MONGO_INITDB_ROOT_PASSWORD || '');
      if (!services['staging-mongodb'] || uri.hostname !== 'staging-mongodb' || uri.port !== '27017' ||
          uri.pathname !== '/inquiryexperts_staging' || uri.searchParams.get('authSource') !== 'admin' ||
          !uri.username || !uri.password || !rootUser || !rootPass ||
          decodeURIComponent(uri.username) !== rootUser || decodeURIComponent(uri.password) !== rootPass) {
        throw Error('Staging local DB URI and staging-mongodb root credentials mismatch');
      }
    } else {
      throw Error('Unsupported staging MONGO_URI protocol');
    }
    if (!String(env.CACHE_NAMESPACE || '').includes('staging')) {
      throw Error('Staging cache namespace must be isolated');
    }
  }

  const mobEnv = services['mobile-backend']?.environment || {};
  const onlinePay = String(mobEnv.ONLINE_PAYMENTS_ENABLED || 'false').trim().toLowerCase() === 'true';
  if ((onlinePay && !/^rzp_test_[a-zA-Z0-9]+$/.test(String(mobEnv.RAZORPAY_KEY_ID || ''))) ||
      mobEnv.OTP_DELIVERY_PROVIDER !== 'webhook' ||
      !['https://staging.inquiry.business/__staging_otp', 'https://otp.staging.inquiry.business/send'].includes(mobEnv.OTP_WEBHOOK_URL)) {
    throw Error('Staging test-only integrations validation failed');
  }
  const stagingDisplayOn = String(mobEnv.STAGING_OTP_DISPLAY_ENABLED || 'false').trim().toLowerCase() === 'true';
  if (stagingDisplayOn) {
    const key = String(mobEnv.STAGING_OTP_DISPLAY_KEY || '').trim();
    const allow = String(mobEnv.STAGING_OTP_ALLOWED_IDENTIFIERS || '').trim();
    const secrets = [mobEnv.JWT_ACCESS_SECRET, mobEnv.JWT_REFRESH_SECRET, mobEnv.OTP_PEPPER, mobEnv.OTP_WEBHOOK_SECRET]
      .map((s) => String(s || '').trim())
      .filter(Boolean);
    if (String(mobEnv.APP_ENV || '').trim().toLowerCase() !== 'staging' ||
        String(mobEnv.OTP_DEV_RESPONSE_ENABLED || 'false').trim().toLowerCase() === 'true' ||
        String(mobEnv.DREAMZ_SMS_ENABLED || 'false').trim().toLowerCase() === 'true' ||
        /^rzp_live_/i.test(String(mobEnv.RAZORPAY_KEY_ID || '').trim()) ||
        key.length < 32 || /^(?:dev-|test-)|change[-_ ]?me|placeholder/i.test(key) ||
        secrets.includes(key) || !allow || allow.includes('*')) {
      throw Error('Staging OTP display configuration validation failed');
    }
  }
} catch {
  console.error('Staging isolation check failed');
  process.exit(1);
}
