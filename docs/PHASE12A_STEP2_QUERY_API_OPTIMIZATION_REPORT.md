# InquiryExperts – Phase 12A Step 2: Database Query and API Performance Optimization Report

**Date:** 2026-12-14  
**Scope:** Phase 12A Step 2 only (Database Query & API Performance Optimization across `mobile/backend`, `website/backend`, `mobile/frontend`, and `website/admin-frontend`)  
**Verdict:** **COMPLETE FOR STEP 2 SCOPE (LOCAL ISOLATED VERIFICATION); NOT PRODUCTION-READY DUE TO PRE-EXISTING SECURITY & DEPLOYMENT BLOCKERS**

---

## 1. Existing Performance Bottlenecks (Baseline Findings)

An isolated synthetic baseline benchmark (`scripts/phase12-step2/benchmark.cjs before` against 4 isolated loopback MongoDB 8.3 databases seeded by `scripts/phase12-step2/setup.cjs` with all Step 1B indexes applied) identified the following actual bottlenecks:

1. **N+1 Dependent-Count Queries in Admin City Listing (`/hyperlocal/cities`):**
   - `listCities` in `website/backend/src/controllers/hyperlocalController.js` executed 5 separate `countDocuments` calls per city inside `cities.map(...)`.
   - At `10` cities (`N=1,000` / `N=10,000`), query count was `35` / `33`; at `30` cities (`N=30,000`), `93` queries; at `100` cities (`N=100,000`), **`440` DB queries per single request** (`97.21 ms` p50, `157.55 ms` p99).
2. **Unbounded Graph Traversal in UI Release History (`/ui/releases`):**
   - `listReleases` in `website/backend/src/services/uiConfigService.js` walked release ancestry via an unconstrained pipeline across generations, executing **`22` queries** per request (`16.34 ms` p50 at `N=100,000`).
3. **Redundant Lookups in Dynamic UI Runtime (`/ui/runtime`):**
   - `getRuntime` in `website/backend/src/services/uiRuntimeService.js` (and its `mobile/backend` mirror) re-fetched the published `UIRelease` and its `UIRevision` snapshot when resolving an active campaign pointing to the same release already loaded for the base runtime, causing **`6` DB queries** per runtime call (`8.24 ms` p50 for `200`, `7.35 ms` p50 for `304`).
4. **Over-Fetched Payloads & Mongoose Document Hydration on Read Endpoints:**
   - Endpoints including `/offers/mine`, `/businesses/:id`, `/services/bookings`, `/payments/mine`, and `/users` (admin) returned full nested documents, internal moderation/audit fields (`analytics`, `verificationNote`, `moderationReason`, etc.), or heavyweight KYC/bank subfields, inflating uncompressed JSON payloads up to **`92,968` bytes** (`/services/bookings`), **`74,828` bytes** (`/users`), **`72,128` bytes** (`/offers/mine`), **`55,008` bytes** (`/payments/mine`), and **`53,630` bytes** (`/businesses/:id`) while hydrating full Mongoose Documents on read-only paths.
5. **Unbounded Mongoose Operation Timeouts & Missing Client Request Cancellation / Debounce:**
   - Database connections lacked `waitQueueTimeoutMS` / `serverSelectionTimeoutMS` / `socketTimeoutMS`, and read queries lacked a global `maxTimeMS` safeguard.
   - Mobile `AppContext.tsx` could issue overlapping `refreshBusinesses()` fetches, and frontend search/filter inputs lacked consistent debouncing (`useDebouncedValue`) and `AbortController` cancellation on filter change or unmount.
6. **Dashboard Stats Aggregation Tradeoff Observed & Reverted:**
   - Testing a single `$facet` rewrite in `website/backend/src/controllers/dashboardController.js` (`tmp/phase12-step2/rejected-dashboard-after.log` and pre-revert run) degraded `dashboard` at `N=100,000` from `417.55 ms` p50 to `630.68 ms` p50 because parallel single-collection indexed counts outperformed `$facet`. That change was explicitly reverted (`tmp/phase12-step2/restore-dashboard.patch`) to preserve the faster parallel `Promise.all` path (`413.14 ms` p50 post-revert).

> **Note on Baseline Profiler (`N=30,000`):** During the initial `before` run at `N=30,000`, `system.profile` missed entries for the final 4 cases (`dashboard`, `releaseHistory`, `runtime`, `runtime304`), logging `queries=0` even though wall-clock latency was recorded. Query counts for `N=1,000`, `N=10,000`, and `N=100,000` (before) and all 4 dataset sizes in the final `after` run were captured completely without missing profile records.

