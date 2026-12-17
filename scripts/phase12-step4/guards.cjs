const { validateUri } = require('../phase12/migrate-indexes.cjs');
function localUrl(raw) {
  const u = new URL(raw);
  if (u.protocol !== 'http:' || u.hostname !== '127.0.0.1' || !['5140', '5141'].includes(u.port) || u.username || u.password || u.search || u.hash || u.pathname !== '/') throw Error('Step 4 accepts only loopback ports 5140/5141');
  return u.origin;
}
function step4Uri(raw) {
  validateUri(raw);
  const u = new URL(raw);
  if (u.port !== '27039' || !u.pathname.startsWith('/inquiryexperts_phase12_step4_')) throw Error('Dedicated Step 4 namespace required');
  return raw;
}
module.exports = { localUrl, step4Uri };
