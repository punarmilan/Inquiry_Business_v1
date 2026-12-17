# Phase 12A Step 7 — Redis Distributed Rate Limiting and Multi-Instance Preparation

Date: 15 December 2026 (Asia/Kolkata; raw measurements recorded in UTC).
Project root: `E:/Worknai Projects/InquiryExperts`.
Baseline references: [`PHASE12A_STEP5_FINAL_SCALABILITY_REPORT.md`](PHASE12A_STEP5_FINAL_SCALABILITY_REPORT.md) and [`PHASE12A_STEP5B_SUSTAINED_LOAD_OPTIMIZATION_REPORT.md`](PHASE12A_STEP5B_SUSTAINED_LOAD_OPTIMIZATION_REPORT.md).

**Verdict: COMPLETE for Phase 12A Step 7 — shared distributed Redis rate limiting, endpoint/Socket.IO traffic policies, proxy & spoof hardening, burst backpressure, Redis outage failover, multi-instance load verification, and full regression testing (`460/460` tests passing across `23` suites). Production deployment remains blocked on pre-existing application security and staging prerequisites documented in Section 9.**

---

## 1. Existing and Updated Traffic Policies

### Pre-Step-7 Audit Findings
1. Both Express backends used process-local `express-rate-limit` v7.5.0 memory stores, causing rate-limit quotas to fragment linearly (`N×`) across multiple backend replicas.
2. `mobile/backend` `globalLimiter` skipped all `/auth/*` routes while `/auth/oauth`, `/auth/oauth-register`, `/auth/refresh`, and `/auth/logout` had no route limiters; `/auth/login` ran schema validation before `loginLimiter`, allowing malformed login payload floods to return `422` without incrementing brute-force counters.
3. `website/backend` lacked login, refresh, and admin upload limiters and hardcoded `app.set('trust proxy', 1)` without production wildcard checks.
4. `mobile/backend/src/socket/index.js` had no per-socket event throttling.
5. `nginx/nginx.conf` appended `$proxy_add_x_forwarded_for` without edge IP rewriting (`set_real_ip_from` / `$remote_addr`), allowing clients to prepend spoofed `X-Forwarded-For` values.

### Updated Distributed Traffic Policies