---

## 2. Modified Files and Reasons

### Mobile Backend (`mobile/backend`)
- `src/config/readTimeout.js` *(new)*: Configures global `mongoose.set('maxTimeMS', maxTimeMS)` bounded between `1000` and `60000` ms (default `15000` ms) to prevent runaway read queries and aggregations.
- `src/config/db.js`: Configures explicit MongoDB connection & socket timeouts (`autoIndex: false`, `serverSelectionTimeoutMS: 5000`, `connectTimeoutMS: 10000`, `socketTimeoutMS: 45000`, `waitQueueTimeoutMS: 5000`).
- `src/app.js` & `src/server.js`: Loads `readTimeout` on startup; configures Node HTTP `requestTimeout` (`120000` ms), `headersTimeout` (`15000` ms), and `keepAliveTimeout` (`5000` ms); retains single `compression()` middleware without duplicate compression layers.
- `src/middleware/errorHandler.js` & `src/middleware/auth.js`: Maps Mongo timeout (`code === 50`) and driver timeout/selection errors (`MongoServerSelection*`, `MongoNetwork*`, `MongoWaitQueueTimeout*`) to `503 DATABASE_UNAVAILABLE`, redacts `11000` duplicate values to key names only, and hides raw 500 internals outside `development`.
- `src/utils/readFields.js` *(new)*: Centralizes safe minimal `.select(...)` field projections (`OFFER`, `BUSINESS`, `PAYMENT`, `BOOKING`, etc.).
- `src/controllers/{offerController,businessController,commerceController,serviceController,adController,chatController,cityController,jobController,notificationController,offerTemplateController,settingController,templateStickerController,userController}.js`: Applies field projections, `.lean()`, bounded `catalog(...)`, cursor tie-breakers (`_id: -1`), and paginated `/businesses/:id` offers.
- `src/services/{categoryService,chatService,uiRuntimeService}.js`, `src/utils/{catalog,cursorPagination,historyPagination,pagination}.js`, `src/validators/{common,hyperlocal.validator,ui.validator}.js`, `src/scripts/migrateHyperlocalIndexes.js`: Consistent cursor bounds, read projections, runtime same-release snapshot reuse, and shared validators.
- `tests/{cursor-pagination,razorpay-payments,stabilization-bugs}.test.js`: Updated test expectations/coverage for cursor contracts and timeout error mapping.

### Website / Admin Backend (`website/backend`)
- `src/config/readTimeout.js` *(new)*, `src/config/db.js`, `src/app.js`, `src/server.js`, `src/middleware/errorHandler.js`: Mirrors `mobile/backend` global `maxTimeMS` (`15000` ms default), connection timeouts, HTTP server timeouts (`requestTimeout: 120000`, `headersTimeout: 15000`, `keepAliveTimeout: 5000`), single `compression()`, and safe `503 DATABASE_UNAVAILABLE` error mapping.
- `src/utils/readFields.js` *(new)*: Centralizes projections (`byModel`, `populate`, `USER_LIST`) for admin lists and populated actors.
- `src/controllers/hyperlocalController.js`: Replaces `listCities` N+1 per-city `countDocuments` loops with 5 batched `$group` / `$setIntersection` aggregations across all city IDs (`440 -> 7` queries at 100 cities); adds `readFields` projections and `.lean()` in `paginated(...)`.
- `src/controllers/reportController.js`: Replaces N+1 target lookups in `attachTargets` with batched `$in` queries per `targetType`, projected `.select(...)`, and `.lean()`.
- `src/controllers/userController.js`: Applies `USER_LIST` projection + summary mapping on `/users` and cursor-based `historyPagination` for `jobsPosted`, `jobsWorked`, and `ratingsReceived` in `getUserDetail`.
- `src/controllers/transactionController.js`: Adds cursor pagination support and streaming `cursor({ batchSize: 100 })` with backpressure handling in `exportTransactionsCsv`.
- `src/controllers/{adController,categoryController,jobController,payoutController,settingController,walletTransactionController}.js`, `src/services/categoryService` *(via categoryController)*: Adds `catalog(...)` bounds and stable `_id: -1` tie-breakers.
- `src/services/uiReleasePagination.js` & `src/services/uiConfigService.js`: Uses bounded `$graphLookup` (`maxDepth: batch - 2`, max batch `100`) with HMAC-signed continuation cursors and deep-offset guard (`skip > 10000 -> 422 CURSOR_REQUIRED`).
- `src/services/uiRuntimeService.js`: Reuses already-loaded `publishedRelease` / `publishedSnapshot` when a winning campaign targets the live head release.
- `src/utils/{catalog,historyPagination,pagination}.js`, `src/validators/{common,ui.validator,user.validator}.js`, `tests/{provider-hard-delete.test,ui-campaign.integration.test,ui-store.helper}.js`.

