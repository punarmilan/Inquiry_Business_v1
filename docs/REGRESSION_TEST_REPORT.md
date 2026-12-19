# Regression Test & Qualification Report

**Run Date:** 2026-12-19  
**Target Repo:** `C:\Worknai Project\Inquiry_Business_v1` (executed **after final code edits** on `node v26.15.1` + `.local-mongo/bin/mongod.exe`)

---

## 1. Automated Suites Executed & Observed Results

| Suite / Command | Scope & Conditions | Total | Passed | Failed | Skipped | Status |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| `scripts/quality-check.ps1` (incl. `mobile/backend/tests/*.test.js`, `tsc`, `website/frontend` build, `website/admin-frontend` build & lint) | Standard sandbox; secret check, JS syntax parse, unit/security/env-precedence tests | 154 | 154 | 0 | 0 | `VERIFIED` (`QC_EXIT=0`; 5 pre-existing admin lint warnings) |
| `website/backend/tests/*.test.js` | Isolated `mongod.exe` on `127.0.0.1:27038` with `PHASE8_TEST_MONGO` set (`ui-campaign.integration.test.js` executed, NOT skipped) | 128 | 128 | 0 | 0 | `VERIFIED` (`WB_EXIT=0`) |
| `mobile/frontend/tests/*.cjs` | Unit/component tests incl. `scroll-and-location-fixes.test.cjs` & `dynamic-ui-runtime.test.cjs` (`api.inquiry.business`) | 113 | 113 | 0 | 0 | `VERIFIED` (`MF_TESTS_EXIT=0`) |
| `website/admin-frontend` tests (`offerTemplateJsonTools.test.ts` + `scripts/dynamic-ui.test.cjs`) | Template JSON tools + dynamic UI editor merge/compatibility suites | 29 | 29 | 0 | 0 | `VERIFIED` (`5/5` + `24/24`) |
| `website/frontend` Vitest (`npm test`) | Installed lockfile deps via `npm ci`; jsdom route/animation/scroll tests | 13 | 13 | 0 | 0 | `VERIFIED` (`WF_TEST=0`) |
| `scripts/phase12` isolated MongoDB (`index-migration`, `acceptance`, `http-pagination`) | Isolated `127.0.0.1:27038` cursor pagination + index conflict/repeatability | 4 | 4 | 0 | 0 | `VERIFIED` (`PHASE12_MONGO_EXIT=0`, `audit-indexes.cjs` `conflicts: 0`) |
| Phase 12 static + Step 10 telemetry/config (`pagination-bounds`, `frontend-pagination`, `step2/frontend`, `step4/monitor`, `step10/{config,observability,app-metrics,semantic-diagnostics}`) | Standard sandbox after LF normalization via `.gitattributes` | 32 | 32 | 0 | 0 | `VERIFIED` (`SHARED_PASSING_EXIT=0`) |
| `scripts/phase12-step12b/security-concurrency.test.cjs` | Isolated `.local-mongo` on `127.0.0.1:27046` (OTP race, Razorpay unique payment/wallet race, JWT refresh reuse/RBAC) | 3 | 3 | 0 | 0 | `VERIFIED` (`STEP12B_EXIT=0`) |
| **Executable Suite Totals (Deduplicated)** | — | **476** | **476** | **0** | **0** | `VERIFIED` |
| `scripts/phase12-step3/stability.test.cjs` | Isolated `.local-mongo` (`27041` / `27042`) | 5 | 4 | **1** | 0 | `FAILED` (`Task 3, 4, 5 & 7` hit `MongoWaitQueueTimeoutError` on `slowOp` at `stability.test.cjs:167` under `maxPoolSize=1` + `120ms` wait queue contention) |

---

## 2. Historical 516-Test Baseline Reconciliation

The historical Step 12B baseline (`516` unique passing tests reported on the previous `E:` laptop) included suites whose dependencies are unavailable on this laptop:

| Missing / Blocked Historical Suite Group | Count / Reason | Status |
| --- | --- | --- |
| `scripts/phase12-step2/optimization.test.cjs`, `step4b/optimization.test.cjs`, `step5b/step5b.test.cjs` | Require gitignored `tmp/phase12-{2,4b,5}` baseline snapshots from the lost `E:` drive (`ENOENT`) | `FAILED` (pre-existing fixture dependency) |
| `scripts/phase12-step4b/controllers-integration.test.cjs` | Compares against gitignored `tmp/phase12-step4b/before/` snapshots (`ENOENT`) | `BLOCKED` |
| `scripts/phase12-step5/{cache,cached-dynamic-ui,catalog-http}.test.cjs`, `step7/distributed-rate-limit.test.cjs`, `step9/{socket-adapter,docker-horizontal}.test.cjs` | Require local Docker engine (`docker=MISSING` on this laptop) + old `tmp/` password fixtures | `BLOCKED` (`docker=MISSING`; must run in staging/Docker host) |

Additional local infrastructure validations passed after final edits: `deploy/vps/render.cjs production` (`RENDER_EXIT=0`) and YAML syntax validation (`ALL_YAML_VALID=true` across `.github/workflows/deploy.yml`, `docker-compose.yml`, `docker-compose.monitoring.yml`, `deploy/vps/*`).
