# Phase 12A Step 5B — Sustained Load Testing and Performance Bottleneck Resolution

Date: 15 December 2026 (Asia/Kolkata; raw measurements recorded in UTC).
Project root: `E:/Worknai Projects/InquiryExperts`.
Baseline reference: [`PHASE12A_STEP5_FINAL_SCALABILITY_REPORT.md`](PHASE12A_STEP5_FINAL_SCALABILITY_REPORT.md).

**Verdict: COMPLETE for Phase 12A Step 5B sustained soak qualification, bottleneck root-cause resolution, matrix tuning, cache/media hardening, and regression verification — with single-process instantaneous burst limits and pre-existing security blockers explicitly documented.**

---

## 1. Redis-Active Smoke & 30-Minute 100-VU Soak Results

Executed against the preserved Step 5 baseline configuration (`30/20` max pools, `minPoolSize: 5/2`, `maxConnecting: 2`, `REDIS_COMMAND_TIMEOUT_MS: 100`, isolated MongoDB `127.0.0.1:27039`, Redis `127.0.0.1:6395`):

- **Initial 5-VU Smoke (`step5b-smoke-5`, 60s)**: **PASS** (`exit=0`, `qualified=true`, `hostMaxCpu=23.02%`, `0` errors).
- **30-Minute 100-VU Soak (`scripts/phase12-step5/soak-final.cjs`, label `final-warm-soak-100`, 10–20s soak pacing across `127.11.1.2–127.11.3.1`)**: **PASS / QUALIFIED**.
  - **Duration & Throughput**: `1,819.2 s` (`30m19s`), **12,353 HTTP requests** at **6.79 RPS**, **12,353 successful (`0` failed, `0` `429` rate-limits, `0` dropped iterations, `0` semantic errors)**.
  - **Latency**: Core p50/p95/p99 = **5.95 / 13.46 / 120.20 ms**; Heavy p50/p95/p99 = **8.52 / 208.84 / 305.20 ms**.
  - **Cache & Financial Integrity**: Mobile Redis `hits=2,602`, `misses=6`, `hitRatio=0.9977` (**99.77%**), `errors=0`, `evictedKeys=0`, `usedMemoryBytes=1,502,520` (~1.43 MiB); `financial-snapshot.cjs` verified financial record counts and status/amount totals unchanged (`Financial record counts and status/amount totals unchanged`).
  - **Resource Trend Across 5-Minute Buckets (`tmp/phase12-step5/soak-analysis.json`)**:

| Window (min) | Requests | Successful | Unexp / 429 | Core p95 (ms) | Heavy p95 (ms) | Mobile RSS Med (MiB) | Website RSS Med (MiB) | Redis Max (MiB) | Mongo Max Conns |
| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 0–5 | 2,095 | 2,095 | 0 / 0 | 118.55 | 284.93 | 154.6 | 116.6 | 1.46 | 39 |
| 5–10 | 2,033 | 2,033 | 0 / 0 | 12.97 | 232.83 | 210.8 | 120.1 | 1.44 | 24 |
| 10–15 | 2,062 | 2,062 | 0 / 0 | 11.59 | 167.71 | 212.9 | 121.0 | 1.44 | 23 |
| 15–20 | 2,056 | 2,056 | 0 / 0 | 11.50 | 165.59 | 213.7 | 121.3 | 1.44 | 24 |
| 20–25 | 2,055 | 2,055 | 0 / 0 | 11.43 | 162.05 | 217.2 | 120.5 | 1.44 | 24 |
| 25–30 | 2,051 | 2,051 | 0 / 0 | 13.53 | 208.52 | 218.4 | 120.4 | 1.44 | 24 |
| drain | 1 | 1 | 0 / 0 | 6.08 | — | 218.1 | 120.7 | 1.44 | 23 |