### Mobile Frontend (`mobile/frontend`)
- `src/services/api.ts`: Adds `AbortSignal` support, GET `15000 ms` / mutation `90000 ms` request timeouts, caller-abort preservation (never triggers LAN-to-localhost fallback on abort), and cursor pagination helpers (`allCursorPages`, `allBusinessOffers`, `historyPage`).
- `src/context/AppContext.tsx`: Deduplicates concurrent `refreshBusinesses()` calls per access token via in-flight ref and aborts stale fetches on token change/unmount.
- `src/hooks/useDebouncedValue.ts` *(new)*, `src/hooks/useCursorList.ts`, `src/hooks/useOfferHistory.ts`: Adds request generation guards, duplicate-ID filtering, `AbortController` cleanup on blur/unmount, and 300ms search debouncing.
- `src/screens/offers/{OffersHome,AllOffers}Screen.tsx`, `src/screens/services/{ServiceProviders,MyBookings}Screen.tsx`, `src/screens/more/{MyOffers,Payments,SavedOffers}Screen.tsx`, `src/screens/profile/{ChatList,ChatThread,Notifications,Wallet}Screen.tsx`, `src/components/PaginationFooter.tsx`, `src/types/hyperlocal.ts`, `tests/dynamic-ui-runtime.test.cjs`.

### Admin Frontend (`website/admin-frontend`)
- `src/api/client.ts`: Adds default request timeouts (`15000 ms` GET/HEAD & token refresh; `90000 ms` mutations) without modifying UI layout or contracts.
- `src/api/{dashboard,ui,users}.ts` & `src/hooks/{useDashboardStats,useDebouncedValue,useUsers}.ts`: Threads TanStack Query `AbortSignal` into API requests and adds `useDebouncedValue` to prevent redundant typing requests and stale overwrites.
- `src/pages/users/{UsersPage,UserDetailPage}.tsx`, `src/pages/hyperlocal/OfferTemplatesPage.tsx`, `scripts/visual-editor.e2e.cjs`.

### Step 2 Verification & Benchmarking Harnesses
- `scripts/phase12-step2/{setup.cjs,benchmark.cjs,optimization.test.cjs,frontend.test.cjs,contract-probe.cjs}`

---

## 3. Optimized Endpoints

- **Mobile API (`/offers/mine`, `/offers/nearby`, `/businesses/:id`, `/services/providers`, `/services/bookings`, `/services/bookings/:id`, `/payments/mine`, `/notifications`, `/chats`, `/wallet/transactions`, `/ui/runtime`, `/ui/assets/:id`)**: Field projections (`readFields.js`), `.lean()` on read-only queries, cursor pagination tie-breakers, and same-release snapshot reuse.
- **Admin API (`/users`, `/users/:id`, `/hyperlocal/cities`, `/hyperlocal/offers`, `/hyperlocal/businesses`, `/reports`, `/transactions`, `/transactions/export`, `/ui/releases`, `/ui/runtime`)**: Projected list responses, batched city dependency `$group` aggregation, batched report target loading, streaming CSV export, bounded `$graphLookup` release traversal, and cursor-paginated user activity history.

---

## 4. Query Count Improvements (`N = 100,000` Measured via `system.profile`)

