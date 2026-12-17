# Phase 12A Step 12A: Critical Production Security Hardening Report

**Date:** 2026-12-16  
**Project:** InquiryExperts (`E:/Worknai Projects/InquiryExperts`)  
**Status:** Security Hardening Implemented; Redis-Dependent & Deployment Env Gates Documented  
**Disk Reserve Verified:** `C:` `18.40 GiB` free, `E:` `4.76 GiB` free (all temporary verification DBs/builds/logs isolated under `C:/InquiryExperts-TestWorkspace/`)

---

## 1. Prioritized Vulnerability Register

| ID | Severity | Vulnerability & Impact | Affected Files | Remediation Status |
| --- | --- | --- | --- | --- |
| **SEC-01** | **Critical** | Direct client-supplied wallet credit (`POST /users/wallet/add-money`) trusted client amount without payment verification; `requestWithdrawal` performed non-atomic read-modify-write allowing concurrent overdraft race. | `mobile/backend/src/controllers/userController.js` | **Fixed** (`403 WALLET_CREDIT_VERIFICATION_REQUIRED` fail-closed; atomic `$inc` + `$gte` balance guard with rollback on log error) |
| **SEC-02** | **Critical** | Weak PRNG (`Math.random`) for 4-digit auth OTP & 6-digit worker OTP; plaintext `otp` returned in `/auth/send-otp` response; missing resend cooldown, non-atomic `verifyOtp` single-use claim & attempt increment, and no fail-closed production delivery gate. | `mobile/backend/src/controllers/authController.js`, `mobile/backend/src/controllers/jobController.js`, `mobile/backend/src/services/otpDeliveryService.js`, `mobile/backend/src/config/env.js` | **Fixed** (`crypto.randomInt`, `otpDeliveryService` fail-closed in `production`, `429 OTP_COOLDOWN_ACTIVE`, atomic `findOneAndUpdate` claim + `$inc` attempts, `otp` removed from API responses & logs) |
| **SEC-03** | **Critical** | Non-atomic `rejectWithdrawal` (double wallet refund race) and non-atomic admin `verifyPayment` / `refundPayment` (duplicate subscription activation / state race); missing explicit duplicate `providerPaymentId` pre-check in `settleRazorpayPayment`. | `website/backend/src/controllers/walletTransactionController.js`, `website/backend/src/controllers/hyperlocalController.js`, `mobile/backend/src/services/paymentSettlementService.js` | **Fixed** (atomic status transitions + compensation rollback on activation error + duplicate `providerPaymentId` rejection) |
| **SEC-04** | **Critical** | Tracked Docker Compose & GitHub deploy workflow contained hardcoded Atlas MongoDB fallback URI/credentials, weak fallback JWT secrets, wildcard `CORS_ORIGIN=*`, and disabled production Redis defaults; backends lacked unified boot-time production readiness gate. | `docker-compose.yml`, `.github/workflows/deploy.yml`, `mobile/backend/src/config/env.js`, `website/backend/src/config/env.js`, `mobile/backend/src/server.js`, `website/backend/src/server.js`, `mobile/backend/src/app.js`, `website/backend/src/app.js` | **Fixed** (fallbacks removed; fail-closed CI secret checks; `assertProductionReadiness()` enforced on server boot; strict CORS origin callback in both apps) |
| **SEC-05** | **High** | Tracked monitoring documentation & configs contained plaintext password text, hardcoded personal monitoring username, and shared Prometheus/Alertmanager auth headers. | `docs/PHASE12A_STEP10C_LIVE_MONITORING_REPORT.md`, `docs/PHASE12A_STEP10_MONITORING_OPERATIONS.md`, `monitoring/prometheus.yml`, `monitoring/generate.cjs`, `monitoring/setup.cjs`, `docker-compose.monitoring.yml`, `website/backend/src/services/monitoringService.js`, `scripts/phase12-step10/*.cjs` | **Fixed** (plaintext credential & personal username scrubbed from tracked files; env-configured separate service accounts `MONITORING_GRAFANA_USER`, `MONITORING_PROMETHEUS_USER`, `MONITORING_ALERTMANAGER_USER`; separate `alertHeaders` in `monitoringService.js`) |
| **SEC-06** | **High** | Refresh token rotation used non-atomic read + save allowing race windows, with no reuse detection to revoke compromised token families. | `mobile/backend/src/controllers/authController.js`, `website/backend/src/controllers/authController.js`, `mobile/backend/tests/auth-session.test.js` | **Fixed** (atomic `findOneAndUpdate` on `revokedAt: null` + reuse triggers `updateMany` revoking all active refresh tokens for that account) |
| **SEC-07** | **High** | Low-privilege `staff` admin users could invoke payouts, withdrawal approvals/rejections, settings writes, user deletion, payment verification/refunds, hard deletes, and internal monitoring routes (`requireAdminAuth` only, no role check). | `website/backend/src/middleware/auth.js`, `website/backend/src/routes/{payoutRoutes,walletTransactionRoutes,settingRoutes,userRoutes,hyperlocalRoutes,monitoringRoutes}.js` | **Fixed** (`requireAdminRole('admin', 'super-admin')` enforced on sensitive/financial/monitoring/destructive routes) |
| **SEC-08** | **High** | Express body/query/params lacked global NoSQL `$`-operator and `__proto__`/`constructor`/`prototype` key rejection; 5 search/filter query handlers built unescaped `new RegExp(...)`; `profilePayload` relied solely on route validators for privilege fields. | `mobile/backend/src/middleware/validate.js`, `website/backend/src/middleware/validate.js`, `mobile/backend/src/app.js`, `website/backend/src/app.js`, `mobile/backend/src/controllers/{adminController,userController}.js`, `website/backend/src/controllers/{jobController,pricingController,userController,hyperlocalController}.js` | **Fixed** (`rejectUnsafeKeys` middleware + validation gate, shared `escapeRegex`, explicit privilege stripping in `profilePayload`) |

