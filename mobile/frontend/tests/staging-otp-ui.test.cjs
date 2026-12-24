'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const repoRoot = path.resolve(__dirname, '../../..');
const frontendRoot = path.resolve(__dirname, '..');

test('pure-JS stagingHmac matches Node crypto HMAC-SHA256 across UTF-8 and long-key vectors', () => {
  // Compile via Node 22 strip-types dynamic import or ts transpiler already present in mobile/frontend
  const ts = require(path.join(frontendRoot, 'node_modules/typescript'));
  const src = fs.readFileSync(path.join(frontendRoot, 'src/utils/stagingHmac.ts'), 'utf8');
  const transpiled = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  new Function('exports', 'module', 'require', transpiled)(mod.exports, mod, require);

  const vectors = [
    ['secret', ''],
    ['key', 'The quick brown fox jumps over the lazy dog'],
    ['a'.repeat(100), 'v1\nPOST\n/auth/send-otp\n1798100000\nnonce_0123456789abcd\n' + '1'.repeat(32) + '\nregister\n+919000000001'],
    ['chaï-सेक्रेट', 'नमस्ते 🚀 staging-proof'],
  ];
  for (const [secret, msg] of vectors) {
    const expected = crypto.createHmac('sha256', secret).update(msg).digest('hex');
    assert.equal(mod.exports.hmacSha256Hex(secret, msg), expected);
  }
});