| Backend / Scope | Middleware / Policy Key | Window | Limit (`env` default) | Key Identity | Redis Failure Mode | Protected Endpoints / Events |
| --- | --- | ---: | ---: | --- | --- | --- |
| Mobile Global | `mobile-global` (`globalLimiter`) | 15m | `100` (`RATE_LIMIT_MAX`) | Verified user ID (`user:<sub_hash>`) or normalized IP (`ip:<addr_hash>`) | `controlled` (50% local) | All HTTP routes except `/health`, `/health/ready`, `/internal/*`, `/auth/*`, `/payments/webhook`, high-freq `/chats/*/messages` & `/notifications` |
| Mobile Polling | `mobile-polling` (`pollingLimiter`) | 15m | `300` (`RATE_LIMIT_MAX * 3`) | Verified user ID or IP | `controlled` (50% local) | `GET /chats/*/messages`, `GET /notifications*` |
| Mobile Login | `mobile-login` (`loginLimiter`) | 15m | `10` (`LOGIN_RATE_LIMIT_MAX`) | Normalized IP (runs **before** body validation) | `restrictive` (25% local) | `POST /auth/login` (`skipSuccessfulRequests: true`) |
| Mobile OTP (Phone) | `mobile-otp` (`otpLimiter`) | 15m | `10` default (`OTP_RATE_LIMIT_MAX`)* | Normalized phone or `ip:<addr>` | **`fail-closed` (`503`)** | `POST /auth/send-otp`, `POST /auth/verify-otp` |
| Mobile OTP (IP) | `mobile-otp-ip` (`otpIpLimiter`) | 15m | `max(otpMax, 20)` | Normalized IP | **`fail-closed` (`503`)** | `POST /auth/send-otp`, `POST /auth/verify-otp` |
| Mobile OAuth | `mobile-oauth` (`oauthLimiter`) | 15m | `15` (`OAUTH_RATE_LIMIT_MAX`) | Normalized IP | `restrictive` (25% local) | `POST /auth/oauth`, `POST /auth/oauth-register` |
| Mobile Refresh | `mobile-refresh` (`refreshLimiter`) | 15m | `30` (`REFRESH_RATE_LIMIT_MAX`) | Normalized IP | `restrictive` (25% local) | `POST /auth/refresh`, `POST /auth/logout` |
| Mobile Discovery | `mobile-public-read` (`publicReadLimiter`) | 15m | `180` (`PUBLIC_READ_RATE_LIMIT_MAX`) | Verified user ID or IP | `controlled` (50% local) | `/offers/nearby`, `/offers/home-showcase`, `/offers/:id`, `/businesses/:id`, `/services/providers`, `/hyperlocal/*`, `/cities`, `/categories` |
| Mobile Search | `mobile-search` (`searchLimiter`) | 1m | `60` (`SEARCH_RATE_LIMIT_MAX`) | Verified user ID or IP (active when `?search=` is present) | `controlled` (50% local) | `/offers/nearby`, `/services/providers`, `/offers/mine` |
| Mobile Runtime UI | `mobile-ui-runtime` (`runtimeLimiter`) | 5m | `120` (`RUNTIME_RATE_LIMIT_MAX`) | Verified user ID or IP | `controlled` (50% local) | `GET /ui/runtime`, `/ui/assets/:id`, `/ui/themes/*` |
| Mobile Writes | `mobile-create-post` (`createPostLimiter`) | 15m | `30` (`WRITE_POST_RATE_LIMIT_MAX`) | Verified user ID or IP | `restrictive` (25% local) | `POST /offers`, `POST /businesses`, job/report creates |
| Mobile Uploads | `mobile-media-upload` (`mediaUploadLimiter`) | 15m | `20` (`MEDIA_UPLOAD_RATE_LIMIT_MAX`) | Verified user ID or IP (when base64 image payload present) | `restrictive` (25% local) | Base64 upload payloads on offers, business, worker profile, user avatar |
| Mobile Financial | `mobile-financial` (`financialLimiter`) | 15m | `20` (`FINANCIAL_RATE_LIMIT_MAX`) | Verified user ID or IP | **`fail-closed` (`503`)** | Wallet add-money/withdraw, `/payments/*` order/verify/confirm/sync routes |
| Mobile Socket.IO | `socket:<event>` (`checkSocketLimit`) | 1m | `join_thread: 30`, `send_message: 30`, `mark_read: 60`, `location_join: 20`, `location_update: 60` | Verified socket user `user:<_id>` | `controlled` (50% local) | `mobile/backend/src/socket/index.js` handlers |
| Website Global | `admin-global` (`globalLimiter`) | 15m | `100` (`RATE_LIMIT_MAX`) | Verified admin ID (`admin:<sub_hash>`) or IP | `restrictive` (25% local) | All `/api/*` admin routes except `/health*` and `/internal/*` |
| Website Login | `admin-login` (`adminLoginLimiter`) | 15m | `10` (`LOGIN_RATE_LIMIT_MAX`) | Normalized IP | `restrictive` (25% local) | `POST /auth/login` (`skipSuccessfulRequests: true`) |
| Website Refresh | `admin-refresh` (`adminRefreshLimiter`) | 15m | `30` (`REFRESH_RATE_LIMIT_MAX`) | Normalized IP | `restrictive` (25% local) | `POST /auth/refresh`, `POST /auth/logout` |
| Website Uploads | `admin-upload` (`adminUploadLimiter`) | 15m | `30` (`UPLOAD_RATE_LIMIT_MAX`) | Verified admin ID or IP | `restrictive` (25% local) | Admin Excel provider imports, UI animation/image/poster uploads |

*\*Note: Local developer `mobile/backend/.env` overrides `OTP_RATE_LIMIT_MAX=50` when un-overridden in development; production `.env`/Compose deployments should explicitly set `OTP_RATE_LIMIT_MAX=10` (or stricter).*