---

## 2. Monitoring Credential Security & Rotation Procedure

### Implemented Changes
- Removed exposed plaintext credential text and personal account identifiers from tracked reports, Compose manifests, Prometheus configuration, generator/setup scripts, and live diagnostic scripts.
- Separated monitoring service usernames via environment variables (`MONITORING_GRAFANA_USER`, `MONITORING_PROMETHEUS_USER`, `MONITORING_ALERTMANAGER_USER`) and separated Alertmanager secret files (`alertmanager-password`, `alertmanager-web.yml`) from Prometheus secret files.
- Updated [`website/backend/src/services/monitoringService.js`](../website/backend/src/services/monitoringService.js) so Prometheus and Alertmanager requests send independent Basic authentication headers, while keeping local dev fallback reading strictly from git-ignored runtime files.
- Restricted `/monitoring/*` admin API routes to `admin` and `super-admin` roles (`403 ADMIN_ROLE_FORBIDDEN` for `staff`; `401` when unauthenticated).

### Approved Credential Rotation Procedure (Operational Runbook — Not Auto-Executed)
1. Generate new random credentials for `grafana-password`, `prometheus-password`, `alertmanager-password`, and `metrics-token` using `node monitoring/setup.cjs` or OpenSSL into the git-ignored secrets path (`tmp/phase12-step10/private/` in dev; `/run/secrets/` on VPS).
2. Set `MONITORING_GRAFANA_USER`, `MONITORING_PROMETHEUS_USER`, and `MONITORING_ALERTMANAGER_USER` to non-personal service identifiers (`monitoring-grafana`, `monitoring-prom`, `monitoring-alert`) before regenerating htpasswd YAML files with `node monitoring/generate.cjs`.
3. Recreate only the monitoring profile containers during an approved maintenance window:
   `docker compose -f docker-compose.yml -f docker-compose.monitoring.yml --profile monitoring up -d --force-recreate prometheus grafana alertmanager metrics-collector`
4. Restart backend processes (`mobile-backend`, `website-backend`) so updated `MONITORING_METRICS_TOKEN` and secret files take effect.
5. Also rotate the previously exposed MongoDB Atlas database password, Docker Hub token, and GitHub Actions JWT secrets in GitHub Environment Secrets (never stored in Git).

---

## 3. OTP, Payment, Wallet, Auth & API Hardening Summary

### 3.1 OTP Security Verification
- **CSPRNG Generation**: `generateOtp` in `mobile/backend/src/controllers/authController.js` and `generateWorkerOtp` in `mobile/backend/src/controllers/jobController.js` use `crypto.randomInt`.
- **Fail-Closed Delivery Provider**: [`mobile/backend/src/services/otpDeliveryService.js`](../mobile/backend/src/services/otpDeliveryService.js) supports `msg91`, `twilio`, and authenticated `webhook` delivery. When `NODE_ENV=production` and delivery config is absent, `/auth/send-otp` fails closed (`503 OTP_DELIVERY_NOT_CONFIGURED`) prior to persisting an OTP record.
- **Zero Response/Log Exposure**: `otp` is omitted from `/auth/send-otp` HTTP responses and is never logged.
- **Cooldowned & Atomic Verification**: Resending within `OTP_RESEND_COOLDOWN_SECONDS` returns `429 OTP_COOLDOWN_ACTIVE` with `Retry-After`. `verifyOtp` claims unused non-expired OTPs atomically via `OtpVerification.findOneAndUpdate({ consumedAt: null, otpHash, attempts: { $lt: otpMaxAttempts }, expiresAt: { $gt: now } }, { $set: { consumedAt: now } })` and atomically increments failed `attempts` up to `otpMaxAttempts` (`429 OTP_ATTEMPTS_EXCEEDED`).