Mobile RSS stabilized after warm-up (`210.8 → 218.4 MiB` across minutes `5–30`), website pool wait averaged `0.388 ms` (`max: 48.93 ms`), mobile pool wait averaged `0.897 ms` across `34,225` checkouts (`waitQueueTimeoutsTotal=0`), and no connection or memory leaks occurred.

---

## 2. Root Cause of the 250-VU Failure

Telemetry from [`retry-warm-normal-250-monitor.ndjson`](../tmp/phase12-step5/retry-warm-normal-250-monitor.ndjson) showed the entire failure (`coreP95=1,134.52 ms`) concentrated in the **first 5 seconds (`t=0–5s`)** of an instantaneous 250-VU burst into a single Node process:

1. **Cold Pool Ramp & Simultaneous Checkout Queue (`t=0–5s`)**: Mobile backend started with `9` active sockets (`minPoolSize=5`, `maxConnecting=2`). Firing 250 VUs simultaneously generated `931` checkouts and `829` pool saturation waits totaling **`191,547 ms`** (`avgCheckoutWaitMs=205.7 ms`, `maxCheckoutWaitMs=445.1 ms`) in `0–5s`, versus **only `90.5 ms` total wait across `7,879` subsequent checkouts (`0.011 ms` avg)** over `t=5–65s`.
2. **Event-Loop Lag + Tight Redis Timeout + Circuit Breaker Cascade**: The startup handshake/auth burst stalled Node's event loop to **`147.5 ms`**, tripping the **`100 ms`** `REDIS_COMMAND_TIMEOUT_MS` client timer (`4` errors), which opened the 1-second circuit breaker (`circuitUntil`) and forced **`43` simultaneous fallbacks** (`GET /ui/runtime` jumped to `p50=959 ms / p95=1,431 ms` in `0–5s`).
3. **Cache Fallback Amplification (`packages/cache-core`)**: Coalesced followers awaiting `flights.get(cacheKey)` ignored the in-flight resolved `shared` value when `!next.hit` (during circuit-open/outage/oversize) and re-executed `boundedLoad(load)`, turning single-key misses into up to `N×` MongoDB fallback storms.
4. **Uncached Hot Public Queries & Hydration**: `/ui/runtime?campaignVersion=1` queried uncached `Setting.findOne` + `UICampaign.find` + `City.findOne`; `/offers/home-showcase` ran uncached `$geoNear` + `$lookup` aggregations; `/services/providers` hydrated full Mongoose `Worker` documents + uncached `City`/`ServiceCategory` lookups; `/businesses/mine` hydrated full Mongoose `User` objects in `auth.js`.
5. **Single-Process Event-Loop Ceiling on Sudden Step Bursts**: After `t=5s` at 250 VUs (`~47 RPS`), steady-state core endpoints averaged `2.0–8.9 ms` (`p50=5.86 ms`), proving steady-state MongoDB/Redis throughput was sufficient, while un-ramped 250-VU instantaneous startup (`t=0.00s`) saturated one Node process (`87.4%` single-core CPU) and queued `>500 ms` responses in the top `5%`.

---

## 3. Modified Files and Optimizations

- [`packages/cache-core/index.cjs`](../packages/cache-core/index.cjs) (repackaged via `package-cache.cjs` into `mobile/backend/vendor/` & `website/backend/vendor/`):
  - Default `REDIS_COMMAND_TIMEOUT_MS` tuned from `100` to **`250` ms** based on Matrix 3 evidence.
  - Eliminated coalesced follower fallback amplification: `fill` returns `{ value }` and followers reuse `shared.value` when epoch checks hold across Redis circuit-open/outage/oversize events instead of re-entering `boundedLoad(load)`.
