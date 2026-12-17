# Phase 12A Step 12B: Security Verification & Concurrency Qualification Report

**Date:** 2026-12-17  
**Project:** InquiryExperts (`E:/Worknai Projects/InquiryExperts`)  
**Scope:** Continuation & completion of pending Step 12A security verification tasks without fresh Docker image builds, real payments, live OTP sends, production DB access, or deployment.  
**Disk Headroom Preserved:** `C:` `15.73 GiB` free, `E:` `36.61 GiB` free (temporary MongoDB databases, build outputs, Vite caches, screenshots, and logs isolated inside `C:/InquiryExperts-TestWorkspace/`).

---

## 1. Executive Summary & Task Outcomes

| Step 12B Task | Scope | Outcome | Key Evidence |
| --- | --- | --- | --- |
| **1. Isolated Local Redis Startup** | Start existing cached Redis infrastructure without fresh Docker builds | **Passed** | `inquiryexperts-phase12-step5-redis-1` (`redis:8.4.10-alpine`) started on `127.0.0.1:6395` (`PING -> PONG`); `--sockets` Compose fixtures managed `6395` + `6397` cleanly |
| **2. Redis Cache & Cached UI Suites** | `redis-cache-integration`, `cached-dynamic-ui`, `cached-ui-and-catalog`, `catalog-http` | **Passed** | `redis-cache-integration`: `16 / 16`; `controller-integration`: `4 / 4`; `pool-stability`: `5 / 5`; `cached-ui-and-catalog`: `2 / 2` |
| **3. Socket.IO & Distributed Rate Limiting** | All 13 pending `--sockets` integration cases | **Passed** | `distributed-rate-limit.test.cjs`: `8 / 8`; `socket-adapter.test.cjs`: `5 / 5` against isolated synthetic `C:` MongoDB + Redis (`6395` & `6397`) |
| **4. Admin & Monitoring Browser E2E** | `visual-editor.e2e.cjs` (`--browser`), `check-routes.mjs` (`admin-routes`), `admin-monitoring.e2e.cjs` | **Passed** | `admin-browser` passed; `admin-routes` loaded all 25 page modules (`184` module requests); `admin-monitoring.e2e.cjs` verified `7 / 7` tabs (`0` page errors, `0` leaked secrets, unauthenticated `401`/login redirect) |
| **5. OTP Security (Live MongoDB & Concurrency)** | Expiration, 8x concurrent verify, single-use, attempt lockout, hashed storage, cooldown, provider failure rollback | **Passed** | `scripts/phase12-step12b/security-concurrency.test.cjs` Case 1 passed (`1/8` concurrent winner, `7/8` rejected, zero plaintext OTP in DB) |
| **6. Razorpay Wallet Top-Up & Uniqueness** | Legitimate `wallet_topup` order flow, partial unique DB indexes, concurrent settle/webhook + withdrawal/refund races | **Passed** | Case 2 passed; enforced unique indexes on `payments.providerPaymentId` and `wallettransactions.payment` (`E11000` verified); `1/6` single credit ledger entry; `1/5` withdrawal & `1/3` refund race winners |
| **7. Refresh Rotation, Reuse & RBAC** | 6x concurrent refresh, replay session-family revocation, `staff` RBAC exclusion | **Passed** | Fixed same-second JWT collision by adding unique `jti` claims in both backends' `utils/tokens.js`; Case 3 passed (`1/6` concurrent refresh winner, full token revocation on replay, `403 ADMIN_ROLE_FORBIDDEN` for `staff`) |
| **8. Monitoring Stack Post-Hardening Check** | Prometheus, Alertmanager, Grafana, Admin overview | **Partial / Documented** | All `4` Prometheus targets (`backends` x2, `infrastructure`, `prometheus`) `up`; unauthenticated Prometheus/Alertmanager/Grafana all `401`; Prometheus & Alertmanager Basic Auth `200`; persisted Grafana volume still retains prior admin user until approved rotation |
| **9. Credential Rotation Plan** | Non-destructive rotation runbook without altering production or external secrets | **Documented** | See Section 4 below (zero production/external secrets modified) |
| **10. Test Reconciliation** | Exact pass/fail/skip/unexecuted accounting vs Step 10B baseline | **Passed** | `521` raw (`516` unique automated assertions passed, `0` failed, `0` skipped) + `10` E2E/build/type/route/index checks passed |