### 3.2 Wallet & Payment Security Verification
- **No Client-Trusted Wallet Credits**: `POST /users/wallet/add-money` fails closed with `403 WALLET_CREDIT_VERIFICATION_REQUIRED`.
- **Atomic Withdrawals & Admin Refunds**: `requestWithdrawal` performs conditional atomic balance deduction (`User.findOneAndUpdate({ _id, 'wallet.status': 'verified', 'wallet.balance': { $gte: amount } }, { $inc: { 'wallet.balance': -amount } })`) with rollback if `WalletTransaction.create` fails. Admin `rejectWithdrawal` claims `{ source: 'withdrawal', status: 'pending' }` atomically before crediting back the user's wallet.
- **Razorpay Settlement & Webhook Integrity**: Raw-body HMAC verification (`express.raw` + `timingSafeEqual`) remains enforced in `webhookController.js`; `settleRazorpayPayment` enforces server-authoritative amount (`toPaise(payment.amount)`), atomic `status` transition, and duplicate `providerPaymentId` rejection (`409 PAYMENT_REFERENCE_DUPLICATE`, guarded safely for unit mocks without ObjectId `_id` values). Admin `verifyPayment` and `refundPayment` atomically transition `Payment.status` with compensating rollback on activation failure.

### 3.3 Authentication, RBAC, Production Env & API Guards
- **Atomic Refresh Rotation & Reuse Detection**: Both mobile and website `/auth/refresh` handlers atomically set `revokedAt` via `findOneAndUpdate` and revoke all active refresh tokens for that subject on replay detection.
- **Admin RBAC Separation**: `requireAdminRole('admin', 'super-admin')` restricts `/payouts/*`, `/wallet/*`, `/settings/:key`, `DELETE /users/:id`, wallet approvals/rejections, hard deletes, `/hyperlocal/commerce-payments/*`, and `/monitoring/*`.
- **Production Readiness & CORS**: Both `env.js` modules export `assertProductionReadiness(envVars = process.env)` (enforced at boot in both `server.js` entrypoints), rejecting missing/weak JWT secrets, `OTP_PEPPER`, missing or placeholder `MONGO_URI`, missing/wildcard `CORS_ORIGIN`, disabled Redis (`REDIS_ENABLED !== 'true'` or `RATE_LIMIT_REDIS_ENABLED !== 'true'`), unauthenticated Redis, incomplete Razorpay keys/webhook secret, missing OTP delivery provider, `TRUST_PROXY=true`, and missing `MONITORING_METRICS_TOKEN`. Both Express apps reject disallowed origins with `403 CORS_ORIGIN_DENIED`.
- **API & Input Defenses**: Global `rejectUnsafeKeys` + `validate` reject keys starting with `$` or matching `__proto__`/`constructor`/`prototype` (`400 UNSAFE_REQUEST_KEY`). All remaining search/filter `new RegExp(...)` queries escape user input, and `profilePayload` strips privileged/derived fields defensively.

---

## 4. Security Test Suites Executed

| Suite | Tests | Passed | Failed | Scope Covered |
| --- | ---: | ---: | ---: | --- |
| `mobile/backend/tests/security-hardening.test.js` | `10` | `10` | `0` | CSPRNG audit, prod OTP fail-closed + zero response leak + cooldown, expired/max-attempt/single-use OTP, wallet fail-closed + atomic withdrawal guard, webhook/checkout invalid signature + duplicate `providerPaymentId`, refresh reuse revocation, mass assignment defense, NoSQLi + prototype key + disallowed CORS rejection, cross-account IDOR (`getPaymentStatus`, `getCallInfo`), `assertProductionReadiness` matrix |
| `website/backend/tests/security-hardening.test.js` | `6` | `6` | `0` | Zero exposed credentials/personal usernames across tracked configs/docs, separate Alertmanager Basic auth header, `staff` RBAC `403` on financial/monitoring/settings/hard-delete endpoints, `401` unauthenticated monitoring, disallowed CORS rejection, NoSQLi key block, atomic `rejectWithdrawal` & payment verify/refund race guards, admin refresh reuse revocation, `assertProductionReadiness` |

---

## 5. Storage-Safe Regression & Build Reconciliation (vs 492-Test Step 10B Baseline)

All tests and builds ran using `C:/InquiryExperts-TestWorkspace/` via `scripts/phase12-step10/storage-verification.cjs` (`E:` headroom preserved at `4.76 GiB` free).

