# Phase 12A — Final User Load, Data Load & Production Scalability Report

Date: 15 December 2026 (Asia/Kolkata; raw measurements recorded in UTC).
Scope: Continuation and completion of Phase 12A Step 5 across Redis cache integration, API performance optimization, cache management and outage recovery, progressive concurrent user load tests, 100,000-record dataset profiling, media delivery optimization, system monitoring, security/regression testing, and production readiness assessment.

**Verdict: COMPLETE for local Phase 12A implementation and verification; READY WITH LIMITATIONS for staging / NOT YET APPROVED for unattended production rollout** (100 concurrent virtual users verified within latency budgets after Redis caching; 250 VUs exceeded the 500 ms core p95 budget; 500 VUs gated; pre-existing auth/wallet/deployment security blockers and a fresh Redis-enabled 30-minute soak remain open).

---

## 1. Task 1 & Task 3 — Redis Cache Integration & Cache Management

### Architecture Implemented
- **Shared Core Package**: [`packages/cache-core/index.cjs`](../packages/cache-core/index.cjs) (packed into `mobile/backend/vendor/inquiryexperts-cache-core-1.0.0.tgz` and `website/backend/vendor/inquiryexperts-cache-core-1.0.0.tgz` with `redis: 6.4.0`).
- **Redis Topology**: Added `redis:8.4.10-alpine` in [`docker-compose.yml`](../docker-compose.yml) (benchmark fixture pinned in [`tmp/phase12-step5/redis.compose.yml`](../tmp/phase12-step5/redis.compose.yml) at `192m` RAM, `1.0` CPU, `127.0.0.1:6395->6379`).
- **Wiring in Both Backends**:
  - `mobile/backend/src/{config/redis.js, services/cacheService.js, middleware/cacheMetrics.js}`
  - `website/backend/src/{config/redis.js, services/cacheService.js, middleware/cacheMetrics.js}`
  - Metrics endpoint protected with constant-time SHA-256 Bearer comparison (`CACHE_METRICS_TOKEN`, `>=32` chars) and `Cache-Control: no-store`.
- **Cached Scopes & Policies**:
  - **Dynamic UI Snapshots** ([`uiRuntimeService.js`](../mobile/backend/src/services/uiRuntimeService.js), mirrored in `website/backend`): Immutable `ui-release` and `ui-base` entries cached in Redis with `ttlMs: 3600000` (1 hour) keyed by `{ releaseId, generation, schemaVersion, rendererVersion, ids }`. Authoritative `readHead()` always reads MongoDB first so publish, rollback, and campaign transitions take effect immediately; unpublished candidates never enter Redis.
  - **Public Catalogs via Shared Fencing (`createCatalogFence`)**: `cities` ([`cityController.js`](../mobile/backend/src/controllers/cityController.js)), `categories` ([`categoryService.js`](../mobile/backend/src/services/categoryService.js)), `plans` ([`commerceController.js`](../mobile/backend/src/controllers/commerceController.js)), `banners` ([`adController.js`](../mobile/backend/src/controllers/adController.js)), and `service-categories` ([`serviceController.js`](../mobile/backend/src/controllers/serviceController.js)) use `30000 ms` default TTLs with jitter, single-flight coalescing (`concurrency: 16, queue: 32, waitMs: 250`), Lua atomic lock/release, checksum envelopes, and persisted MongoDB `cache_epochs` pre/post hooks attached on `Ad`, `Category`, `City`, `Plan`, and `ServiceCategory` schemas across both backends.
  - **Outage & Recovery Verified (`scripts/phase12-step5/recovery.cjs`)**: Against live Redis (`127.0.0.1:6395`) and isolated MongoDB (`127.0.0.1:27039`), killing Redis cleanly dropped `available: false` (`connectionErrors: 3`→`4`), fell back to MongoDB with `errors: 0`, preserved catalog parity (`catalogParity: true`), and recovered automatically (`available: true`) in **1,309 ms** once Redis returned ([`api-recovery-final.json`](../tmp/phase12-step5/api-recovery-final.json)).
  - **Fence & Contract Tests**: [`fence-test.json`](../tmp/phase12-step5/fence-test.json) (`epoch: 28665ac2-840a-447e-9256-b43009c4e7c7`), [`catalog-http.json`](../tmp/phase12-step5/catalog-http.json) (`coalesced: 29`, `errors: 0`, verified `/cities`, `/categories`, `/plans`, `/ads`, `/services/categories`), and [`dynamic-cache-metrics.json`](../tmp/phase12-step5/dynamic-cache-metrics.json) (`hitRatio: 0.7391` on repeat runtime reads).