| Benchmark Case | Before Queries (p50) | After Queries (p50) | Change | Mechanism |
|---|---:|---:|---:|---|
| `adminCities` (`/hyperlocal/cities`, 100 cities) | `440` | `7` | **-98.4% (-433 queries)** | Replaced 5xN per-city `countDocuments` calls with 5 batched `$group` / `$setIntersection` aggregations |
| `releaseHistory` (`/ui/releases`) | `22` | `3` | **-86.4% (-19 queries)** | Bounded `$graphLookup` traversal over published ancestry + signed cursor |
| `runtime` (`/ui/runtime?campaignVersion=1`) | `6` | `4` | **-33.3% (-2 queries)** | Reused `publishedRelease` & `publishedSnapshot` when campaign shares head release |
| `runtime304` (`/ui/runtime?campaignVersion=1` + `If-None-Match`) | `6` | `4` | **-33.3% (-2 queries)** | Same snapshot reuse before ETag equality check |
| `offers` (`/offers/mine`) | `4` | `4` | `0` | Projection + `.lean()` + `p12_owner_offer_history` index |
| `business` (`/businesses/:id`) | `3` | `3` | `0` | Paginated offers + minimal `.select()` + `.lean()` |
| `providers` (`/services/providers`) | `4` | `4` | `0` | Projection + cursor tie-breaker |
| `bookings` (`/services/bookings?paginationMode=cursor`) | `4` | `4` | `0` | Projection via `readFields.BOOKING` + `p12_customer_bookings` index |
| `payments` (`/payments/mine`) | `4` | `4` | `0` | Projection via `readFields.PAYMENT` + `p12_user_payments` index |
| `nearby` (`/offers/nearby?paginationMode=cursor`) | `2` | `2` | `0` | `$geoNear` + lookup pipeline preserved |
| `adminUsers` (`/users`) | `3` | `3` | `0` | `USER_LIST` projection + `.lean()` |
| `dashboard` (`/dashboard/stats`) | `24` | `24` | `0` | Kept fast parallel `Promise.all` queries after reverting slower `$facet` attempt |

---

## 5. Payload Size Improvements (`N = 100,000` Dataset)

Measured from `http` responses with `Accept-Encoding: gzip`:

| Endpoint | Before JSON (B) | After JSON (B) | JSON Reduction | Before Gzip Wire (B) | After Gzip Wire (B) | Wire Reduction |
|---|---:|---:|---:|---:|---:|---:|
| `offers` (`/offers/mine`) | `72,128` | `15,968` | **-77.9%** | `1,699` | `952` | **-44.0%** |
| `bookings` (`/services/bookings`) | `92,968` | `14,348` | **-84.6%** | `1,631` | `1,014` | **-37.8%** |
| `payments` (`/payments/mine`) | `55,008` | `8,488` | **-84.6%** | `1,210` | `699` | **-42.2%** |
| `adminUsers` (`/users`) | `74,828` | `7,188` | **-90.4%** | `1,277` | `538` | **-57.9%** |
| `business` (`/businesses/:id`) | `53,630` | `20,095` | **-62.5%** | `1,527` | `1,176` | **-23.0%** |
| `adminCities` (`/hyperlocal/cities`) | `32,105` | `28,505` | **-11.2%** | `1,209` | `1,120` | **-7.4%** |
| `providers`, `nearby`, `dashboard`, `releaseHistory`, `runtime`, `runtime304` | unchanged | unchanged | `0%` | unchanged (`0` on `304`) | unchanged (`0` on `304`) | `0%` |

API response contract parity (excluding explicitly removed sensitive/unneeded fields) was verified via `scripts/phase12-step2/contract-probe.cjs` and `scripts/phase12-step2/optimization.test.cjs` (`contracts-before.json` vs `contracts-after.json`).

---

## 6. Before-and-After API Latency (`1,000`, `10,000`, `30,000`, `100,000` Records)

Each dataset ran `5` warmup requests followed by `30` measured sequential requests per endpoint on isolated loopback HTTP + MongoDB (`127.0.0.1:27039`). Values are end-to-end HTTP wall-clock times in milliseconds; error rate was **`0.00` (0%) across all 48 before and 48 after test runs**.

### `N = 100,000` Records (100 Cities, 1.59 GB DB)

| Case | Before p50 | Before p95 | Before p99 | After p50 | After p95 | After p99 | p50 Delta | Docs Examined (B -> A) | Keys Examined (B -> A) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `offers` | 8.69 | 12.31 | 18.23 | **5.54** | 8.04 | 8.35 | **-36.2%** | 44 -> 44 | 64 -> 64 |
| `business` | 218.55 | 233.31 | 285.61 | **208.48** | 212.98 | 223.44 | **-4.6%** | 100,002 -> 100,002 | 100,002 -> 100,002 |
| `providers` | 6.83 | 10.20 | 10.50 | **6.58** | 8.85 | 9.08 | **-3.7%** | 24 -> 24 | 24 -> 24 |
| `bookings` | 9.80 | 14.21 | 14.38 | **6.98** | 9.26 | 9.68 | **-28.8%** | 44 -> 44 | 64 -> 64 |
| `payments` | 6.84 | 9.30 | 13.03 | **5.37** | 8.21 | 8.86 | **-21.5%** | 24 -> 24 | 24 -> 24 |
| `nearby` | 1125.74 | 1175.40 | 1435.57 | **1088.82** | 1138.75 | 1154.42 | **-3.3%** | 202,022 -> 202,022 | 102,056 -> 102,056 |
| `adminUsers` | 28.03 | 31.96 | 33.00 | **30.04** | 36.15 | 37.98 | +7.2% | 100,023 -> 100,023 | 21 -> 21 |
| `adminCities` | 97.21 | 110.26 | 157.55 | **43.41** | 52.36 | 52.53 | **-55.3%** | 191 -> 102 | 264,001 -> 300,002 |
| `dashboard` | 417.55 | 455.28 | 474.09 | **413.14** | 448.93 | 455.21 | **-1.1%** | 900,104 -> 900,104 | 1,100,203 -> 1,100,203 |
| `releaseHistory` | 16.34 | 21.57 | 24.42 | **4.66** | 6.98 | 7.06 | **-71.5%** | 22 -> 22 | 22 -> 22 |
| `runtime` | 8.24 | 10.83 | 10.87 | **5.04** | 9.02 | 73.15 | **-38.8%** | 6 -> 4 | 6 -> 4 |
| `runtime304` | 7.35 | 11.77 | 14.99 | **4.97** | 7.96 | 8.92 | **-32.4%** | 6 -> 4 | 6 -> 4 |