| Suite / Check | Result | Passed / Total | Failed / Skipped | Evidence Folder |
| --- | --- | ---: | ---: | --- |
| `mobile-backend` (incl. `10` Step 12A security tests & `razorpay-payments`) | **Passed** | `149 / 149` | `0 / 0` | `step10b-1797405190958` |
| `website-backend` (incl. `6` Step 12A security tests) | **Passed** | `128 / 128` | `0 / 0` | `step10b-1797405190958` |
| `mobile-frontend` | **Passed** | `107 / 107` | `0 / 0` | `step10b-1797405190958` |
| `admin-frontend` (`dynamic-ui.test.cjs`) | **Passed** | `24 / 24` | `0 / 0` | `step10b-1797405190958` |
| `shared-light` (incl. `config.test.cjs` `10/10`) | **Passed** | `44 / 44` | `0 / 0` | `step10b-1797405190958` |
| `public-tests` (`website/frontend` Vitest) | **Passed** | `13 / 13` | `0 / 0` | `step10b-1797405190958` |
| `pagination-integration` (`--extras`, isolated C: Mongo; `4` overlap `shared-light`) | **Passed** | `8 / 8` | `0 / 0` | `step10b-1797405254535` |
| `admin-json` (`--extras`) | **Passed** | `5 / 5` | `0 / 0` | `step10b-1797405254535` |
| `controller-integration` (`--more`, isolated C: Mongo) | **Passed** | `4 / 4` | `0 / 0` | `step10b-1797405291798` |
| `pool-stability` (`--more`, isolated C: Mongo) | **Passed** | `5 / 5` | `0 / 0` | `step10b-1797405291798` |
| `cached-ui-and-catalog` (`--more`) | **Failed / Stopped-Safety** | `0 / 1` | `1 / 0` | `step10b-1797405291798` (`cached-dynamic-ui.test.cjs` failed with local Redis stopped; `catalog-http.test.cjs` unexecuted after stop) |
| `redis-cache-integration` (`--cache-only`) | **Partial Failure** | `9 / 16` | `7 / 0` | `step10b-1797405507938` (`7` live-Redis tests failed because Redis on `127.0.0.1:6379` is stopped) |
| TypeScript, Vite builds & route check (`admin-types`, `admin-build`, `public-types`, `public-build`, `mobile-types`, `admin-routes`) | **Passed** | `6 / 6` | `0 / 0` | `step10b-1797405190958`, `step10b-1797405254535` |
| `--sockets` (`distributed-rate-limit`, `socket-adapter`) | **Unexecuted** | `—` | `—` | Requires active Redis + synthetic C: DB path (`13` baseline tests) |
| `--browser` (`admin-browser` Playwright) | **Unexecuted** | `—` | `—` | No frontend UI code modified in Step 12A (`7/7` last passed in Step 10C) |

**Reconciled Summary vs Step 10B (`492` baseline):**
- **Unique Passed (Step 12A Green Suites):** **`483` unique (`487` raw)** = `467` from baseline + `16` new Step 12A security hardening tests (plus `9` passing assertions inside `--cache-only`).
- **Failed:** **`8`** assertions (`7` in `redis-cache-integration`, `1` in `cached-dynamic-ui.test.cjs`) — strictly caused by local Redis service (`127.0.0.1:6379`) being stopped.
- **Skipped:** **`0`**.
- **Stopped / Timed-Out:** `1` (`cached-ui-and-catalog` exited `stopped-safety` after `cached-dynamic-ui.test.cjs` failure, leaving `catalog-http.test.cjs` unexecuted).
- **Unexecuted:** `13` `--sockets` tests + `--browser` Playwright suite.

---

## 6. Remaining Blockers Before Production Deployment

1. **Secret Rotation & Provisioning (Approval Required)**: Rotate previously exposed MongoDB Atlas credentials, GitHub Environment secrets (`MONGO_URI`, `MOBILE_JWT_*`, `WEB_JWT_*`, `RAZORPAY_*`, `MONITORING_*`), and SMS/email OTP delivery credentials (`OTP_DELIVERY_PROVIDER` + `MSG91_*` / `TWILIO_*` / HTTPS webhook), then apply monitoring secret files during an approved Compose maintenance restart.
2. **Redis Integration & Multi-Instance Qualification**: Start Redis services and re-run `--cache-only`, `--more` (`cached-ui-and-catalog`), and `--sockets` in `C:/InquiryExperts-TestWorkspace/` to close the `8` stopped-Redis failures and `14` unexecuted Redis/Socket tests.
3. **Host Storage on `E:` (`4.76 GiB` free)**: Full production Docker Compose image builds require expanding `E:` storage headroom cleanly before Step 10 Docker load qualification or VPS image release.