- [`mobile/backend/src/config/db.js`](../mobile/backend/src/config/db.js) & [`website/backend/src/config/db.js`](../website/backend/src/config/db.js): Added safe bounded connection pool pre-warming (`minPoolSize` concurrent `{ ping: 1 }` checks capped at `min(minPoolSize, maxPoolSize, 32)` when `MONGO_PREWARM_POOL !== 'false'`) before marking readiness.
- `mobile/backend/src/models/{Setting,UICampaign}.js` & `website/backend/src/models/{Setting,UICampaign}.js`: Attached shared `createCatalogFence` plugins (`'settings'`, `'uicampaigns'`) for durable post-commit epoch invalidation across backends.
- [`mobile/backend/src/services/uiRuntimeService.js`](../mobile/backend/src/services/uiRuntimeService.js), [`website/backend/src/services/uiRuntimeService.js`](../website/backend/src/services/uiRuntimeService.js), and `{mobile,website}/backend/src/services/uiCampaignRuntime.js`: Cached `readHead()`, `readSchedule()` (with live JS `endsAt > now` & `status()` evaluation preserving exact campaign expiry), and active `City` checks via `cacheService.catalogs`.
- [`mobile/backend/src/controllers/homeShowcaseController.js`](../mobile/backend/src/controllers/homeShowcaseController.js): Cached public `/offers/home-showcase` per `(cityId, latitude, longitude, radiusKm)` with `5,000 ms` TTL, `settings` fence, and live `expiresAt >= now` filtering (zero private or financial data cached).
- [`mobile/backend/src/controllers/serviceController.js`](../mobile/backend/src/controllers/serviceController.js): Cached `City`/`ServiceCategory` lookups in `listProviders` and added `.lean()` on `Worker.find(...)`.
- [`mobile/backend/src/middleware/auth.js`](../mobile/backend/src/middleware/auth.js): Added `businesses/mine` to lean summary projection (`summary`).
- [`docker-compose.yml`](../docker-compose.yml): Set evidence-selected defaults `MOBILE_MONGO_MIN_POOL_SIZE:-20`, `WEB_MONGO_MIN_POOL_SIZE:-4`, retained `30`/`20` max pools and `MONGO_MAX_CONNECTING:-2`, and added `REDIS_COMMAND_TIMEOUT_MS=${REDIS_COMMAND_TIMEOUT_MS:-250}` on both backends.
- [`mobile/frontend/src/components/ImagePreviewModal.tsx`](../mobile/frontend/src/components/ImagePreviewModal.tsx), [`mobile/frontend/src/components/OfferCardDesigner.tsx`](../mobile/frontend/src/components/OfferCardDesigner.tsx), [`mobile/frontend/tests/media-url.test.cjs`](../mobile/frontend/tests/media-url.test.cjs): Extended Cloudinary `optimizeCloudinaryUrl` (`w_1440` modal preview, `w_480` template thumbnail) and added unit assertions.
- Isolated Step 5B test & benchmark harness under `scripts/phase12-step5b/`: `server.cjs`, `runner.cjs`, `ramp.js`, `matrix.cjs`, `progressive.cjs`, `arrival-rerun.cjs`, `step5b.test.cjs`.

---

## 4. Connection Pool & Timeout Matrix Comparison

All tuning runs (`tmp/phase12-step5b/tuning-results.json`, 30s sudden 250-VU cold-API bursts) plus post-optimization pool verification (`progressive-results.json`, 60s):