---

## 2. Hardening Gaps Resolved During Step 12B Verification

1. **Legitimate Razorpay Wallet Top-Up Pipeline & DB-Enforced Uniqueness**
   - Extended [`mobile/backend/src/models/Payment.js`](../mobile/backend/src/models/Payment.js) and [`website/backend/src/models/Payment.js`](../website/backend/src/models/Payment.js) with partial unique index `{ providerPaymentId: 1 }` (`unique: true`, `partialFilterExpression: { providerPaymentId: { $type: 'string', $gt: '' } }`) and added `wallet_topup` payment type.
   - Extended [`mobile/backend/src/models/WalletTransaction.js`](../mobile/backend/src/models/WalletTransaction.js) and [`website/backend/src/models/WalletTransaction.js`](../website/backend/src/models/WalletTransaction.js) with `payment` ObjectId reference and partial unique index `{ payment: 1 }` (`unique: true`, `partialFilterExpression: { payment: { $type: 'objectId' } }`).
   - Synchronized [`scripts/phase12/schema-indexes.json`](../scripts/phase12/schema-indexes.json) so `audit-indexes.cjs` and `index-migration.test.cjs` report `conflicts: 0`.
   - Added [`createWalletTopupOrder`](../mobile/backend/src/controllers/commerceController.js) (`POST /payments/wallet-topup-orders`, validated via `createWalletTopupOrderSchema`) and [`ensureWalletTopupCredited`](../mobile/backend/src/services/paymentSettlementService.js) so verified wallet top-ups atomically claim settlement, credit `wallet.balance`, and insert a single `WalletTransaction` ledger record (retaining `403 WALLET_CREDIT_VERIFICATION_REQUIRED` on direct unverified `/users/wallet/add-money`).

2. **Same-Second JWT Refresh Token Collision Under Concurrent Rotation**
   - Concurrent `POST /auth/refresh` testing exposed a subtle flaw: two JWTs minted for the same subject within the same epoch second produced identical HMAC strings (`iat`/`exp` equal) and collided on `RefreshToken.tokenHash` unique index (`409 DUPLICATE_RESOURCE`).
   - Added per-token `jti: crypto.randomUUID()` claims to [`mobile/backend/src/utils/tokens.js`](../mobile/backend/src/utils/tokens.js) and [`website/backend/src/utils/tokens.js`](../website/backend/src/utils/tokens.js), ensuring concurrent or rapid refreshes mint distinct token hashes. Under a `6x` concurrent refresh race against live MongoDB, exactly `1` request succeeds and `5` fail with `401 REFRESH_TOKEN_REVOKED`, followed by full session-family revocation on replay.

3. **Monitoring Configuration Alignment After Username Cleanup**
   - Re-ran [`monitoring/setup.cjs`](../monitoring/setup.cjs) (preserving existing password files while updating git-ignored `prometheus-web.yml`, `alertmanager-web.yml`, `datasources.yml`, and `monitoring.env` to service accounts `monitoring-prom` / `monitoring-alert`) and restarted the existing `inquiryexperts-step10` monitoring containers without rebuilding.
   - Resolved the `401 Unauthorized` self-scrape error on Prometheus job `prometheus`: all 4 active targets (`backends` x2, `infrastructure`, `prometheus`) report `up` with empty `lastError`.

---

## 3. Complete Post-Edit Verification & Test Reconciliation