---

## 2. Modified and Added Files

- **Shared Cache & Rate-Limit Package ([`packages/cache-core`](../packages/cache-core/))** *(identical SHA-256 checksums packaged into both [`mobile/backend/vendor/`](../mobile/backend/vendor/) and [`website/backend/vendor/`](../website/backend/vendor/))*:
  - [`packages/cache-core/rateLimit.cjs`](../packages/cache-core/rateLimit.cjs): Implemented `rateLimitConfig`, `RateLimiterUnavailableError`, and `createRateLimitService` using atomic Lua fixed-window counters (`INCRBY/PEXPIRE/PTTL`, `DECRBY/DEL`), SHA-256 key hashing (`zero PII`), bounded in-memory emergency fallback map (`maxFallbackEntries = 20,000`), and `fail-closed` / `restrictive` (`25%`) / `controlled` (`50%`) fallback modes.
  - [`packages/cache-core/burstGuard.cjs`](../packages/cache-core/burstGuard.cjs): Implemented `createBurstGuard({ maxInFlight, maxEventLoopLagMs })` returning HTTP `503 SERVER_BUSY` + `Retry-After: 1` when overloaded, bypassing `/health`, `/ready`, `/internal/`, and `/payments/webhook`.
  - [`packages/cache-core/index.cjs`](../packages/cache-core/index.cjs) & [`packages/cache-core/package.json`](../packages/cache-core/package.json): Exported `rateLimitConfig`, `createRateLimitService`, `RateLimiterUnavailableError`, and `createBurstGuard`.
- **Mobile Backend (`mobile/backend/`)**:
  - Added [`src/config/redisRateLimit.js`](../mobile/backend/src/config/redisRateLimit.js).
  - Updated [`src/config/env.js`](../mobile/backend/src/config/env.js), [`src/app.js`](../mobile/backend/src/app.js), [`src/server.js`](../mobile/backend/src/server.js), [`src/socket/index.js`](../mobile/backend/src/socket/index.js), [`src/middleware/rateLimiters.js`](../mobile/backend/src/middleware/rateLimiters.js), [`src/middleware/cacheMetrics.js`](../mobile/backend/src/middleware/cacheMetrics.js), and [`src/middleware/errorHandler.js`](../mobile/backend/src/middleware/errorHandler.js).
  - Cleaned unsupported `validate: { keyGeneratorIpFallback: false }` option from `rateLimiters.js` (`express-rate-limit` v7.5.0) to eliminate startup `ValidationError` warnings.
  - Wired limiters across `src/routes/{authRoutes,offerRoutes,businessRoutes,serviceRoutes,commerceRoutes,userRoutes,reportRoutes,uiRoutes}.js` and moved `loginLimiter` ahead of `validate(loginWithPasswordSchema)` in [`src/routes/authRoutes.js`](../mobile/backend/src/routes/authRoutes.js).
- **Website Backend (`website/backend/`)**:
  - Added [`src/config/redisRateLimit.js`](../website/backend/src/config/redisRateLimit.js).
  - Updated [`src/config/env.js`](../website/backend/src/config/env.js), [`src/app.js`](../website/backend/src/app.js), [`src/server.js`](../website/backend/src/server.js), [`src/middleware/rateLimiters.js`](../website/backend/src/middleware/rateLimiters.js), [`src/middleware/cacheMetrics.js`](../website/backend/src/middleware/cacheMetrics.js), [`src/middleware/errorHandler.js`](../website/backend/src/middleware/errorHandler.js), and `src/routes/{authRoutes,hyperlocalRoutes,uiRoutes}.js`.
- **Infrastructure & Proxy**:
  - [`docker-compose.yml`](../docker-compose.yml): Added dedicated `redis-ratelimit` service (`redis:8.4.10-alpine`, `--maxmemory 64mb --maxmemory-policy noeviction`), `RATE_LIMIT_REDIS_*`, `TRUST_PROXY`, and `BURST_MAX_INFLIGHT` configuration on both backends.
  - [`nginx/nginx.conf`](../nginx/nginx.conf): Added `set_real_ip_from`, `real_ip_header X-Real-IP; real_ip_recursive off;`, and `proxy_set_header X-Forwarded-For $remote_addr;`.