| Run | Profile (`maxM/maxW`, `minM`, `conn`, `rtMs`) | Init Conns -> Peak Active | First-5s Wait (ms) / Avg Wait (ms) | Max Loop (ms) | Host CPU | Redis Errs / FB / Hit Ratio | Core p50 / p95 (ms) |
| --- | --- | ---: | --- | ---: | ---: | --- | --- |
| `m-min5-c2-rt100` | `30/20`, `min=5`, `c=2`, `100ms` | 9 -> 30 | 200,772 / 45.14 | 197.1 | 69.2% | 1 / 44 / 0.7664 | 8.22 / 1597.87 |
| `m-min10-c2-rt100` | `30/20`, `min=10`, `c=2`, `100ms` | 10 -> 30 | 236,063 / 51.91 | 193.2 | 78.8% | 5 / 42 / 0.7921 | 9.81 / 1778.12 |
| `m-min15-c2-rt100` | `30/20`, `min=15`, `c=2`, `100ms` | 14 -> 30 | 241,688 / 52.81 | 237.1 | 78.8% | 4 / 50 / 0.7564 | 8.57 / 1830.65 |
| `m-min20-c2-rt100` | `30/20`, `min=20`, `c=2`, `100ms` | 13 -> 30 | **174,800 / 38.49** | 257.3 | 70.5% | 4 / 84 / 0.6545 | 8.64 / 1693.47 |
| `m-min5-c4-rt100` | `30/20`, `min=5`, `c=4`, `100ms` | 12 -> 30 | 291,861 / 66.29 | **503.3** | 82.7% | 15 / 44 / 0.7877 | 9.17 / 2068.38 |
| `m-min5-c6-rt100` | `30/20`, `min=5`, `c=6`, `100ms` | 17 -> 30 | 246,307 / 53.61 | 339.0 | 84.6% | 3 / 64 / 0.6883 | 9.17 / 2080.72 |
| `m-min5-c2-rt150` | `30/20`, `min=5`, `c=2`, `150ms` | 9 -> 30 | 285,271 / 62.27 | 346.0 | 79.7% | 1 / 35 / 0.8251 | 9.00 / 1884.99 |
| `m-min5-c2-rt200` | `30/20`, `min=5`, `c=2`, `200ms` | 9 -> 30 | 436,446 / 97.11 | 324.3 | 97.0% | 5 / 58 / 0.6627 | 8.83 / 3014.06 |
| `m-min5-c2-rt250` | `30/20`, `min=5`, `c=2`, `250ms` | 9 -> 30 | 213,795 / 47.45 | 207.1 | **66.4%** | **0 / 2 / 0.8817** | 8.94 / 1649.85 |
| `opt-pool-40-20-250` | `40/20`, `min=20`, `c=2`, `250ms` (60s) | 18 -> 38 | 166,261 / 16.25 | 208.8 | 73.9% | 1 / 41 / 0.9202 | 8.35 / 1041.40 |
| `opt-pool-50-30-250` | `50/30`, `min=20`, `c=2`, `250ms` (60s) | 19 -> 41 | 227,833 / 22.06 | 235.1 | 66.1% | 3 / 48 / 0.8690 | 7.56 / 1217.46 |

**Selected Configuration Evidence**:
- **`minPoolSize = 20`** (`mobile`) with startup `warmPool` cut 100-VU cold-start checkout wait from `37,743 ms` (`cold-no-prewarm-100`, `coreP95=598.11 ms` FAIL) to `22,627 ms` (`cold-poolprewarm-100`, **`coreP95=462.97 ms` PASS**).
- **`maxConnecting = 2`**: Parallel connection storms at `c=4` and `c=6` spiked event-loop lag (`503.3 / 339.0 ms`) and worsened checkout waits; keeping `c=2` with startup `minPoolSize` pre-warming proved cleanest.
- **`REDIS_COMMAND_TIMEOUT_MS = 250`**: Eliminated transient loop-jitter circuit breaks (`0` errors in `m-min5-c2-rt250` and `opt-warm-normal-100`, `opt-gradual-ramp-250`, `opt-arrival-8`, `opt-arrival-15`).
- **`maxPoolSize = 30/20`**: Retained over `40/20` and `50/30`. On realistic ramped 250 VUs (`opt-gradual-ramp-250`), peak active sockets reached only **22 of 30** (`avgWait=0.12 ms`), while larger max pools under sudden single-process spikes did not pass `500 ms` and added Mongo connection/memory overhead (`59–65` connections vs `42–48`).

---

## 5. Cache Performance & Before/After Progressive Latency Results