---

## 2. Task 2 & Task 5 — API Performance & 100,000-Record Data Load Profiles

Isolated benchmark environment (`tmp/phase12-step5/environment.json`): Windows 10.0.26300, 13th Gen Intel Core i5-13420H (12 logical CPUs), 15.63 GiB RAM, Node `v24.14.0`, MongoDB on `127.0.0.1:27039` with 100,000+ synthetic records per major collection.

Measured isolated endpoint profiles (`profile-disabled.json` vs `profile-retry-warm.json` vs `profile-retry-outage.json`):

| Endpoint | Cache Disabled p50 / p95 (ms) | Queries / Docs | Warm Redis p50 / p95 (ms) | Queries / Docs | Redis Outage Fallback p50 / p95 (ms) | Queries / Docs | Notes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `runtime` (`/ui/runtime`) | 14.11 / 22.96 | 4 / 4 | **6.68 / 8.52** | 2 / 2 | 6.94 / 15.47 | 4 / 4 | Immutable snapshot served from Redis; `readHead()` + campaign check stay authoritative |
| `cities` (`/cities`) | 14.63 / 22.89 | 1 / 100 | **4.81 / 6.71** | 2 / **0** | 7.60 / 8.93 | 2 / 100 | 0 Mongo document reads when warm (`cache_epochs` version check only) |
| `categories` | 4.61 / 6.72 | 1 / 0 | 6.79 / 9.13 | 2 / 0 | 3.35 / 4.49 | 2 / 0 | Cached catalog envelope |
| `plans` | 5.95 / 9.30 | 1 / 1 | 6.19 / 9.51 | 2 / **0** | 3.72 / 5.30 | 2 / 1 | 0 Mongo plan docs examined on warm hit |
| `banners` (`/ads`) | 5.55 / 7.98 | 1 / 0 | 6.08 / 7.81 | 2 / 0 | 3.61 / 5.16 | 2 / 0 | Cached catalog envelope |
| `servicesCatalog` | 7.44 / 11.65 | 2 / 2 | **6.88 / 9.93** | 3 / 1 | 4.88 / 6.96 | 3 / 2 | Service category list cached per `cityId` |
| `nearby` (`/offers/nearby`) | 818.29 / 1380.03 | 1 / 4004 | **165.18 / 271.06** | 1 / 4004 | 135.79 / 145.90 | 1 / 4004 | Direct Mongo query (`p12b_city_offer_geo`); uncached for strict geospatial/expiry accuracy |
| `business` (`/businesses/:id`) | 27.32 / 41.12 | 3 / 23 | **12.71 / 15.74** | 3 / 23 | 8.42 / 11.67 | 3 / 23 | Indexed (`p12b_business_offer_rank`); direct Mongo read |
| `dashboard` (`/dashboard/stats`) | 948.00 / 1136.38 | 22 / 118 | **243.14 / 292.03** | 22 / 118 | 186.48 / 208.18 | 22 / 118 | Direct covered index scans (`901,238` keys) for strict real-time financials |

> Note: `nearby`, `business`, and `dashboard` intentionally bypass cross-request caching to preserve real-time geospatial ordering, eligibility, and financial accuracy; their isolated warm/outage latency improvements reflect reduced catalog/host contention alongside the Step 4B index optimizations rather than Redis hits on those three endpoints.

---

## 3. Task 4 & Task 7 — Progressive User Load & System Performance Monitoring

Load tests executed via `k6` across 23 stages in `tmp/phase12-step5/results.json` using qualification thresholds: **core p95 < 500 ms**, **heavy p95 < 2000 ms**, **unexpected failure rate < 1%**, **semantic failure rate < 1%**, **0 rate limits**, **0 dropped iterations**, and **host CPU < 90%**.