All suites below executed **after the final code edit** inside `C:/InquiryExperts-TestWorkspace/` (`0` failures, `0` skipped):

### 3.1 Automated Unit, Integration & Concurrency Suites

| Suite / Group | Command / Mode | Evidence Directory | Passed / Total | Failed / Skipped |
| --- | --- | --- | ---: | ---: |
| `mobile-backend` (16 files, incl. `security-hardening.test.js` `10/10`) | `storage-verification.cjs` | `step10b-1797490156894` | `149 / 149` | `0 / 0` |
| `website-backend` (18 files, incl. `security-hardening.test.js` `6/6`) | `storage-verification.cjs` | `step10b-1797490156894` | `128 / 128` | `0 / 0` |
| `mobile-frontend` (10 files) | `storage-verification.cjs` | `step10b-1797490156894` | `107 / 107` | `0 / 0` |
| `admin-frontend` (`dynamic-ui.test.cjs`) | `storage-verification.cjs` | `step10b-1797490156894` | `24 / 24` | `0 / 0` |
| `shared-light` (11 files, incl. `config.test.cjs`) | `storage-verification.cjs` | `step10b-1797490156894` | `44 / 44` | `0 / 0` |
| `public-tests` (`website/frontend` Vitest) | `storage-verification.cjs` | `step10b-1797490156894` | `13 / 13` | `0 / 0` |
| `redis-cache-integration` | `--cache-only` | `step10b-1797490036158` | `16 / 16` | `0 / 0` |
| `controller-integration` | `--more` | `step10b-1797490045816` | `4 / 4` | `0 / 0` |
| `pool-stability` | `--more` | `step10b-1797490045816` | `5 / 5` | `0 / 0` |
| `cached-ui-and-catalog` (`cached-dynamic-ui` + `catalog-http`) | `--more` | `step10b-1797490045816` | `2 / 2` | `0 / 0` |
| `distributed-rate-limit` | `--sockets` | `step10b-1797490105385` | `8 / 8` | `0 / 0` |
| `socket-adapter` | `--sockets` | `step10b-1797490105385` | `5 / 5` | `0 / 0` |
| `pagination-integration` (`4` overlap `shared-light`, `4` DB/migration unique) | `--extras` | `step10b-1797490247602` | `8 / 8` | `0 / 0` |
| `admin-json` (`offerTemplateJsonTools.test.ts`) | `--extras` | `step10b-1797490247602` | `5 / 5` | `0 / 0` |
| `security-concurrency.test.cjs` (live `C:` MongoDB Tasks 5, 6, 7) | Standalone `--test` | `step12b-sec-*` | `3 / 3` | `0 / 0` |
| **Total Automated Assertions** | **All Post-Edit** | — | **`521` raw / `516` unique** | **`0` failed / `0` skipped** |

- **Deduplication Accounting**: `-4` shared-light overlap in `pagination-integration` (`pagination-bounds.test.cjs` + `frontend-pagination.test.cjs`), `-1` `ui-campaign.integration.test.js` wrapper overlap inside `cached-dynamic-ui.test.cjs` -> `521 - 5 = 516` unique passed tests (`+24` net above the prior `492` Step 10B baseline, with `0` unexecuted Step 10B suites remaining).

### 3.2 TypeScript, Production Builds, Browser E2E, Schema Audit & Monitoring Probes

- **TypeScript & Builds**: `admin-types`, `admin-build`, `public-types`, `public-build`, `mobile-types` all passed (`exit 0`, built to `C:/InquiryExperts-TestWorkspace/`).
- **Schema Index Snapshot Audit**: `node scripts/phase12/audit-indexes.cjs` reported `conflicts: 0`.
- **Admin Route Graph**: `admin-routes` (`check-routes.mjs` against isolated Vite `127.0.0.1:5188`) loaded all `25` page modules (`184` module requests, `0` errors).
- **Playwright Browser E2E**:
  - `admin-browser` (`visual-editor.e2e.cjs`): `PASS` (`step10b-1797490265234`).
  - `admin-monitoring.e2e.cjs`: `7/7` tabs (`system`, `backend`, `database`, `redis`, `docker`, `socket`, `capacity`) rendered with `pageErrors: 0`, `leakedSecrets: 0`, `unauthRedirectsToLogin: true`, `realBackend5001Unauth401: true` (`C:/InquiryExperts-TestWorkspace/step10c-browser/`).