- **Step 7 Verification & Load Harness (`scripts/phase12-step7/`)**:
  - [`setup.cjs`](../scripts/phase12-step7/setup.cjs), [`server.cjs`](../scripts/phase12-step7/server.cjs), [`proxy.cjs`](../scripts/phase12-step7/proxy.cjs), [`distributed-rate-limit.test.cjs`](../scripts/phase12-step7/distributed-rate-limit.test.cjs), [`load.cjs`](../scripts/phase12-step7/load.cjs), [`mongo-compat.cjs`](../scripts/phase12-step7/mongo-compat.cjs), [`run-regressions.cjs`](../scripts/phase12-step7/run-regressions.cjs).

---

## 3. Redis Configuration & State Isolation

- **Two Physically Isolated Redis Policies**:
  - **Response Cache (`redis`)**: `--maxmemory 128mb --maxmemory-policy allkeys-lfu` (`250 ms` command timeout) so cached public reads evict safely under memory pressure without affecting rate-limit enforcement.
  - **Rate-Limit State (`redis-ratelimit`)**: `--maxmemory 64mb --maxmemory-policy noeviction` (`150 ms` command timeout, `750 ms` connect timeout) so active abuse/security counters are never silently evicted; when sharing an endpoint locally or without a dedicated host, `rateLimitConfig` automatically selects **database `1`** (`database: 1`), versus database `0` on a dedicated `RATE_LIMIT_REDIS_HOST`.
- **Zero-PII Key Format**: Verified live keys in Redis follow `<namespace>:rl1:<policy>:<64-hex-sha256>` (no phone numbers, emails, JWTs, user IDs, or raw IP addresses stored in Redis keys).
- **HTTP Headers & Outage Responses**: Rate-limited responses emit RFC `RateLimit-*` standard headers, `Retry-After` seconds, and HTTP `429`. Fail-closed outages return HTTP `503` with `error.code = "RATE_LIMITER_UNAVAILABLE"` and `Retry-After: 5`.

---

## 4. Multi-Instance Verification Results

Executed [`scripts/phase12-step7/distributed-rate-limit.test.cjs`](../scripts/phase12-step7/distributed-rate-limit.test.cjs) against two `mobile-backend` workers (`5242`, `5243`), two `website-backend` workers (`5244`, `5245`), Cache Redis (`6395`), Rate-Limit Redis (`6397`), and isolated MongoDB (`27039`): **8 / 8 tests passed, 0 failed, 0 skipped**. Artifacts recorded in [`tmp/phase12-step7/distributed-verification.json`](../tmp/phase12-step7/distributed-verification.json):

1. **Configuration & Isolation (`pass`)**: Rejected empty passwords, out-of-range ports, and insecure non-TLS remote hosts in production; verified shared endpoint DB `1` vs isolated DB `0`.
2. **Multi-Instance Shared Counters (`pass`)**: Alternating `POST /auth/login` (`limit=4`) across `5242 -> 5243 -> 5242 -> 5243` tracked `remaining: 3 -> 2 -> 1 -> 0` and returned `429` (`Retry-After: 900`) on request 5; mirrored identically across website workers `5244`/`5245`.
3. **Endpoint-Specific Policies (`pass`)**: Verified shared multi-instance throttling across `oauth` (`3`), `refresh` (`3`), `search` (`3` on `?search=plumber`), `ui/runtime` (`4`), and `users/wallet/add-money` (`2`).
4. **NAT Isolation, Spoof Resistance, Metrics Auth & Key Privacy (`pass`)**:
   - Distinct verified users sharing NAT IP `203.0.113.50` kept independent quotas (`user[4]` throttled `429`, `user[5]` succeeded `200`).
   - Forged `Bearer` tokens claiming another user's `sub` fell back to normalized IP (`203.0.113.99`) and never drained `user[6]`'s quota.
   - Multi-hop spoofed `X-Forwarded-For` headers (`10.99.99.x, 203.0.113.77`) resolved edge IP `203.0.113.77` (`trustProxy = 1`) and throttled cleanly on attempt 5.
   - `/internal/rate-limit-metrics` returned `404` when unauthenticated or mismatched and `200` with `Cache-Control: no-store` for valid bearer auth.
   - Inspected `13` live keys in `6397`: 100% matched `step7-verify-<ts>-rl:rl1:<policy>:<sha256>`.