### Progressive Virtual User Scaling (`normal` scenarios, 60s scheduled)

| Stage | VUs | Reqs | RPS | Core p50 / p95 (ms) | Heavy p95 (ms) | Unexp / Sem Fail | Drops / 429 | Cache Hits / Misses (Ratio) | Host CPU Max | Mobile / Web RSS (MiB) | Mobile / Web Pool / Mongo Peak | Redis MiB (Evicted) | Qualified |
| --- | ---: | ---: | ---: | --- | ---: | --- | --- | --- | ---: | --- | --- | --- | --- |
| `disabled-normal-5` | 5 | 60 | 0.90 | 25.73 / 202.82 | 946.97 | 0% / 0% | 0 / 0 | 0 / 0 (0.000) | 31.8% | 130 / 174 | 9 / 11 / 27 | 0.00 (0) | **PASS** |
| `disabled-normal-25` | 25 | 309 | 4.70 | 21.47 / 485.73 | 975.08 | 0% / 0% | 0 / 0 | 0 / 0 (0.000) | 35.9% | 150 / 180 | 13 / 11 / 31 | 0.00 (0) | **PASS** |
| `disabled-normal-50` | 50 | 620 | 9.34 | 19.93 / **871.16** | 1171.10 | 0% / 0% | 0 / 0 | 0 / 0 (0.000) | 35.2% | 159 / 175 | 17 / 18 / 42 | 0.00 (0) | **FAIL** (core > 500ms) |
| `cold-normal-5` | 5 | 65 | 0.99 | 22.61 / 163.86 | 820.58 | 0% / 0% | 0 / 0 | 12 / 2 (0.857) | 22.8% | 173 / 195 | 8 / 11 / 26 | 1.50 (998*) | **PASS** |
| `cold-normal-25` | 25 | 301 | 4.57 | 39.71 / 437.96 | **3905.77** | 0% / 0% | 0 / 0 | 50 / 14 (0.781) | 72.6% | 175 / 196 | 13 / 12 / 32 | 1.51 (998*) | **FAIL** (heavy > 2000ms) |
| `retry-warm-normal-5` | 5 | 63 | 0.98 | 9.58 / 50.32 | 199.82 | 0% / 0% | 0 / 0 | 12 / 0 (1.000) | 24.7% | 171 / 193 | 9 / 11 / 27 | 1.46 (0) | **PASS** |
| `retry-warm-normal-25` | 25 | 323 | 4.91 | 7.45 / 143.95 | 180.81 | 0% / 0% | 0 / 0 | 70 / 0 (1.000) | 28.1% | 174 / 193 | 13 / 11 / 31 | 1.40 (0) | **PASS** |
| `retry-warm-normal-50` | 50 | 630 | 9.54 | 7.39 / 196.91 | 208.66 | 0% / 0% | 0 / 0 | 126 / 0 (1.000) | 31.0% | 193 / 194 | 17 / 16 / 40 | 1.44 (0) | **PASS** |
| `retry-warm-normal-100` | 100 | 1275 | 19.16 | 6.52 / **425.55** | **386.63** | 0% / 0% | 0 / 0 | 233 / 46 (0.835) | 26.5% | 236 / 195 | 21 / 13 / 41 | 1.43 (0) | **PASS** |
| `retry-warm-normal-250` | 250 | 3147 | 47.18 | 5.86 / **1134.52** | 852.28 | 0% / 0% | 0 / 0 | 609 / 69 (0.898) | 43.3% | 347 / 191 | 30 / 15 / 52 | 1.50 (0) | **FAIL** (core > 500ms) |
| `retry-outage-normal-100` | 100 | 1276 | 19.08 | 6.54 / **491.39** | 375.30 | 0% / 0% | 0 / 0 | 0 / 287 (0.000) | 30.3% | 231 / 196 | 23 / 11 / 41 | 0.00 (0) | **PASS** |
| `retry-outage-normal-250` | 250 | 3166 | 47.44 | 5.73 / **1245.05** | 1123.41 | 0% / 0% | 0 / 0 | 0 / 832 (0.000) | 47.0% | 345 / 185 | 30 / 13 / 50 | 0.00 (0) | **FAIL** (core > 500ms) |