- **Monitoring Stack Security Probes**:
  - Unauthenticated requests to Prometheus (`9095`), Grafana (`3005`), and Alertmanager (`9096`) all returned `401`.
  - Authenticated requests to Prometheus (`200`, `4/4` active targets `up`), Alertmanager (`200`), and Admin backend `/monitoring/*` (`200` in E2E) succeeded.

---

## 4. Credential Rotation Plan (Approval Required — Not Executed)

No external, Atlas, GitHub, Razorpay, SMS/OTP, or persisted volume credentials were altered during verification. Upon approval, execute in sequence:

1. **External Infrastructure & App Secrets (GitHub Environment + VPS `.env`)**:
   - Rotate MongoDB Atlas database user password (`InquiryExperts` user or dedicated least-privilege `inquiry_app` role) and update `MONGO_URI` in GitHub Secrets & VPS `.env`.
   - Generate 64-byte random hex secrets for `MOBILE_JWT_ACCESS_SECRET`, `MOBILE_JWT_REFRESH_SECRET`, `WEB_JWT_ACCESS_SECRET`, `WEB_JWT_REFRESH_SECRET`, `MOBILE_OTP_PEPPER` (schedule mobile refresh token invalidation/re-login notice if rotating refresh secret).
   - Rotate Docker Hub PAT (`DOCKERHUB_TOKEN`), Razorpay live keys + `RAZORPAY_WEBHOOK_SECRET` (update Razorpay Dashboard webhook secret concurrently), and Cloudinary API secret if exposed in historical logs.
   - Provision production SMS OTP provider (`OTP_DELIVERY_PROVIDER=msg91` or `twilio` or `https://` webhook + credentials) before deploying `NODE_ENV=production`.
2. **Monitoring Credentials (Local & VPS)**:
   - Remove legacy `tmp/phase12-step10/private/{prometheus-password,alertmanager-password,grafana-password,metrics-token}` during an approved rotation window and regenerate via `node monitoring/setup.cjs`.
   - Update persisted Grafana admin SQLite account inside `inquiryexperts-step10_grafana-data` to match `MONITORING_GRAFANA_USER` (`docker exec <grafana> grafana cli admin reset-admin-password` or authenticated Grafana `/api/admin/users` update + remove old personal admin account), then run `node monitoring/local.cjs start` (or Compose `--force-recreate`) and restart both backend processes so the updated `MONITORING_METRICS_TOKEN` takes effect.

---

## 5. Remaining Blockers & Production Gate Status

1. **Persisted Grafana Volume Admin Username (`inquiryexperts-step10_grafana-data`)**: Direct HTTP auth to `127.0.0.1:3005` using `monitoring-grafana` + `grafana-password` returned `401` because the pre-existing Grafana volume retains the previously initialized admin user in SQLite until explicitly rotated per Section 4.2 (preserved intentionally per Step 12B rules).
2. **External/Production Secret Provisioning & Rotation Pending Approval**: GitHub Secrets, MongoDB Atlas password, OTP provider secrets, and Razorpay production keys still require approved operator provisioning prior to any production deployment.
3. **Full Multi-Replica Production Compose & Sustained Load Qualification**: Verified single-host isolated Docker/Redis/MongoDB security & concurrency in `C:/InquiryExperts-TestWorkspace/`; full fresh Docker image build and production-equivalent VPS deployment qualification remain gated on secret provisioning and operator release approval (`E:` now has `36.61 GiB` free).