### `N = 1,000`, `10,000`, `30,000` Summary (End-to-End API p50 / p95 ms)

| Case | 1k (B -> A p50) | 10k (B -> A p50) | 30k (B -> A p50) | 30k Queries (B -> A) |
|---|---:|---:|---:|---:|
| `offers` | 11.41 -> **6.02** | 8.65 -> **5.27** | 7.86 -> **5.16** | 4 -> 4 |
| `business` | 14.40 -> **10.73** | 29.18 -> **27.24** | 67.72 -> **67.00** | 3 -> 3 |
| `providers` | 9.81 -> **6.68** | 6.07 -> 6.11 | 5.99 -> 6.02 | 4 -> 4 |
| `bookings` | 12.82 -> **6.43** | 9.47 -> **6.56** | 8.90 -> **6.12** | 4 -> 4 |
| `payments` | 6.70 -> **5.08** | 6.61 -> **4.93** | 6.34 -> **4.66** | 4 -> 4 |
| `nearby` | 23.78 -> **21.06** | 180.87 -> **153.82** | 225.98 -> **222.68** | 2 -> 2 |
| `adminUsers` | 6.31 -> **4.27** | 8.26 -> **6.40** | 12.03 -> **10.97** | 3 -> 3 |
| `adminCities` | 13.26 -> **5.69** | 16.73 -> **8.67** | 30.68 -> **16.39** | 93 -> **7** |
| `dashboard` | 11.11 -> **10.81** | 42.51 -> 42.57 | 95.86 -> 109.55 | *(0)* -> 24 |
| `releaseHistory` | 16.32 -> **4.46** | 15.29 -> **4.36** | 11.87 -> **4.74** | *(0)* -> **3** |
| `runtime` | 6.33 -> **4.86** | 6.51 -> **4.64** | 5.51 -> **5.46** | *(0)* -> **4** |
| `runtime304` | 5.90 -> **4.52** | 5.96 -> **4.14** | 5.32 -> **4.91** | *(0)* -> **4** |

### Query `explain('executionStats')` Validation on `N = 100,000` (Distinguishing Explain Overhead vs DB Execution vs API Latency)

| Query (`100,000` Collection) | Winning Index / Plan | `explainCallMs` | `dbExecutionMs` | `totalDocsExamined` | `totalKeysExamined` | `nReturned` |
|---|---|---:|---:|---:|---:|---:|
| `offers_mine` | `IXSCAN (p12_owner_offer_history) -> FETCH -> LIMIT` | 9.20 ms | 3 ms | 21 | 21 | 21 |
| `bookings_mine` | `IXSCAN (p12_customer_bookings) -> FETCH -> LIMIT` | 3.21 ms | 1 ms | 21 | 21 | 21 |
| `payments_mine` | `IXSCAN (p12_user_payments) -> FETCH -> LIMIT` | 4.00 ms | 2 ms | 21 | 21 | 21 |
| `admin_users_list` | `IXSCAN (p12_admin_users) -> FETCH -> LIMIT` | 1.36 ms | 0 ms | 20 | 20 | 20 |
| `admin_cities_biz_group` | Covered `IXSCAN -> COUNT` (`Businesses` by city) | 4.61 ms | 2 ms | 0 | 1 | 1 |
| `business_offers` | `IXSCAN (status_1_isActive_1_startsAt_1_expiresAt_1) -> FETCH -> SORT` | 331.99 ms | 329 ms | 100,000 | 100,000 | 21 |
| `offers_nearby_geonear` (21 limit) | `$geoNear` pipeline explain | 740.34 ms | *(pipeline stage)* | — | — | — |
| `offers_nearby_geonear_no_limit` (+ city lookup) | `$geoNear -> $lookup -> $match` | 1019.79 ms | *(pipeline stage)* | — | — | — |