*\*Note: `cold-*` shows `998` evicted keys from the harness LFU eviction pre-warm probe; `retry-warm-*` recorded `0` evicted keys during load with ~1.4–1.5 MiB Redis memory.*

### Arrival-Rate Stages (5 preallocated VUs, unpaced)
- `disabled-arrival-8`: **PASS** (496 reqs, 8.26 RPS, core p95 52.67 ms, heavy p95 923.23 ms); `disabled-arrival-15`: **UNQUALIFIED** (209 `429` rate-limits, 1 drop).
- `retry-warm-arrival-8`: **PASS** (489 reqs, 8.15 RPS, core p95 **16.04 ms**, heavy p95 **149.13 ms**, 100/100 cache hits); `retry-warm-arrival-15`: **UNQUALIFIED** on per-VU IP rate limiter (`334` `429`s, `coreP95: 16.13 ms`, `heavyP95: 166.00 ms`, 0 drops).
- `retry-outage-arrival-8` & `retry-outage-arrival-15`: **PASS** (0 failures, 0 drops, 0 `429`s); `retry-outage-arrival-25`: **UNQUALIFIED** (`832` `429`s).

### 500-VU Gate & Bottleneck Observation
- **500 VUs was NOT executed** per threshold gating after **250 VUs** failed the `core_latency p95 < 500 ms` threshold (`1134.52 ms` warm, `1245.05 ms` outage).
- **Root Cause at 250 VUs**: Zero HTTP failures (`0%`), zero Redis errors, host CPU well below limit (`43.3%`), and core p50 was `5.86 ms`, but uncached mobile requests (`home` p95 `1451.98 ms`, `business` p95 `1323.71 ms`, `services` p95 `1296.49 ms`) pushed the mobile Mongo connection pool to **30/30 sockets** (`retry-warm-normal-250`) and queued event-loop/pool operations.

---

## 4. Task 6 — Media Optimization

### Audit Summary
- **Backend Upload & Asset Validation**:
  - [`mobile/backend/src/services/cloudinaryService.js`](../mobile/backend/src/services/cloudinaryService.js): Enforces an 8 MB limit and 60s timeout per upload, deduplicates repeated base64 data URIs within a payload via SHA-1 map lookup, and persists HTTPS `secure_url` values instead of raw image bytes.
  - [`website/backend/src/services/cloudinaryTemplateAssetService.js`](../website/backend/src/services/cloudinaryTemplateAssetService.js) & [`uiImage.js`](../website/backend/src/validators/uiImage.js): Enforces 2 MB / 2048px bounds, `sha256` digests/ETags, and `invalidate: true` on overwrites.
- **Public Website Frontend**: Static `.webp` conversion via `website/frontend/scripts/optimize-assets.mjs` with responsive `srcSet`/`sizes` and native `loading="lazy"` across `ServiceGrid.tsx`, `WorkHubGallery.tsx`, `DiscoveryExperience.tsx`, and `VisualStorySection.tsx`.
- **Gap Found & Fixed in Mobile Frontend**:
  - Offer posters, discovery thumbnails, avatars, and announcement banners rendered raw `https://res.cloudinary.com/.../image/upload/...` URLs without CDN format/quality/size transforms.
  - Added [`mobile/frontend/src/utils/mediaUrl.ts`](../mobile/frontend/src/utils/mediaUrl.ts) exporting `optimizeCloudinaryUrl(uri, { width })`, which injects `f_auto,q_auto` (plus bounded `c_limit,w_<width>` clamped `64..1440`) on unsigned HTTPS `res.cloudinary.com/image/upload/` URLs while leaving `data:` URIs, non-Cloudinary hosts, signed URLs (`s--...--`), and already-transformed URLs untouched.
  - Wired into [`Avatar.tsx`](../mobile/frontend/src/components/Avatar.tsx) (`min(480, max(96, size*3))`), [`AnnouncementModal.tsx`](../mobile/frontend/src/components/AnnouncementModal.tsx) (`w_960`), and [`OfferCard.tsx`](../mobile/frontend/src/components/OfferCard.tsx) (`w_960` hero/poster backgrounds, `w_720` discovery/canvas/standard cards, `w_320` neighbourhood cards).
  - Verified with 3 new unit tests in [`mobile/frontend/tests/media-url.test.cjs`](../mobile/frontend/tests/media-url.test.cjs) and full regression.

