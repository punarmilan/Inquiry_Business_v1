// Consume the effective Compose model only via pipe. Never print parsing errors.
const fs = require('node:fs');
try {
  const {services} = JSON.parse(fs.readFileSync(0,'utf8'));
  const host = fs.readFileSync('/etc/inquiry/staging/atlas-host','utf8').trim();
  for (const name of ['mobile-backend','website-backend']) {
    const env = services[name].environment;
    const uri = new URL(env.MONGO_URI);
    if (uri.protocol !== 'mongodb+srv:' || uri.host !== host ||
        !host.endsWith('.mongodb.net') || uri.pathname !== '/inquiry_staging' ||
        uri.search || uri.hash || !uri.username || !uri.password) throw Error();
  }
  const env = services['mobile-backend'].environment;
  if (!/^rzp_test_[a-zA-Z0-9]+$/.test(env.RAZORPAY_KEY_ID) ||
      env.OTP_DELIVERY_PROVIDER !== 'webhook' ||
      env.OTP_WEBHOOK_URL !== 'https://otp.staging.inquiry.business/send') throw Error();
} catch {
  console.error('Staging isolation check failed');
  process.exit(1);
}
