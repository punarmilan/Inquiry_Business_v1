# Security Verification Report

**Audit Date:** 2026-12-19  
**Baseline:** Phase 12A / Step 12B (`docs/PHASE12A_STEP12B_SECURITY_VERIFICATION_REPORT.md`) + freshly verified live tests & `npm audit` on `C:\Worknai Project\Inquiry_Business_v1`.

---

## 1. Verified Application & Infrastructure Controls

| Control Domain | Status | Evidence & Verification |
| --- | --- | --- |
| Secret & `.env` Precedence | `VERIFIED` | `env.js` loads `.env.local` before `.env` without `override: true` (`process.env > .env.local > .env`); tested in `mobile/backend/tests/env-precedence.test.js` (`3/3`) & `website/backend/tests/production-config.test.js`. `assertProductionReadiness` rejects `<32`-char secrets, duplicate JWT secrets, `TRUST_PROXY=true`, `CORS_ORIGIN=*`, unsafe fallback URIs, missing Redis auth, or missing OTP/Razorpay/metrics config. |
| Tracked Secret Scan & Containers | `VERIFIED` | `scripts/quality-check.ps1` passed (`UNEXPECTED_TRACKED_SECRETS=0`). `.dockerignore` files exclude `.env`, `.env.*`, `node_modules`. Backend Dockerfiles converted to non-root `USER node` multi-stage images. `docker-compose.yml` removes broad `5012`/`5013`/`8088` exposure (`127.0.0.1:8088` only). |
| Auth, JWT `jti` & RBAC Isolation | `VERIFIED` | `mobile/backend/tests/security-hardening.test.js` (`154/154` backend suite), `website/backend/tests/security-hardening.test.js` (`128/128` suite), & `scripts/phase12-step12b/security-concurrency.test.cjs` Case 3 (`PASS` against isolated MongoDB: `6x` concurrent refresh yields 1 winner + token-reuse session revocation + `403` `staff` RBAC isolation). |
| OTP Security & Payment Uniqueness | `VERIFIED` | `security-concurrency.test.cjs` Cases 1 & 2 (`PASS` against isolated MongoDB: OTP hashing, cooldown, provider failure rollback, `8x` concurrent single-use verification, Razorpay `providerPaymentId` & `wallettransactions.payment` partial unique indexes, `1/6` single credit race winner). |
| Rate Limiting & Monitoring Auth | `VERIFIED` | `mobile/backend/tests/rate-limit.test.js` passed (`production` ignores `DISABLE_RATE_LIMIT=true`). `scripts/phase12-step10/config.test.cjs` & `observability.test.cjs` (`22/22` passed): Nginx gateway blocks `/internal/` & `/__internal/` (`404`); `/internal/metrics` returns `404` without valid bearer token and redacts sensitive parameters. Personal email removed from `monitoring/prometheus.yml`. |
| TLS Certificates & Public Exposure | `FAILED` (VPS) | `api.`, `webapi.`, `staging.`, `monitor.` currently fail TLS verification on `187.127.132.81` (`CN=lovenzea.com` fallback cert). Remediation documented in `DNS_AND_SSL_VERIFICATION.md`. |
| Distributed Redis Rate-Limit (`Docker`) | `BLOCKED` | Local `docker` & `trivy` are absent on this laptop (`docker=MISSING`, `trivy=MISSING`); `scripts/phase12-step7/distributed-rate-limit.test.cjs` requires live Redis containers (to be verified on VPS candidate/CI). |

---

## 2. Dependency Vulnerability Audit (`npm audit --omit=dev`)

Applied non-breaking `npm audit fix` updates in `mobile/backend` and `website/backend` (fixing `mongodb` driver minor patches where allowed in semver, `proxy-addr`, `ws`, `engine.io`, `socket.io-adapter`, `body-parser`, `compression`, `joi`) and upgraded `multer` `2.4.0 -> ^2.5.0` in `website/backend`:

| Package | Before Fixes | After Non-Breaking Fixes | Remaining Advisories Requiring Owner Review / SemVer-Major Upgrade |
| --- | --- | --- | --- |
| `mobile/backend` | 12 (`3` mod, `6` high, `3` crit) | **4 (`2` mod, `0` high, `2` crit)** | `mongoose@8.9.5` -> `mongoose@9.13.6` (`isSemVerMajor: true`, `mongodb` SRV/timeout advisories) |
| `website/backend` | 18 (`9` mod, `6` high, `3` crit) | **11 (`7` mod, `2` high, `2` crit)** | `mongoose@8.9.5` -> `9.x` (`2` crit); `exceljs@4.4.0` -> `unzipper` (`2` high; npm's `audit fix --force` proposes unsafe downgrade to `exceljs@1.7.0`, DO NOT apply without replacing Excel parser) |
| `website/frontend` | 1 (`1` crit) | **1 (`1` crit)** | `cross-spawn` (Windows batch spawning advisory; container builds on Linux Alpine) |
| `website/admin-frontend` | 8 (`1` mod, `7` high) | **8 (`1` mod, `7` high, `0` crit)** | `zod <4.6.6` (`isSemVerMajor: true` to `4.6.7`) |
| `mobile/frontend` (`npm audit --omit=dev` baseline) | 25 (`13` mod, `10` high, `2` crit) | Audited pre-fix | `@expo/cli` / Expo SDK 57 pinned dependency tree |

---

## 3. Mandatory Credential Rotation Checklist (Not Executed — Approval Required)

Historical scripts (such as `tmp/deploy-verify.sh` and legacy workflow templates) and the old Grafana SQLite volume retained legacy/dev values. Before production cutover:
1. Rotate MongoDB Atlas DB user password (`MONGO_URI`) and Docker Hub PAT (`DOCKERHUB_TOKEN`).
2. Generate distinct 64-char hex production secrets for `MOBILE_JWT_ACCESS_SECRET`, `MOBILE_JWT_REFRESH_SECRET`, `WEB_JWT_ACCESS_SECRET`, `WEB_JWT_REFRESH_SECRET`, `MOBILE_OTP_PEPPER`, `REDIS_PASSWORD`, `RATE_LIMIT_REDIS_PASSWORD`, and `MONITORING_METRICS_TOKEN`.
3. Provision live SMS/OTP credentials (`msg91`/`twilio`/HTTPS webhook) and confirm Razorpay live + webhook secrets.
4. Rotate Grafana, Prometheus, Alertmanager, and Nginx `htpasswd` credentials and replace legacy Grafana SQLite admin user.