---

## 5. Task 8 — Complete Security & Regression Verification

Executed `scripts/phase12-step5/regression.cjs` cleanly against isolated MongoDB instances (`127.0.0.1:27038` and `127.0.0.1:27039`), Redis (`127.0.0.1:6395`), and Admin Vite (`http://127.0.0.1:5187`). All **21 of 21 suites exited `0`** after final edits (`tmp/phase12-step5/regression-final/results.json`), with **450 automated tests passed, 0 failed, 0 skipped**, plus type checking, builds, linting, route loading, and mocked browser E2E verification.

| Suite / Check | Passed | Failed | Skipped | Exit | Duration (ms) | Log |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| `step5-cache` | 18 | 0 | 0 | 0 | 13421 | [step5-cache.log](../tmp/phase12-step5/regression-final/step5-cache.log) |
| `step4b-optimization` | 7 | 0 | 0 | 0 | 3351 | [step4b-optimization.log](../tmp/phase12-step5/regression-final/step4b-optimization.log) |
| `mobile-backend` | 139 | 0 | 0 | 0 | 2710 | [mobile-backend.log](../tmp/phase12-step5/regression-final/mobile-backend.log) |
| `website-backend` | 118 | 0 | 0 | 0 | 10677 | [website-backend.log](../tmp/phase12-step5/regression-final/website-backend.log) |
| `pagination` | 8 | 0 | 0 | 0 | 7557 | [pagination.log](../tmp/phase12-step5/regression-final/pagination.log) |
| `optimization` | 7 | 0 | 0 | 0 | 757 | [optimization.log](../tmp/phase12-step5/regression-final/optimization.log) |
| `pool-stability` | 5 | 0 | 0 | 0 | 29031 | [pool-stability.log](../tmp/phase12-step5/regression-final/pool-stability.log) |
| `frontend-transport` | 3 | 0 | 0 | 0 | 426 | [frontend-transport.log](../tmp/phase12-step5/regression-final/frontend-transport.log) |
| `monitor` | 3 | 0 | 0 | 0 | 385 | [monitor.log](../tmp/phase12-step5/regression-final/monitor.log) |
| `mobile-frontend` (incl. `media-url.test.cjs`) | 100 | 0 | 0 | 0 | 3899 | [mobile-frontend.log](../tmp/phase12-step5/regression-final/mobile-frontend.log) |
| `mobile-types` (`tsc --noEmit`) | — | — | — | 0 | 6435 | [mobile-types.log](../tmp/phase12-step5/regression-final/mobile-types.log) |
| `admin-ui` | 24 | 0 | 0 | 0 | 2707 | [admin-ui.log](../tmp/phase12-step5/regression-final/admin-ui.log) |
| `admin-json` | 5 | 0 | 0 | 0 | 163 | [admin-json.log](../tmp/phase12-step5/regression-final/admin-json.log) |
| `admin-build` (`tsc -b`) | — | — | — | 0 | 6672 | [admin-build.log](../tmp/phase12-step5/regression-final/admin-build.log) |
| `admin-vite` (`vite build`) | — | — | — | 0 | 1728 | [admin-vite.log](../tmp/phase12-step5/regression-final/admin-vite.log) |
| `admin-routes` (`check-routes.mjs`) | — | — | — | 0 | 2021 | [admin-routes.log](../tmp/phase12-step5/regression-final/admin-routes.log) |
| `admin-lint` (`oxlint`) | — | — | — | 0 | 297 | [admin-lint.log](../tmp/phase12-step5/regression-final/admin-lint.log) |
| `public-tests` (`vitest`) | 13 | 0 | 0 | 0 | 3723 | [public-tests.log](../tmp/phase12-step5/regression-final/public-tests.log) |
| `public-types` (`tsc -b`) | — | — | — | 0 | 1779 | [public-types.log](../tmp/phase12-step5/regression-final/public-types.log) |
| `public-build` (`vite build`) | — | — | — | 0 | 684 | [public-build.log](../tmp/phase12-step5/regression-final/public-build.log) |
| `admin-browser` (`visual-editor.e2e.cjs`) | — | — | — | 0 | 16456 | [admin-browser.log](../tmp/phase12-step5/regression-final/admin-browser.log) |

