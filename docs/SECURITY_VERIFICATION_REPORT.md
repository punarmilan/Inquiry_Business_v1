# Security Verification Report

**Audit Date:** 2026-12-19  
**Baseline:** Phase 12A / Step 12B (`docs/PHASE12A_STEP12B_SECURITY_VERIFICATION_REPORT.md`) + freshly verified live tests & `npm audit` on `C:\Worknai Project\Inquiry_Business_v1`.

---

## 1. Verified Application & Infrastructure Controls

| Control Domain | Status | Evidence & Verification |
| --- | --- | --- |
| Secret & `.env` Precedence | `VERIFIED` | `env.js` loads `.env.local` before `.env` without `override: true` (`process.env > .env.local > .env`); tested in `mobile/backend/tests/env-precedence.test.js` (`3/3`) & `website/backend/tests/production-config.test.js`. `assertProductionReadiness` rejects `<32`-char secrets, duplicate JWT secrets, `TRUST_PROXY=true`, `CORS_ORIGIN=*`, unsafe fallback URIs, missing Redis auth, or missing OTP/Razorpay/metrics config. |
| Tracked Secret Scan & Containers | `VERIFIED` | `scripts/quality-check.ps1` passed (`UNEXPECTED_TRACKED_SECRETS=0`). `.dockerignore` files exclude `.env`, `.env.*`, `node_modules`. Backend Dockerfiles converted to non-root `USER node` multi-stage images. `docker-compose.yml` removes broad `5012`/`5013`/`8088` exposure (`127.0.0.1:8088` only). |
| Auth, JWT `jti` & RBAC Isolation | `VERIFIED` | `mobile/backend/tests/security-hardening.test.js` (`154/154` backend suite), `website/backend/tests/security-hardening.test.js` (`129/129` suite), & `scripts/phase12-step12b/security-concurrency.test.cjs` Case 3 (`PASS` against isolated MongoDB: `6x` concurrent refresh yields 1 winner + token-reuse session revocation + `403` `staff` RBAC isolation). |
| XLSX Upload ZIP Hardening | `VERIFIED` | `website/backend/src/utils/loadExcelWorkbook.js` enforces PK archive signature, max `512` ZIP entries, `100 MB` decompressed ceiling, and rejects `..` / `\` / leading `/` / null-byte paths before invoking `ExcelJS.Workbook().xlsx.load(buffer)` in memory (unreachable `unzipper.Extract` Zip Slip); tested in `provider-import.test.js` (`28/28`). |
| OTP Security & Payment Uniqueness | `VERIFIED` | `security-concurrency.test.cjs` Cases 1 & 2 (`PASS` against isolated MongoDB: OTP hashing, cooldown, provider failure rollback, `8x` concurrent single-use verification, Razorpay `providerPaymentId` & `wallettransactions.payment` partial unique indexes, `1/6` single credit race winner). |
| Rate Limiting & Monitoring Auth | `VERIFIED` | `mobile/backend/tests/rate-limit.test.js` passed (`production` ignores `DISABLE_RATE_LIMIT=true`). `scripts/phase12-step10/config.test.cjs`, `observability.test.cjs`, `app-metrics.test.cjs`, & `semantic-diagnostics.test.cjs` passed: Nginx gateway blocks `/internal/` & `/__internal/` (`404`); `/internal/metrics` returns `404` without valid bearer token and redacts sensitive parameters. Personal email removed from `monitoring/prometheus.yml`. |
| TLS Certificates & Public Exposure | `FAILED` (VPS) | `api.`, `webapi.`, `staging.`, `monitor.` currently fail TLS verification on `187.127.132.81` (`CN=lovenzea.com` fallback cert). Safe host remediation prepared in `DNS_AND_SSL_VERIFICATION.md` & `edge.*.conf` (pending owner approval). |
| Distributed Redis Rate-Limit (`Docker`) | `BLOCKED` | Local `docker` & `trivy` are absent on this laptop (`docker=MISSING`, `trivy=MISSING`); `scripts/phase12-step7/distributed-rate-limit.test.cjs` requires live Redis containers (to be verified on VPS staging / CI). |

---

## 2. Dependency Vulnerability Audit (`npm audit --omit=dev --audit-level=critical`)

Applied compatible patches and tested major dependency upgrades on an isolated branch (`test/major-deps`) across the complete automated regression suite (`mongoose@^9.13.6`, `zod@^4.6.7`, `qs` / `cross-spawn` / `shell-quote` / `axios` / `multer@^2.5.0` / Expo SDK 57 patch updates):

| Package | Before Stage 2 | After Stage 2 Fixes | Remaining Non-Critical Notes |
| --- | --- | --- | --- |
| `mobile/backend` | 4 (`2` mod, `2` crit) *(12 initially)* | **0 vulnerabilities (`0` crit)** | Upgraded `mongoose@^9.13.6` (patched `mongodb@7.x`) + `qs` (`154/154` backend tests + Step 12B `3/3` + Step 3 `5/5` passed). |
| `website/backend` | 11 (`7` mod, `2` high, `2` crit) *(18 initially)* | **7 (`5` mod, `2` high, `0` crit)** | Upgraded `mongoose@^9.13.6` + `qs`. Remaining `exceljs@4.4.0 -> unzipper/archiver/glob/uuid`: `xlsx.load(buffer)` uses `JSZip` in-memory (does not call `unzipper.Extract`); protected by admin auth + `loadExcelWorkbook.js` traversal/size guards. Do **not** run `audit fix --force` (downgrades to broken `exceljs@1.7.0`). |
| `website/frontend` | 1 (`1` crit) | **0 vulnerabilities (`0` crit)** | Fixed `cross-spawn` (`13/13` Vitest + `build` passed). |
| `website/admin-frontend` | 8 (`1` mod, `7` high, `0` crit) | **0 vulnerabilities (`0` crit)** | Fixed `axios`/`react-router`/`follow-redirects` + upgraded `zod@^4.6.7` (`build`, `oxlint`, `5/5` + `24/24` tests passed). |
| `mobile/frontend` (`--omit=dev`) | 25 (`13` mod, `10` high, `2` crit) | **7 (`7` mod, `0` high, `0` crit)** | Fixed `cross-spawn` (`GHSA-ghv9-86vm-4v8m`), `shell-quote` (`GHSA-pqg4-j6r4-53mv`), `ws`, `node-forge`, `zod`, `@expo/cli` within Expo SDK 57 (`113/113` mobile tests + `tsc --noEmit` passed). |

---

## 3. Mandatory Credential Rotation Checklist (Not Executed — Approval Required)

Historical scripts (such as `tmp/deploy-verify.sh` and legacy workflow templates) and the old Grafana SQLite volume retained legacy/dev values. Before production cutover:
1. Rotate MongoDB Atlas DB user password (`MONGO_URI`) and Docker Hub PAT (`DOCKERHUB_TOKEN`).
2. Generate distinct 64-char hex production secrets for `MOBILE_JWT_ACCESS_SECRET`, `MOBILE_JWT_REFRESH_SECRET`, `WEB_JWT_ACCESS_SECRET`, `WEB_JWT_REFRESH_SECRET`, `MOBILE_OTP_PEPPER`, `REDIS_PASSWORD`, `RATE_LIMIT_REDIS_PASSWORD`, and `MONITORING_METRICS_TOKEN`.
3. Provision live SMS/OTP credentials (`msg91`/`twilio`/HTTPS webhook) and confirm Razorpay live + webhook secrets.
4. Rotate Grafana, Prometheus, Alertmanager, and Nginx `htpasswd` credentials and replace legacy Grafana SQLite admin user.