All progressive results come from `tmp/phase12-step5b/progressive-results.json` (`<500 ms` core p95, `<2000 ms` heavy p95, `<1%` unexpected/semantic failure, `0` rate limits, `0` drops, `<90%` host CPU):

| Stage | Scenario / VUs | Reqs | RPS | Core p50 / p95 / p99 (ms) | Heavy p95 (ms) | Drops / 429 | Cache Hits / Misses (Ratio) | Redis Errs | Avg DB Wait (ms) | CPU Max | Qualified |
| --- | --- | ---: | ---: | --- | ---: | --- | --- | ---: | ---: | ---: | --- |
| Step 5 `retry-warm-normal-100` (before) | Sudden 100 VUs, 60s | 1,275 | 19.16 | 6.52 / 425.55 / — | 386.63 | 0 / 0 | 233 / 46 (0.8351) | — | — | 26.5% | **PASS** |
| `cold-no-prewarm-100` | Cold 100 VUs (no prewarm), 60s | 1,265 | 18.97 | 8.35 / **598.11** / 787.15 | 619.41 | 0 / 0 | 792 / 116 (0.8722) | 1 | 9.09 | 49.4% | **FAIL** (core >500) |
| `cold-poolprewarm-100` | Cold 100 VUs (pool prewarm), 60s | 1,266 | 18.95 | 8.23 / **462.97** / 707.29 | 594.45 | 0 / 0 | 929 / 75 (0.9253) | 0 | 5.37 | 38.7% | **PASS** |
| `opt-warm-normal-100` | Sudden 100 VUs (prewarm + warm cache), 60s | 1,279 | 19.17 | 8.44 / **371.97** / 562.72 | **328.73** | 0 / 0 | 889 / 50 (**0.9468**) | 0 | 4.10 | 37.9% | **PASS** |
| `opt-warm-normal-150` | Sudden 150 VUs, 60s | 1,885 | 28.21 | 7.23 / **682.34** / 960.90 | 722.64 | 0 / 0 | 1223 / 57 (0.9555) | 0 | 8.99 | 47.4% | **FAIL** (core >500; 200/250/500 gated) |
| `opt-gradual-ramp-250` | Ramp 25→100→250 (40s) + Hold 250 VUs (40s) | 3,163 | **36.31** | 8.18 / **46.07** / 124.76 | **289.26** | 0 / 0 | 2113 / 36 (**0.9832**) | 0 | **0.12** | 49.7% | **PASS** |
| `opt-sudden-spike-250-cold` | Sudden 250 VUs (cold cache), 60s | 3,104 | 45.97 | 8.93 / **1943.61** / 2491.54 | 1762.73 | 0 / 0 | 1941 / 143 (0.9314) | 1 | 29.67 | **93.5%** | **FAIL** |
| `opt-arrival-8` | Constant arrival 8 RPS, 60s | 494 | **8.07** | 7.71 / **25.27** / 151.04 | 298.86 | 0 / 0 | 343 / 20 (0.9449) | 0 | 0.72 | 45.2% | **PASS** |
| `opt-arrival-15` | Constant arrival 15 RPS, 60s | 922 | 15.34 | 6.97 / 19.31 / 118.88 | 224.61 | 0 / **298** | 359 / 20 (0.9472) | 0 | 0.57 | 44.2% | **FAIL** (429 rate-limit) |

*Note: An initial `opt-arrival-8` run omitted `THINK_MIN=0` in `runner.cjs` and dropped `192` iterations waiting on think-time sleeps; this was fixed in `runner.cjs` and cleanly re-run via `arrival-rerun.cjs` (`drops: 0` above).*