---

## 7. CPU and Memory Measurements

Captured per benchmark phase from Node.js (`process.cpuUsage()`, `process.memoryUsage()`) and MongoDB `db.admin().serverStatus()`:

- **Node.js Process Memory (RSS / Heap Used) at `N = 100,000`:**
  - `before`: RSS ranged `137.8 – 388.8 MiB`, Heap Used ranged `63.2 – 224.6 MiB` (peaking at `adminCities` with 440 queries: `388.8 MiB` RSS / `224.6 MiB` heap).
  - `after`: RSS stayed **`165.0 – 192.9 MiB`**, Heap Used stayed **`62.6 – 83.2 MiB`** (for `adminCities`: `191.7 MiB` RSS / `82.5 MiB` heap — **-50.7% RSS, -63.3% heap**).
- **MongoDB Process Memory (`mongod` `serverStatus`) Across Datasets (`after`):**
  - `N = 1,000`: `250 MiB` resident, `6,170 MiB` virtual, `838.7 MB` WiredTiger cache.
  - `N = 10,000`: `457 MiB` resident, `6,169 MiB` virtual, `835.8 MB` WiredTiger cache.
  - `N = 30,000`: `897 MiB` resident, `6,170 MiB` virtual, `848.9 MB` WiredTiger cache.
  - `N = 100,000`: `1,252 MiB` resident (vs `1,416 MiB` `before`), `6,170 MiB` virtual, `848.8 MB` WiredTiger cache.
- **Process CPU Notes:** Sub-10ms single-request samples frequently register `0 ms` on Windows OS timer granularity (~15 ms ticks); multi-query/heavy calls such as `adminCities` dropped at 100k from `94 ms` (`100.7%` single-core CPU) to `~0 ms` measured per sample (`52 ms` wall p95), and `dashboard` stayed steady at `~15 ms` (`3.5%` CPU over `~413 ms` waiting on MongoDB).

---

## 8. Dynamic UI Performance Results

- **`/ui/releases` (`releaseHistory`):** Reduced from `22` queries (`16.34 ms` p50, `24.42 ms` p99 at `N=100,000`) to **`3` queries (`4.66 ms` p50, `7.06 ms` p99 — -71.5% p50)** using bounded `$graphLookup` (`maxDepth: batch - 2`) and HMAC-signed cursor pagination.
- **`/ui/runtime?campaignVersion=1` (`200` OK):** Reduced from `6` queries (`8.24 ms` p50) to **`4` queries (`5.04 ms` p50, -38.8%)** with `2,426` bytes JSON / `544` bytes gzip wire.
- **`/ui/runtime?campaignVersion=1` (`304 Not Modified`):** Reduced from `6` queries (`7.35 ms` p50) to **`4` queries (`4.97 ms` p50, -32.4%)** with `0` payload bytes (`ETag` validation preserved).
- **Publish, Rollback & Scheduled Campaigns:** Verified end-to-end against isolated MongoDB (`website/backend/tests/ui-campaign.integration.test.js`), confirming live publication, campaign expiry boundaries, `304` revalidation, rollback, and fresh-process head recovery.

---

## 9. Actual Dataset Sizes Seeded & Tested (`scripts/phase12-step2/setup.cjs`)

| Fixture Tier (`n`) | Database Name | Logical `dataSizeBytes` | Cities | Step 1B Indexes Applied |
|---:|---|---:|---:|---|
| `1,000` | `inquiryexperts_phase12_step2_1000_1797230843977` | `15,895,834` (~15.2 MiB) | `10` | Yes (`autoIndex: false` at runtime) |
| `10,000` | `inquiryexperts_phase12_step2_10000_1797230846034` | `158,982,334` (~151.6 MiB) | `10` | Yes (`autoIndex: false` at runtime) |
| `30,000` | `inquiryexperts_phase12_step2_30000_1797230855216` | `477,097,274` (~455.0 MiB) | `30` | Yes (`autoIndex: false` at runtime) |
| `100,000` | `inquiryexperts_phase12_step2_100000_1797230867761` | `1,590,499,564` (~1.48 GiB) | `100` | Yes (`autoIndex: false` at runtime) |

---