test('stagingTesterStorage strictly pins credentials to staging API origin and forbids production', () => {
  const storageSrc = fs.readFileSync(path.join(frontendRoot, 'src/services/stagingTesterStorage.ts'), 'utf8');
  assert.match(storageSrc, /const APPROVED_STAGING_ORIGIN = 'https:\/\/api\.staging\.inquiry\.business';/);
  assert.match(storageSrc, /if \(!isAllowedStagingApiOrigin\(apiBaseUrl\)\) return null;/);
  assert.match(storageSrc, /parsed\.apiOrigin !== currentOrigin/);
  assert.match(storageSrc, /SecureStore\.setItemAsync/);
  assert.doesNotMatch(storageSrc, /@react-native-async-storage|AsyncStorage\.(?:getItem|setItem|removeItem)/);
  assert.doesNotMatch(storageSrc, /Math\.random/);

  // Execute origin checks directly with __DEV__ = false (release APK mode).
  const ts = require(path.join(frontendRoot, 'node_modules/typescript'));
  const transpiled = ts.transpileModule(storageSrc, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  const fakeReq = (name) => {
    if (name === 'expo-secure-store') return { setItemAsync: async () => {}, getItemAsync: async () => null, deleteItemAsync: async () => {} };
    if (name === 'react-native') return { Platform: { OS: 'android' } };
    if (name === '../utils/stagingHmac') return { buildStagingOtpProofMessage: () => '', bytesToHex: () => '', hmacSha256Hex: () => '' };
    return require(name);
  };
  new Function('exports', 'module', 'require', '__DEV__', transpiled)(mod.exports, mod, fakeReq, false);
  assert.equal(mod.exports.isAllowedStagingApiOrigin('https://api.staging.inquiry.business'), true);
  assert.equal(mod.exports.isAllowedStagingApiOrigin('https://api.staging.inquiry.business/'), true);
  assert.equal(mod.exports.isAllowedStagingApiOrigin('https://api.inquiry.business'), false);
  assert.equal(mod.exports.isAllowedStagingApiOrigin('http://api.staging.inquiry.business'), false);
  assert.equal(mod.exports.isAllowedStagingApiOrigin('https://api.staging.inquiry.business.evil.com'), false);
  assert.equal(mod.exports.isAllowedStagingApiOrigin('https://user:pass@api.staging.inquiry.business'), false);
  assert.equal(mod.exports.isAllowedStagingApiOrigin('https://api.staging.inquiry.business?x=1'), false);
  assert.equal(mod.exports.isAllowedStagingApiOrigin('http://127.0.0.1:5000'), false);
});

test('registration resend fix, transient OTP hygiene, and production UI invisibility are enforced', () => {
  const appCtx = fs.readFileSync(path.join(frontendRoot, 'src/context/AppContext.tsx'), 'utf8');
  const otpScreen = fs.readFileSync(path.join(frontendRoot, 'src/screens/auth/OtpVerificationScreen.tsx'), 'utf8');
  const phoneScreen = fs.readFileSync(path.join(frontendRoot, 'src/screens/auth/PhoneEntryScreen.tsx'), 'utf8');
  const profileScreen = fs.readFileSync(path.join(frontendRoot, 'src/screens/auth/ProfileSetupScreen.tsx'), 'utf8');
  const apiSrc = fs.readFileSync(path.join(frontendRoot, 'src/services/api.ts'), 'utf8');

  // AppContext preserves authIntent and pendingRegistrationProfile during resendOtp().
  assert.match(appCtx, /const \[authIntent, setAuthIntent\] = useState<'login' \| 'register'>\('login'\);/);
  assert.match(appCtx, /const resendOtp = useCallback\(async \(\) => \{/);
  assert.match(appCtx, /const intent: 'login' \| 'register' = pendingRegistrationProfile \? 'register' : authIntent;/);
  assert.match(appCtx, /resendInFlightRef\.current/);
  assert.match(appCtx, /clearStagingOtpHint\(\);/);

  // Navigation calls never put OTP inside route params.
  assert.doesNotMatch(phoneScreen, /navigate\('OtpVerification',\s*\{\s*demoOtp/);
  assert.doesNotMatch(profileScreen, /navigate\('OtpVerification',\s*\{\s*demoOtp/);

  // Production PhoneEntryScreen renders QA button/modal ONLY when isAllowedStagingApiOrigin(API_BASE_URL) is true.
  assert.match(phoneScreen, /const showStagingTesterUi = isAllowedStagingApiOrigin\(API_BASE_URL\);/);
  assert.match(phoneScreen, /\{showStagingTesterUi \? \(\s*<Pressable[\s\S]*?Staging tester access/);

  // OtpVerificationScreen calls resendOtp (NOT requestOtp), clears OTP on unmount/expiry/identifier change, displays Staging Test OTP.
  assert.match(otpScreen, /await resendOtp\(\)/);
  assert.doesNotMatch(otpScreen, /requestOtp\(/);
  assert.match(otpScreen, /Staging Test OTP/);
  assert.match(otpScreen, /Valid for \{formatRemaining\(remainingValiditySeconds\)\}/);
  assert.match(otpScreen, /return \(\) => \{\s*clearStagingOtpHint\(\);\s*\};/);
  assert.match(otpScreen, /if \(stagingOtpHint\.expiresAtMs <= nowMs\) \{\s*clearStagingOtpHint\(\);/);
  assert.match(otpScreen, /prevIdentifierRef\.current === authIdentifierValue/);

  // api.ts attaches staging headers strictly when origin allowed and never logs credentials.
  assert.match(apiSrc, /onlyIfIdentifierAllowed:\s*true/);
  assert.match(apiSrc, /if \(!isAllowedStagingApiOrigin\(API_BASE_URL\)\)/);
  assert.doesNotMatch(apiSrc, /console\.log.*stagingOtp|console\.log.*enrollmentCode/i);
});

test('render.cjs and check-staging.cjs isolate APP_ENV and STAGING_OTP_DISPLAY_* strictly to staging', () => {
  const tmpStg = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-stg-otp-disp-stg-'));
  const tmpPrd = fs.mkdtempSync(path.join(os.tmpdir(), 'ie-stg-otp-disp-prd-'));
  try {
    const runRender = (dir, stage) => {
      for (const rel of [
        'docker-compose.yml',
        'docker-compose.monitoring.yml',
        'nginx/nginx.conf',
        'monitoring/prometheus.yml',
        'monitoring/alerts.yml',
        'monitoring/alertmanager.yml',
        'monitoring/collector-server.cjs',
        'monitoring/grafana/provider.yml',
      ]) {
        fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
        fs.copyFileSync(path.join(repoRoot, rel), path.join(dir, rel));
      }
      fs.mkdirSync(path.join(dir, 'monitoring/grafana/dashboards'), { recursive: true });
      for (const f of fs.readdirSync(path.join(repoRoot, 'monitoring/grafana/dashboards'))) {
        fs.copyFileSync(path.join(repoRoot, 'monitoring/grafana/dashboards', f), path.join(dir, 'monitoring/grafana/dashboards', f));
      }
      execFileSync(process.execPath, [path.join(repoRoot, 'deploy/vps/render.cjs'), stage], { cwd: dir });
    };
    runRender(tmpStg, 'staging');
    runRender(tmpPrd, 'production');

    const stgCompose = JSON.parse(fs.readFileSync(path.join(tmpStg, 'compose.vps.json'), 'utf8'));
    assert.equal(stgCompose.services['mobile-backend'].environment.APP_ENV, 'staging');
    assert.equal(stgCompose.services['mobile-backend'].environment.STAGING_OTP_DISPLAY_ENABLED, '${STAGING_OTP_DISPLAY_ENABLED:-false}');

    const prdCompose = JSON.parse(fs.readFileSync(path.join(tmpPrd, 'compose.vps.json'), 'utf8'));
    assert.equal(prdCompose.services['mobile-backend'].environment.APP_ENV, 'production');
    assert.equal(prdCompose.services['mobile-backend'].environment.STAGING_OTP_DISPLAY_ENABLED, undefined);
    assert.equal(prdCompose.services['mobile-backend'].environment.STAGING_OTP_DISPLAY_KEY, undefined);
    assert.equal(prdCompose.services['mobile-backend'].environment.STAGING_OTP_ALLOWED_IDENTIFIERS, undefined);

    const releaseSh = fs.readFileSync(path.join(repoRoot, 'deploy/vps/release.sh'), 'utf8');
    assert.match(releaseSh, /STAGING_OTP_DISPLAY_ENABLED must never be true in production/);
    assert.match(releaseSh, /STAGING_OTP_DISPLAY_KEY must not be configured in production/);

    const verifySh = fs.readFileSync(path.join(repoRoot, 'deploy/vps/ie-verify.sh'), 'utf8');
    assert.match(verifySh, /STAGING_OTP_DISPLAY_ENABLED/);

    const setupSh = fs.readFileSync(path.join(repoRoot, 'deploy/vps/setup-staging-otp.sh'), 'utf8');
    assert.match(setupSh, /enroll-tester\)/);
    assert.match(setupSh, /list-testers\)/);
    assert.match(setupSh, /revoke-tester\)/);
  } finally {
    fs.rmSync(tmpStg, { recursive: true, force: true });
    fs.rmSync(tmpPrd, { recursive: true, force: true });
  }
});