5. **Cross-Instance Cache Invalidation (`pass`)**: Epoch invalidation on Cache Redis `6395` took effect cleanly across both `5242` and `5243`.
6. **Socket.IO Event Throttling (`pass`)**: 35 rapid `join_thread` emissions throttled with `throttledAcks: 35` (`error: RATE_LIMIT` / `RATE_LIMITED` feedback).
7. **Redis Outage Fallback & Auto-Recovery (`pass`)**: Stopping `redis-ratelimit` (`6397`) immediately caused `POST /auth/send-otp` and `POST /users/wallet/add-money` to return **`503 RATE_LIMITER_UNAVAILABLE`** (`Retry-After: 5`), login to enforce restrictive `25%` (`1` request allowed, 2nd `429`), and `/ui/runtime` to enforce controlled `50%` (`[200, 200, 429]`); restarting `6397` automatically restored `available: true` and Redis-backed enforcement.
8. **Burst Guard Overload Shedding (`pass`)**: With `BURST_MAX_INFLIGHT=2`, 20 simultaneous heavy uncached `/offers/nearby` calls returned `2` `200` responses and shed `18` excess requests with **`503 SERVER_BUSY`** and `Retry-After: 1`.

---

## 5. Multi-Instance Load, Burst & Arrival-Rate Results

Executed via [`scripts/phase12-step7/load.cjs`](../scripts/phase12-step7/load.cjs) with two `mobile-backend` workers (`5142`, `5143`) behind HTTP round-robin [`proxy.cjs`](../scripts/phase12-step7/proxy.cjs) (`5140`, injecting edge `X-Real-IP` / `X-Forwarded-For`), one `website-backend` (`5141`), Cache Redis (`6395`), Rate-Limit Redis (`6397`), and isolated `100,000`-record MongoDB (`27039`), with **all Step 7 distributed rate limiters enabled** (`RATE_LIMIT_MAX=100`, `PUBLIC_READ_RATE_LIMIT_MAX=180`, `RUNTIME_RATE_LIMIT_MAX=120`). Acceptance gates: `core_latency p95 < 500 ms`, `heavy_latency p95 < 2000 ms`, `unexpected_failure < 1%`, `semantic_failure < 1%`. Artifacts saved in [`tmp/phase12-step7/load-results.json`](../tmp/phase12-step7/load-results.json):