## 10. Complete Test & Build Results (Re-Run on Final Working Tree)

All checks below were executed cleanly against the final modified repository state (with ephemeral isolated loopback MongoDB on `127.0.0.1:27038` where required, stopped and cleaned up immediately afterward):

| Suite / Check | Command / Target | Result | Notes |
|---|---|---|---|
| **Backend + Phase 12 + Step 2 Optimization Suites** | `node --test mobile\backend\tests\*.test.js website\backend\tests\*.test.js scripts\phase12\*.test.cjs scripts\phase12-step2\optimization.test.cjs` *(with `PHASE8_TEST_MONGO` & isolated `mongod` on `127.0.0.1:27038`)* | **275 / 275 PASSED** | `0` failed, `0` skipped; includes `ui-campaign.integration.test.js`, `http-pagination.test.cjs`, `acceptance.test.cjs`, `index-migration.test.cjs`, `razorpay-payments.test.js`, `delete-account.test.js`, `optimization.test.cjs` |
| **Step 2 Frontend Transport & Debounce** | `node --test scripts\phase12-step2\frontend.test.cjs` | **3 / 3 PASSED** | Abort/timeout error mapping, caller abort preservation, `useDebouncedValue` |
| **Mobile Frontend Tests & TypeScript** | `npx tsc --noEmit` + `node --test mobile\frontend\tests\*.test.cjs` | **97 / 97 PASSED** + **TSC 0 errors** | Covers runtime store, campaign expiry, Lottie gating, DeleteAccount, booking/offer flows |
| **Admin Frontend Dynamic UI Tests** | `npm run test:ui` (`website/admin-frontend`) | **24 / 24 PASSED** | `dynamic-ui.test.cjs` |
| **Admin Frontend Playwright Browser E2E** | `node scripts\visual-editor.e2e.cjs` (`website/admin-frontend`) | **PASS** | `PASS: visual editor browser workflow, image crop, failure recovery, publication, themes and narrow viewport.` |
| **Admin Frontend Route, Lint & Build** | `npm run check:routes` *(against local Vite dev server)*, `npm run lint`, `npm run build` | **24 pages (183 modules) loaded**, **0 lint errors**, **Build PASS (3.14s)** | 5 pre-existing `oxlint` warnings only; `tsc -b && vite build` clean |
| **Public Website Tests & Build** | `npm test` (Vitest) + `npm run build` (`website/frontend`) | **13 / 13 PASSED**, **Build PASS (1.38s)** | `tsc -b && vite build` clean |
| **Backend JS Syntax Check** | `node --check` on all `.js` files in `mobile/backend/src` & `website/backend/src` | **PASS (exit 0)** | All source modules syntax-valid |

**Total Automated Unit & Integration Test Cases Verified in Final Run:** **412 passed, 0 failed, 0 skipped** (+ Playwright E2E pass, 24/24 route check, and all TS/Vite production builds).

---

## 11. Remaining Bottlenecks

1. **`/offers/nearby` (`1,088.82 ms` p50 at `N=100,000`):** In the skewed synthetic dataset where all 100,000 offers lie inside the 10 km radius of `[73, 18]` in a single city, `$geoNear` + `$lookup` (cities & businesses) + `$sort` + `$facet` (`$count`) examines `202,022` documents and `102,056` keys per request. Real-world spatial dispersion reduces candidate count, but `$facet` still scans all matching candidates to compute exact `total`.
2. **`/businesses/:id` (`208.48 ms` p50, `329 ms` explain DB execution at `N=100,000`):** When a single business accumulates 100,000 active approved offers, `getBusiness` scans all `100,000` entries via `{ status: 1, isActive: 1, startsAt: 1, expiresAt: 1 }` and executes an in-memory `SORT` on `{ isFeatured: -1, priorityRank: -1, createdAt: -1, _id: -1 }`.
3. **`/dashboard/stats` (`413.14 ms` p50 at `N=100,000`):** Admin KPI snapshots execute 24 sequential/parallel `countDocuments` + full-status `aggregate` operations totaling `900,104` docs and `1,100,203` index keys examined (`109.55–455.21 ms` across 30k–100k). Because Redis/background rollups are excluded from Step 2, sub-100ms KPI reads at 100k+ would require pre-aggregated metrics or short-TTL in-process/external caching in a later phase.
4. **Admin `/users` Exact `total` Count (`30.04 ms` p50, `100,023` docs examined at `N=100,000`):** Offset-mode `countDocuments({})` still walks metadata/counts alongside `p12_admin_users` unless switched to cursor mode (`paginationMode=cursor`) or estimated counts.
5. **Sequential vs Concurrent Capacity:** Benchmarks ran sequentially (`concurrency = 1`); concurrent throughput (`p95`/`p99` under load) and live device network/scroll profiling are not established by these measurements.