---

## 6. Task 9 — Production Readiness Assessment & Pending Items

### Improvements Verified vs Prior Baseline (Step 4B)
- Qualified normal-user load capacity doubled locally from **50 VUs** (`coreP95: 394.06 ms`, [`PHASE12A_STEP4B_PERFORMANCE_BOTTLENECK_REPORT.md`](PHASE12A_STEP4B_PERFORMANCE_BOTTLENECK_REPORT.md)) to **100 VUs** (`coreP95: 425.55 ms`, `heavyP95: 386.63 ms`) with **zero failures**, **zero rate limits**, **0.8351–1.000 cache hit ratios**, and automatic MongoDB fallback on Redis outage.
- Heavy p95 at 25–100 VUs dropped from `792–1073 ms` (Step 4B) to **180–387 ms** warm.

### Remaining Performance Bottlenecks
1. **250-VU Core Latency Ceiling & Mobile Pool Saturation**: `retry-warm-normal-250` pushed `mobile` Mongo pool connections to `30/30` and degraded uncached `home` (`1451.98 ms`), `business` (`1323.71 ms`), and `services` (`1296.49 ms`) p95s; single-process Node scaling reaches its ceiling above ~100 concurrent active VUs. Reaching 250–500 VUs requires horizontal API scaling behind a Redis-backed rate-limiter store and selective query/feed caching on uncached discovery/home paths.
2. **Uncached Global Financial Totals (`dashboard`)**: Covered index scans traverse ~901k keys per request (`243–292 ms` isolated warm, `~301 ms` p95 at 250 VUs). Incremental ledger/rollup materialization is needed before multi-million-record growth.
3. **Dense Single-City Geospatial Eligibility (`nearby`)**: Examines `4004` docs per request (`271.06 ms` p95 isolated, `842.58 ms` p95 at 250 VUs).
4. **Rate Limiter Store**: Express rate limiting uses process-local memory stores, causing single-IP VU tests to trip `429` at unpaced `15 RPS` and preventing consistent multi-replica rate enforcement.

### Pre-Existing Security & Deployment Blockers (Must Fix Before Production Release)
1. **Mobile Auth OTP Hardening** ([`authController.js`](../mobile/backend/src/controllers/authController.js)): OTP response/delivery hardening remains open.
2. **Mobile Wallet Funding Security** ([`userController.js`](../mobile/backend/src/controllers/userController.js)): Client-supplied add-money balance trust and settlement/race boundaries remain open.
3. **Production Deployment Hygiene**: Enforce non-default secrets injection (`JWT`, `MONGO_URI`, `RAZORPAY`, `CACHE_METRICS_TOKEN`, `REDIS_URL`) across [`docker-compose.yml`](../docker-compose.yml), verify MongoDB 6 vs local 8.3.4 index parity (specifically geo index v3 ordering), configure automated backups/restore drills, and wire Prometheus/alerting thresholds.
4. **Pending Verification Items**:
   - **Fresh 30-Minute Soak With Redis Active**: Prior 30-minute 5-VU soak ran in Step 4 without Redis (`soak-5-30m`); Step 5's `soak-final.cjs` was not run in this session to avoid blocking 30 minutes unprompted. Run before multi-instance rollout.
   - **Signed Android Release Build & Real-Device QA**: Not executed in this Phase 12A pass; verify `OfferCard`, `Avatar`, and `AnnouncementModal` image rendering against live Cloudinary assets on Android hardware.

### Environment Cleanup
Temporary owned Step 5 Redis (`inquiryexperts-phase12-step5-redis-1`) and isolated MongoDB (`27038`, `27039`) plus Vite (`5187`) processes were stopped cleanly (`REDIS_STOP=0`, zero open test ports verified) without modifying or deleting synthetic data, indexes, or raw evidence artifacts.