| Stage | Workload / Pattern | VUs / RPS | Exit | OK Reqs | HTTP `429` | Unexp / Sem Fail | Drops | RPS | Core p95 (ms) | Heavy p95 (ms) | Max Host CPU | Replica Split (`5142 / 5143`) | Status |
| --- | --- | --- | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
| `step7-normal-100` | Instant 100 VUs, 60s | 100 VUs | `0` | 1,248 | 30 | `0.00% / 0.00%` | 0 | 19.36 | **337.77** | 531.06 | 66.14% | `617 / 616` | **PASS** |
| `step7-normal-150` | Instant 150 VUs, 60s | 150 VUs | `99` | 1,815 | 86 | `0.00% / 0.00%` | 0 | 28.56 | **658.94** | 758.16 | 69.90% | `917 / 916` | **FAIL** (core >500ms at t=0; 200/250/500 normal gated off) |
| `step7-ramp-250` | Ramp 25→100→250 VUs | 250 VUs | `0` | 2,778 | 382 | `0.00% / 0.00%` | 0 | 36.57 | **18.98** | 290.28 | 45.10% | `1,512 / 1,512` | **PASS** |
| `step7-ramp-500` | Ramp 25→200→500 VUs | 500 VUs | `0` | 5,060 | 1,153 | `0.00% / 0.00%` | 0 | **71.59** | **23.51** | 350.38 | 65.74% | `2,947 / 2,947` | **PASS** |
| `step7-spike-150` | Spike 25→150 in 5s | 150 VUs | `0` | 1,098 | 24 | `0.00% / 0.00%` | 0 | 12.97 | **42.11** | 245.91 | 40.10% | `538 / 538` | **PASS** (improved from Step 5B fail) |
| `step7-spike-250` | Spike 25→250 in 5s | 250 VUs | `0` | 1,630 | 53 | `0.00% / 0.00%` | 0 | 19.50 | **74.78** | 281.71 | 43.30% | `802 / 802` | **PASS** (improved from Step 5B fail) |
| `step7-arrival-8` | Constant 8 RPS, 60s | 8 RPS | `0` | 494 | **0** | `0.00% / 0.00%` | 0 | 8.23 | **25.08** | 226.06 | 27.94% | `237 / 236` | **PASS** (`0` 429s) |
| `step7-arrival-15` | Constant 15 RPS, 60s | 15 RPS | `0` | 928 | **0** | `0.00% / 0.00%` | 0 | 15.45 | **17.92** | 260.73 | 25.56% | `448 / 447` | **PASS** (`0` 429s; Step 5B hit 298 429s on single IP) |
| `step7-arrival-20` | Constant 20 RPS, 60s | 20 RPS | `0` | 1,231 | 11 | `0.00% / 0.00%` | 0 | 20.69 | **20.15** | 249.19 | 26.26% | `597 / 596` | **PASS** (latency/0% unexp; shared admin/owner token hit 429) |
| `step7-arrival-25` | Constant 25 RPS, 60s | 25 RPS | `0` | 1,472 | 58 | `0.00% / 0.00%` | 0 | **25.46** | **23.78** | 280.14 | 37.05% | `729 / 728` | **PASS** (latency/0% unexp; shared admin/owner token hit 429) |

*Why expected `429` occurred at high VUs / 20–25 RPS:* [`scripts/phase12-step4/workload.js`](../scripts/phase12-step4/workload.js) rotates customer tokens across 999 synthetic identities, whereas all admin traffic (5% mix) uses a single `adminToken` and all business traffic (20% mix) uses a single business token `tokens[0]`. Once those two shared single-actor identities exceed their 100/15m admin or 180/15m business quotas, the distributed limiter enforces expected HTTP `429` responses while `unexpected_failure` and `semantic_failure` remain **`0.00%`** across every stage.

---

## 6. Actual Qualified Capacity (Step 7 Multi-Instance Hardware Baseline)

On a single 12-logical-CPU workstation hosting both load generator, MongoDB (`27039`), both Redis containers (`6395`, `6397`), HTTP proxy (`5140`), 2 `mobile-backend` instances (`5142`, `5143`), and 1 `website-backend` (`5141`):
- **Sudden Un-Ramped Cold Step-Start**: **100 VUs** (`337.77 ms` core p95); instant `0 -> 150` VU cold jump exceeded `500 ms` (`658.94 ms` core p95), so higher un-ramped normal tiers (`200`, `250`, `500`) were gated off.
- **Gradual Traffic Ramp-Up**: **500 VUs qualified** (`23.51 ms` core p95, `350.38 ms` heavy p95, `71.59 RPS`, `0` drops, `0.00%` unexpected errors, `65.74%` max host CPU).
- **Sudden 5-Second Traffic Bursts (after warmup)**: **250 VUs qualified** (`74.78 ms` core p95 vs `1,943.61 ms` single-instance failure in Step 5B).
- **Constant Arrival Rate**: **15.45 RPS** with zero `429` limits (`17.92 ms` core p95) and **25.46 RPS** with zero unexpected/semantic failures (`23.78 ms` core p95, single-token admin/business `429` throttling separated cleanly).

---

## 7. Security & Proxy Verification Summary