---

## 12. Existing Production Security Blockers (Out of Step 2 Scope — Still Open)

Verified against `docs/PHASE12A_STEP1B_COMPLETION_REPORT.md` and current `src/config/env.js`:
- While `env.js` and `website/backend/tests/production-config.test.js` enforce strong `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, and `OTP_PEPPER` in `NODE_ENV=production` and prevent `DISABLE_RATE_LIMIT=true` in production, `mobile/backend/src/config/env.js` still defaults `corsOrigin` to `'*'` when `CORS_ORIGIN` is unset.
- Pre-existing production blockers documented in Step 1B remain unresolved outside Step 2: OTP response/delivery hardening, wallet settlement trust boundaries, broad admin role permissions, unmounted provider workflows, deployment secret hygiene, backups/monitoring/alerting, distributed rate limiting, and TLS/operational runbooks.
- Step 1B additive indexes (`scripts/phase12/migrate-indexes.cjs`) must be verified/applied on production MongoDB in a controlled maintenance step since `autoIndex: false` is enforced in both `db.js` modules.

---

## 13. Recommended Connection Pooling Requirements

Current `mobile/backend/src/config/db.js` and `website/backend/src/config/db.js` set `{ autoIndex: false, serverSelectionTimeoutMS: 5000, connectTimeoutMS: 10000, socketTimeoutMS: 45000, waitQueueTimeoutMS: 5000 }` and inherit the Mongoose `8.9.5` driver default (`maxPoolSize: 100`), with `mongoose.set('maxTimeMS', 15000)` active globally.

For production deployment (running two separate Node processes — `mobile-backend` + `website-backend` — against a shared MongoDB deployment):
1. **Explicitly size `maxPoolSize` per service (`MONGO_MAX_POOL_SIZE` / `MONGO_MIN_POOL_SIZE`):**
   - **Shared / Atlas M0–M10 tier (500 connection cap):** Set `maxPoolSize: 20`–`30` on `mobile-backend` and `maxPoolSize: 10`–`15` on `website-backend` (keeps total app connections well under tier limits even with admin/deploy/rolling containers).
   - **Dedicated Replica Set / Atlas M30+ (1,500–3,000+ connections):** Set `maxPoolSize: 50`–`100` for `mobile-backend` and `maxPoolSize: 20`–`30` for `website-backend`, keeping `minPoolSize: 5` on `mobile-backend` to absorb burst traffic without cold TCP/TLS handshakes.
2. **Retain & Tune Timeout Guardrails:**
   - Keep `waitQueueTimeoutMS: 5000`, `serverSelectionTimeoutMS: 5000`, `connectTimeoutMS: 10000`, `socketTimeoutMS: 45000`, and `DB_MAX_TIME_MS=15000` (so queued requests fail fast with `503 DATABASE_UNAVAILABLE` rather than exhausting Node memory or holding reverse-proxy sockets past `requestTimeout: 120000`).
   - Add `maxIdleTimeMS: 60000` in cloud/container deployments to recycle idle sockets cleanly across NAT/firewall boundaries.
3. **CSV Export / Background Workers:** Keep `exportTransactionsCsv` using bounded `cursor({ batchSize: 100 })` so long exports do not spike WiredTiger cursor/RAM pressure.

---

## 14. Final Step 2 Completion Verdict

- **Step 2 Scope Status:** **COMPLETE**
  - Field projections, `.lean()` read optimizations, N+1 batching (`440 -> 7` queries in `/hyperlocal/cities`, batched `/reports`), bounded `$graphLookup` release history (`22 -> 3` queries), Dynamic UI runtime same-release reuse (`6 -> 4` queries), `maxTimeMS` / HTTP / MongoDB timeouts, safe `503` error sanitization, and frontend `AbortController` + debouncing + request deduplication are implemented and verified.
  - All **412** automated unit & integration tests, Playwright visual-editor E2E, 24-page admin route checks, syntax checks, `tsc`, and Vite production builds pass on the final code with `0` failures and `0` skipped tests.
- **Boundary Notice:** No Phase 12 Step 3+ features, Redis/queues, UI redesigns, production DB changes, or production deployments were performed. Claims apply strictly to sequential isolated benchmarks and verified test suites—concurrent user capacity and production security sign-off remain separate future prerequisites.