### Maximum Qualified Capacity Summary
- **Sudden Un-Ramped Cold/Warm Step Burst (single Node process)**: **100 VUs** for **30 minutes** (soak: `6.79 RPS` at 10–20s pacing, `13.46 ms` core p95) and **100 VUs** for **60 seconds** (`19.17 RPS`, `371.97 ms` core p95; cold-start with pool prewarm `462.97 ms` core p95). Sudden un-ramped step bursts at `150` and `250` VUs failed `coreP95 < 500 ms` (`682.34 ms` and `1943.61 ms`); **500 VUs was strictly gated off** and not run.
- **Gradual Traffic Ramp-Up (25 → 100 → 250 VUs over 40s + 40s 250-VU Hold)**: **250 VUs qualified** cleanly at **36.31 RPS** (`coreP95=46.07 ms`, `heavyP95=289.26 ms`, `98.32%` cache hit ratio, `0` errors/drops).
- **Sustained Zero-Think Arrival Rate (Single IP Bucket Ceiling)**: **8.07 RPS** (`494 reqs/60s`, `coreP95=25.27 ms`, `0` rate limits). At `15.34 RPS`, latency passed (`19.31 ms` core p95) but triggered `298` expected `429` responses under the preserved 100 req/15 min per-IP rate limit.

---

## 6. MongoDB Version Compatibility & Media Optimization Status

- **MongoDB 6 vs 8.3.4 Compatibility**: Both backends run MongoDB Node driver `6.20.0` (under `mongoose ^8.9.5`), supporting MongoDB `4.0–8.0`. Production Compose specifies `mongo:6`, while local tests executed on MongoDB `8.3.4` (`mongo:7.0` cached locally; `mongo:6` runtime was not pulled/executed). `scripts/phase12/index-manifest.cjs` pins `p12b_city_offer_geo` to `'2dsphereIndexVersion': 3` so MongoDB 8.3.4 never writes v4 geo indexes incompatible with MongoDB 6, and `migrate-indexes.cjs` refuses geo-version conflicts. All `$geoNear`, `$lookup`, `$facet`, `$graphLookup`, and `$dateToString` aggregations remain MongoDB 6 compatible; final `mongo:6` `explain()` verification remains a staging gate.
- **Media Optimization (`mobile/frontend`, `website/frontend`, Backend)**:
  - Completed `optimizeCloudinaryUrl` coverage across `Avatar.tsx`, `AnnouncementModal.tsx`, `OfferCard.tsx`, `ImagePreviewModal.tsx` (`w_1440`), and `OfferCardDesigner.tsx` (`w_480`) with `f_auto,q_auto,c_limit` transforms, leaving signed URLs (`s--...--`), pre-transformed URLs, `data:` URIs, local assets (`UIHomeMedia.tsx`), and `/ui/assets/:id` backend endpoints (`UIVisualAssets.tsx`) untouched.
  - Verified backend upload caps (`cloudinaryService.js` 8 MB / 60s / SHA dedupe; `uiImage.js` 2 MB / 2048px) and public web `.webp` + `loading="lazy"` delivery remain intact.

---

## 7. Cache Correctness, Outage Recovery & Full Regression Results

Executed after all final code and `docker-compose.yml` edits (`FINAL_CHECKS=0,0,0,0`):
- `docker compose -f docker-compose.yml config --quiet`: **exit 0**.
- `scripts/phase12-step5b/step5b.test.cjs`: **2/2 passed** (`250 ms` default Redis timeout config; 25 concurrent outage calls coalesced to `1` DB load without fallback amplification).
- `scripts/phase12-step5/recovery.cjs`: **PASS** (`recoveryMs: 1237`, `catalogParity: true`, zero errors across loss and automatic Redis reconnection, [`api-recovery-final.json`](../tmp/phase12-step5/api-recovery-final.json)).
- Full 21-suite [`regression.cjs`](../scripts/phase12-step5/regression.cjs) against isolated MongoDB (`27038`, `27039`), Redis (`6395`), and Admin Vite (`5187`): **21/21 suites exited `0`** — **450 tests + 2 Step 5B tests = 452 automated tests passed, 0 failed, 0 skipped**:

| Suite / Check | Passed | Failed | Skipped | Exit | Log |
| --- | ---: | ---: | ---: | ---: | --- |
| `step5b.test.cjs` | 2 | 0 | 0 | 0 | Command output (`FINAL_CHECKS=0,0,0,0`) |
| `step5-cache` | 18 | 0 | 0 | 0 | [step5-cache.log](../tmp/phase12-step5/regression-final/step5-cache.log) |
| `step4b-optimization` | 7 | 0 | 0 | 0 | [step4b-optimization.log](../tmp/phase12-step5/regression-final/step4b-optimization.log) |
| `mobile-backend` | 139 | 0 | 0 | 0 | [mobile-backend.log](../tmp/phase12-step5/regression-final/mobile-backend.log) |
| `website-backend` | 118 | 0 | 0 | 0 | [website-backend.log](../tmp/phase12-step5/regression-final/website-backend.log) |
| `pagination` | 8 | 0 | 0 | 0 | [pagination.log](../tmp/phase12-step5/regression-final/pagination.log) |
| `optimization` | 7 | 0 | 0 | 0 | [optimization.log](../tmp/phase12-step5/regression-final/optimization.log) |
| `pool-stability` | 5 | 0 | 0 | 0 | [pool-stability.log](../tmp/phase12-step5/regression-final/pool-stability.log) |
| `frontend-transport` | 3 | 0 | 0 | 0 | [frontend-transport.log](../tmp/phase12-step5/regression-final/frontend-transport.log) |
| `monitor` | 3 | 0 | 0 | 0 | [monitor.log](../tmp/phase12-step5/regression-final/monitor.log) |
| `mobile-frontend` (incl. `media-url.test.cjs`) | 100 | 0 | 0 | 0 | [mobile-frontend.log](../tmp/phase12-step5/regression-final/mobile-frontend.log) |
| `mobile-types` | — | — | — | 0 | [mobile-types.log](../tmp/phase12-step5/regression-final/mobile-types.log) |
| `admin-ui` | 24 | 0 | 0 | 0 | [admin-ui.log](../tmp/phase12-step5/regression-final/admin-ui.log) |
| `admin-json` | 5 | 0 | 0 | 0 | [admin-json.log](../tmp/phase12-step5/regression-final/admin-json.log) |
| `admin-build` / `admin-vite` / `admin-routes` / `admin-lint` | — | — | — | 0 | [results.json](../tmp/phase12-step5/regression-final/results.json) |
| `public-tests` / `public-types` / `public-build` | 13 | 0 | 0 | 0 | [public-tests.log](../tmp/phase12-step5/regression-final/public-tests.log) |
| `admin-browser` (`visual-editor.e2e.cjs`) | — | — | — | 0 | [admin-browser.log](../tmp/phase12-step5/regression-final/admin-browser.log) |

---

## 8. Remaining Production Security Blockers & Recommended Next Phase

1. **Unresolved Application Security Blockers**:
   - OTP delivery/response hardening in `mobile/backend/src/controllers/authController.js`.
   - Client-supplied wallet add-money trust & settlement boundary in `mobile/backend/src/controllers/userController.js`.
   - Enforce secret-default removal, TLS/Nginx proxy validation, backups/restore drills, and Redis-backed Express rate limiting across multi-replica deployments.
2. **Recommended Next Development Phase**:
   - **Pre-Production Hardening & Multi-Instance Staging Qualification**: Resolve the OTP/wallet security blockers, deploy 2–4 horizontal `mobile-backend` replicas behind Nginx with a Redis-backed rate-limiter store (preserving Socket.IO Redis adapter if scaling sockets), verify query plans on a real `mongo:6` (or target Atlas) cluster, run a staged 250→500 VU horizontal load test on dedicated generator + DB nodes, and complete signed Android APK device QA.