- Production `TRUST_PROXY=true` / wildcard proxy configs are explicitly rejected on startup (`mobile/backend/src/config/env.js` and `website/backend/src/config/env.js`); safe integer hop (`1`) is enforced alongside Nginx `set_real_ip_from` + `proxy_set_header X-Forwarded-For $remote_addr;`.
- Verified cryptographic JWT parsing in `verifiedUserKey` / `verifiedAdminKey` (`rateLimiters.js`): forged/expired tokens cannot hijack authenticated user buckets and fall back to normalized socket/edge IP.
- Internal cache and rate-limit metrics endpoints return `404` without a constant-time-matched `>= 32`-char `CACHE_METRICS_TOKEN` and emit `Cache-Control: no-store`.
- Verified **0 PII strings** in all inspected Redis keys on `6397`.

---

## 8. Package Parity, MongoDB Compatibility & Full Regression Results

Executed after all final edits (`0` open temporary ports/containers left afterwards):

- **Shared Package Identity**: `packages/cache-core` (`v1.0.0`) SHA-256 checksums for `package.json`, `index.cjs`, `rateLimit.cjs`, and `burstGuard.cjs` matched byte-for-byte in both `mobile/backend/node_modules/@inquiryexperts/cache-core/` and `website/backend/node_modules/@inquiryexperts/cache-core/`.
- **Docker Compose Configuration**: `docker compose -f docker-compose.yml config --quiet` exited **`0`** (zero errors/warnings with dummy secrets supplied).
- **MongoDB Compatibility ([`tmp/phase12-step7/mongo-compat.json`](../tmp/phase12-step7/mongo-compat.json))**: Verified against an isolated Docker `mongo:7.0` (`7.0.48`) container (`driver 6.20.0`, `mongoose 8.24.2`, `Offer` `location_2dsphere` index version `3`, `$geoNear` aggregation returned matching results) in addition to host MongoDB `8.3.4`. *(Note: `mongo:6` is the Compose production target and was not pulled offline; staging verification against the exact `mongo:6` image remains a staging check.)*
- **Automated Test & Build Results (`460` passed, `0` failed, `0` skipped)**:

| Check / Suite | Tests Passed | Failed | Skipped | Exit | Evidence |
| --- | ---: | ---: | ---: | ---: | --- |
| `scripts/phase12-step7/distributed-rate-limit.test.cjs` | 8 | 0 | 0 | 0 | [`distributed-verification.json`](../tmp/phase12-step7/distributed-verification.json) |
| `scripts/phase12-step5b/step5b.test.cjs` | 2 | 0 | 0 | 0 | Command run (`task-2101`) |
| `step5-cache` | 18 | 0 | 0 | 0 | [`regression-results.json`](../tmp/phase12-step7/regression-results.json) |
| `step4b-optimization` | 7 | 0 | 0 | 0 | [`regression-results.json`](../tmp/phase12-step7/regression-results.json) |
| `mobile-backend` (incl. `rate-limit.test.js`) | 139 | 0 | 0 | 0 | [`regression-results.json`](../tmp/phase12-step7/regression-results.json) |
| `website-backend` | 118 | 0 | 0 | 0 | [`regression-results.json`](../tmp/phase12-step7/regression-results.json) |
| `pagination` | 8 | 0 | 0 | 0 | [`regression-results.json`](../tmp/phase12-step7/regression-results.json) |
| `optimization` | 7 | 0 | 0 | 0 | [`regression-results.json`](../tmp/phase12-step7/regression-results.json) |
| `pool-stability` | 5 | 0 | 0 | 0 | [`regression-results.json`](../tmp/phase12-step7/regression-results.json) |
| `frontend-transport` | 3 | 0 | 0 | 0 | [`regression-results.json`](../tmp/phase12-step7/regression-results.json) |
| `monitor` | 3 | 0 | 0 | 0 | [`regression-results.json`](../tmp/phase12-step7/regression-results.json) |
| `mobile-frontend` (`media-url.test.cjs`, runtime) | 100 | 0 | 0 | 0 | [`regression-results.json`](../tmp/phase12-step7/regression-results.json) |
| `mobile-types` (`tsc --noEmit`) | — | — | — | 0 | [`regression-results.json`](../tmp/phase12-step7/regression-results.json) |
| `admin-ui` | 24 | 0 | 0 | 0 | [`regression-results.json`](../tmp/phase12-step7/regression-results.json) |
| `admin-json` | 5 | 0 | 0 | 0 | [`regression-results.json`](../tmp/phase12-step7/regression-results.json) |
| `admin-build` / `admin-vite` / `admin-routes` / `admin-lint` | — | — | — | 0 | [`regression-results.json`](../tmp/phase12-step7/regression-results.json) |
| `public-tests` / `public-types` / `public-build` | 13 | 0 | 0 | 0 | [`regression-results.json`](../tmp/phase12-step7/regression-results.json) |
| `admin-browser` (`visual-editor.e2e.cjs`) | — | — | — | 0 | [`regression-results.json`](../tmp/phase12-step7/regression-results.json) |
| **Total Verified Across All Suites** | **460** | **0** | **0** | **0** | [`tmp/phase12-step7/regression-results.json`](../tmp/phase12-step7/regression-results.json) |

---

## 9. Remaining Blockers

1. **Unresolved Pre-Existing Application Security Blockers**:
   - OTP delivery/response hardening in [`mobile/backend/src/controllers/authController.js`](../mobile/backend/src/controllers/authController.js).
   - Client-supplied wallet add-money trust & settlement boundary in [`mobile/backend/src/controllers/userController.js`](../mobile/backend/src/controllers/userController.js).
   - Enforcing strict production secrets (`OTP_RATE_LIMIT_MAX=10`, unique JWT/Redis/metrics tokens, TLS termination) before live deployment.
2. **Stateful Socket.IO Horizontal Broadcast Scaling**: Socket.IO per-event counters now share Redis (`redisRateLimit`), but cross-replica room broadcasts (if scaling `mobile-backend` past 1 instance for live chat/tracking) still require `@socket.io/redis-adapter` (planned later, deferred cleanly).
3. **Staging `mongo:6` Image Parity Check**: Local container compatibility executed against cached `mongo:7.0` (`7.0.48`) + host `8.3.4`; pull/verify `mongo:6` `explain()` in staging before cutover.

---

## 10. Recommended Nginx & Horizontal Scaling Configuration

- **Nginx Upstream (`nginx/nginx.conf`)**:
  - Scale `mobile-backend` horizontally behind `upstream mobile_api { least_conn; keepalive 64; server mobile-backend-1:5000; server mobile-backend-2:5000; }` with `proxy_http_version 1.1; proxy_set_header Connection "";` (keep WebSocket `Upgrade` block dedicated to `/socket.io/`).
  - Keep `set_real_ip_from` scoped strictly to trusted edge/CDN/Docker CIDR ranges, `real_ip_header X-Real-IP; real_ip_recursive off;`, and `proxy_set_header X-Forwarded-For $remote_addr;` across all server blocks.
- **Dedicated Redis Instances & Pool Budget (`docker-compose.yml`)**:
  - Keep `redis` (`allkeys-lfu`, `128mb`) and `redis-ratelimit` (`noeviction`, `64mb`) separate; configure `RATE_LIMIT_REDIS_ENABLED=true`, `TRUST_PROXY=1`, `DISABLE_RATE_LIMIT=false`, `OTP_RATE_LIMIT_MAX=10`, and `BURST_MAX_INFLIGHT=300` (mobile) / `200` (website).
  - Connection budget at **2× `mobile-backend` + 1× `website-backend`**: `2 × 30 + 1 × 20 = 80` max app sockets (+ `15–20` monitoring/shell headroom = `<= 100` connections total against MongoDB `maxPoolSize`), matching Step 5B's `minPoolSize: 20/4`, `maxConnecting: 2`, `REDIS_COMMAND_TIMEOUT_MS=250`, and `RATE_LIMIT_REDIS_TIMEOUT_MS=150`.
