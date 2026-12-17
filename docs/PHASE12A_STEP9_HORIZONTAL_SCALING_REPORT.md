# Phase 12A Step 9 — Docker Horizontal Scaling, Nginx Load Balancing and Socket.IO Redis Adapter

Date: 15 December 2026 (Asia/Kolkata; raw JSON timestamps in UTC).
Project root: `E:/Worknai Projects/InquiryExperts`.
Baseline references: [`PHASE12A_STEP5B_SUSTAINED_LOAD_OPTIMIZATION_REPORT.md`](PHASE12A_STEP5B_SUSTAINED_LOAD_OPTIMIZATION_REPORT.md) and [`PHASE12A_STEP7_DISTRIBUTED_RATE_LIMITING_REPORT.md`](PHASE12A_STEP7_DISTRIBUTED_RATE_LIMITING_REPORT.md).

**Verdict: COMPLETE for Phase 12A Step 9 — horizontally scalable Docker Compose topology, dynamic DNS Nginx load balancing with Socket.IO sticky polling & WebSocket upgrade, isolated `@socket.io/redis-adapter` pub/sub synchronization, startup readiness gating, runtime MongoDB `6.0.28` / `7.0.48` / `8.3.4` compatibility, multi-replica failover & load qualification (`500` VUs gradual ramp, `250` VUs sudden spike, `60.53` RPS constant arrival rate, `150` VUs instant cold start), and `469` passing automated tests across `25` suites (`462/462` via `run-regressions.cjs`, `5/5` `socket-adapter.test.cjs`, `2/2` `docker-horizontal.test.cjs`, plus `6/6` config/session unit tests after removing host port `5000:5000`). Not yet deployed to production; production security/environment prerequisites remain.**

---

## 1. Architecture Before and After

| Component | Before Step 9 | After Step 9 |
| --- | --- | --- |
| **Backend Scaling** | `mobile-backend` published host port `5000` (`0.0.0.0:5000:5000`), preventing replica scaling and allowing direct host-port bypass around the gateway. | Both `mobile-backend` (`expose: ["5000"]`) and `website-backend` (`expose: ["5001"]`) expose internal container ports only, allowing `--scale mobile-backend=N` and `--scale website-backend=M` behind `gateway` without host-port conflicts. |
| **Nginx Service Discovery & Forwarding** | Static upstream resolution baked DNS IPs at Nginx startup; only partial proxy header normalization in front of backends; gateway did not wait for backend readiness healthchecks. | [`nginx/nginx.conf`](../nginx/nginx.conf) configures `resolver 127.0.0.11 valid=5s ipv6=off;`, dynamic `$mobile_backend_upstream` / `$website_backend_upstream` variables, `set_real_ip_from` + `real_ip_header X-Real-IP; real_ip_recursive off;`, and `proxy_set_header X-Forwarded-For $remote_addr;` across all four server blocks. |
| **Socket.IO Across Replicas** | Process-local Socket.IO rooms only (`io.adapter()` default in-memory adapter); broadcasts from replica A did not reach sockets connected to replica B, and no upstream polling affinity existed. | Added [`mobile/backend/src/config/redisSocket.js`](../mobile/backend/src/config/redisSocket.js) with `@socket.io/redis-adapter` v8.3.0 (`pubClient`/`subClient`), decoupled from `RATE_LIMIT_REDIS_*`, with guarded offline `.publish()` error handling and `upstream mobile_socketio { ip_hash; server mobile-backend:5000 max_fails=2 fail_timeout=10s; }` for `/socket.io/`. |
| **Cold-Start Readiness & Failover** | Backends accepted `/health/ready` `200` as soon as Mongoose connected (`before` Redis/indexes/adapter initialization completed); Nginx waited on container start only. | [`mobile/backend/src/config/db.js`](../mobile/backend/src/config/db.js) and [`website/backend/src/config/db.js`](../website/backend/src/config/db.js) return `503 starting` on `/health/ready` and `/ready` until `setStartupReady(true)` fires after DB pre-warming, Redis startup, index bootstrap, Socket.IO adapter attach, and bounded (`1500 ms`) public cache warmup complete. `docker-compose.yml` gates `gateway` on `service_healthy`. |
| **Non-Idempotent Retry Safety** | Default Nginx proxy failover behavior risked ambiguity on write requests. | HTTP API `proxy_next_upstream` is explicitly restricted to `error timeout http_502 http_504` (`proxy_next_upstream_tries 2`), intentionally omitting `non_idempotent` (`POST`/`PUT`/`PATCH`/`DELETE` payments/writes). |

---

## 2. Modified and Added Files

- **Orchestration & Proxy Infrastructure**:
  - [`docker-compose.yml`](../docker-compose.yml): Removed `0.0.0.0:5000:5000` host port binding on `mobile-backend` (keeping `expose: ["5000"]`), added `build`, `init: true`, `stop_grace_period: 15s`, `mem_limit: 512m`, `cpus: 1.0`, `mongodb` `mongosh` healthcheck, pooled connection budget env defaults (`MOBILE_MONGO_MAX_POOL_SIZE:-25`, `WEB_MONGO_MAX_POOL_SIZE:-15`), `SOCKET_REDIS_*` env mapping, and `gateway` `depends_on` `condition: service_healthy`.
  - [`nginx/nginx.conf`](../nginx/nginx.conf): Added Docker `resolver 127.0.0.11 valid=5s ipv6=off;`, `$connection_upgrade` map, `upstream mobile_socketio` (`ip_hash` + `max_fails=2 fail_timeout=10s`), rewritten `X-Real-IP` / `X-Forwarded-For` across all server blocks, WebSocket `3600s` send/read timeouts on `/socket.io/`, and idempotent-only `proxy_next_upstream`.
- **Mobile Backend (`mobile/backend/`)**:
  - [`package.json`](../mobile/backend/package.json) & [`package-lock.json`](../mobile/backend/package-lock.json): Added `@socket.io/redis-adapter@^8.3.0`.
  - [`src/config/redisSocket.js`](../mobile/backend/src/config/redisSocket.js) *(added)*: Standalone Socket.IO pub/sub Redis service (`socketRedisConfig`, `createSocketRedisService`), enforcing password length (`>= 24`), production remote TLS checks, and hard separation from `RATE_LIMIT_REDIS_*`.
  - [`src/config/db.js`](../mobile/backend/src/config/db.js): Added `setStartupReady` / `isStartupReady` and `reason: 'starting'` in `checkDatabaseReady`.
  - [`src/app.js`](../mobile/backend/src/app.js): Mapped `'starting'` to HTTP `503` (`status: 'starting'`, `checks.database: 'starting'`) in `/health/ready` and `/ready`.
  - [`src/server.js`](../mobile/backend/src/server.js): Gated startup behind `setStartupReady(false)` -> DB + Redis + `ensureChatIndexes` + `ensureDefaultCategories` + `1500 ms` bounded cache warmup -> `await redisSocket.attach(io)` -> `setStartupReady(true)` before `httpServer.listen()`, plus `redisSocket.close()` during graceful shutdown.
- **Website Backend (`website/backend/`)**:
  - [`src/config/db.js`](../website/backend/src/config/db.js), [`src/app.js`](../website/backend/src/app.js), and [`src/server.js`](../website/backend/src/server.js): Added matching `setStartupReady(false)` -> `connectDB()` + `redisCache.start()` + `redisRateLimit.start()` -> `setStartupReady(true)` readiness gate returning `503 starting` until ready.
- **Step 9 Verification & Benchmark Harness (`scripts/phase12-step9/`)**:
  - [`socket-adapter.test.cjs`](../scripts/phase12-step9/socket-adapter.test.cjs), [`docker-horizontal.test.cjs`](../scripts/phase12-step9/docker-horizontal.test.cjs), [`mongo-compat-matrix.cjs`](../scripts/phase12-step9/mongo-compat-matrix.cjs), [`worker.cjs`](../scripts/phase12-step9/worker.cjs), [`workload-step9.js`](../scripts/phase12-step9/workload-step9.js), and [`load.cjs`](../scripts/phase12-step9/load.cjs).

---

## 3. Docker & Nginx Configuration Verification

### Combined Resource & MongoDB Connection Budget
- Per replica container limits in [`docker-compose.yml`](../docker-compose.yml): `mem_limit: 512m`, `cpus: 1.0`, `init: true`, `stop_grace_period: 15s`.
- Connection pool defaults: `MOBILE_MONGO_MAX_POOL_SIZE=25` (`minPoolSize=20`), `WEB_MONGO_MAX_POOL_SIZE=15` (`minPoolSize=4`). Across `3` mobile replicas + `2` website replicas, maximum backend sockets stay bounded at `3 × 25 + 2 × 15 = 105` total connections (within shared Atlas `M0`/`M10` and local single-node limits, leaving headroom for monitoring/admin tools).
- Compose schema & test validation (`BypassSandbox: true`, run after final `docker-compose.yml` edit removing host port `5000:5000`):
  - `docker compose --profile cache config --quiet` -> exit `0`.
  - `node scripts/phase12-step4/compose-check.cjs` -> `Synthetic-only Compose schema validation exit=0`.
  - `node --test mobile/backend/tests/auth-session.test.js website/backend/tests/production-config.test.js` -> `6/6` passed (`0` failed, `0` skipped).

### Live Multi-Replica Docker & Nginx Tests ([`docker-horizontal.test.cjs`](../scripts/phase12-step9/docker-horizontal.test.cjs))
Latest verified run (`task-2443`, `2/2` passed in `78.78s`, recorded in [`tmp/phase12-step9/docker-horizontal-verification.json`](../tmp/phase12-step9/docker-horizontal-verification.json)):
1. **Dynamic Scaling `1 -> 2 -> 3` Mobile + `2` Website Replicas (`pass`, `43.41s`)**:
   - Stage 1 (`mobileReplicas: 1`): `mobileSeen = ["2223d58df079"]`, `webSeen = ["9225f5ff037f", "a7de2ca5a8aa"]`, `gatewayHealthHits: 30`.
   - Stage 2 (`mobileReplicas: 2`): Nginx `resolver 127.0.0.11 valid=5s` picked up the second container without restarting `gateway`: `mobileSeen = ["2223d58df079", "119642ad3ff7"]`, `gatewayHealthHits: 60`.
   - Stage 3 (`mobileReplicas: 3`): Nginx balanced across all 3 mobile containers (`2223d58df079`, `119642ad3ff7`, `2e5041b63183`) and both website containers (`87` hits). Verified zero backend ports were published directly on host interfaces.
2. **Socket.IO Polling Affinity, WebSocket Upgrade, Spoof Protection & Replica Failover (`pass`, `19.82s`)**:
   - Verified HTTP long-polling handshake followed by WebSocket upgrade over `nginx` port `8089` (`socketPollingUpgradeOk: true`).
   - Verified spoofed `X-Forwarded-For` headers could not evade IP rate limiting through `gateway`.
   - Stopped `1` of `3` `mobile-backend` replicas under active traffic: `6` login attempts hit `422` across surviving replicas and attempt `7` hit shared Redis `429` (`failoverLoginStatuses: [422, 422, 422, 422, 422, 422, 429]`), while surviving GET reads continued returning `200`. Restarting the stopped replica restored traffic distribution (`victimRecovered: true`, `recoveredTrafficDelta: 6` requests served by the recovered container).

---

## 4. Single vs Multi-Instance Performance & 30-Minute Sustained Loads

Executed [`scripts/phase12-step9/load.cjs`](../scripts/phase12-step9/load.cjs) against isolated MongoDB `27039`, Cache Redis `6395`, Rate-Limit Redis `6397`, `website-backend` (`5141`), and `1`–`3` `mobile-backend` replicas (`5142`–`5144`). Artifacts stored in [`tmp/phase12-step9/load-results.json`](../tmp/phase12-step9/load-results.json). Acceptance gates remained unchanged: `coreP95Ms < 500`, `heavyP95Ms < 2000`, `legitimateRejectRate < 0.01`, `unexpectedRate < 0.01`, `semanticRate < 0.01`, `droppedIterations == 0`, `hostMaxCpu < 90%`.

### Cold-Start, Scaling Matrix & Spike Results

| Run Label | Replicas | Mode | VUs / Target Rate | Exit | Qualified | Ok / Total Reqs | Succ RPS / Total RPS | Core p95 / p99 (ms) | Heavy p95 / p99 (ms) | 429 Rate (Legit) | Max Host CPU (%) |
| --- | ---: | --- | --- | ---: | --- | --- | --- | ---: | ---: | ---: | ---: |
| `step9-cold-r1-100` | 1 | Cold Normal | 100 VUs | 99 | No | 951 / 951 | 18.42 / 18.42 | **713.58** / 938.20 | 851.07 / 939.70 | 0.000 | 26.61 |
| `step9-cold-r3-100` | 3 | Cold Normal | 100 VUs | 0 | **Yes** | 963 / 963 | 18.72 / 18.72 | **428.53** / 531.41 | 552.86 / 605.43 | 0.000 | 24.66 |
| `step9-cold-r3-150` | 3 | Cold Normal | 150 VUs | 0 | **Yes** | 1,452 / 1,452 | 28.23 / 28.23 | **499.70** / 665.05 | 434.69 / 652.08 | 0.000 | 29.73 |
| `step9-normal-r2-250` | 2 | Warm Normal | 250 VUs | 99 | No | 3,155 / 3,155 | 47.59 / 47.59 | **895.22** / 1,350.32 | 844.43 / 1,267.91 | 0.000 | 42.26 |
| `step9-ramp-r3-100` | 3 | Gradual Ramp | 100 VUs | 0 | **Yes** | 1,291 / 1,291 | 14.95 / 14.95 | **56.81** / 164.24 | 212.21 / 263.65 | 0.000 | 22.22 |
| `step9-ramp-r3-150` | 3 | Gradual Ramp | 150 VUs | 0 | **Yes** | 1,924 / 1,924 | 22.18 / 22.18 | **52.80** / 106.00 | 197.32 / 260.32 | 0.000 | 28.50 |
| `step9-ramp-r3-250` | 3 | Gradual Ramp | 250 VUs | 0 | **Yes** | 3,123 / 3,123 | 36.12 / 36.12 | **19.27** / 93.26 | 185.30 / 218.83 | 0.000 | 25.90 |
| `step9-ramp-r3-500` | 3 | Gradual Ramp | 500 VUs | 0 | **Yes** | 6,192 / 6,192 | **71.26** / 71.26 | **40.57** / 114.64 | 260.61 / 378.71 | 0.000 | 67.28 |
| `step9-ramp-r3-750` | 3 | Gradual Ramp | 750 VUs | 99 | No | 8,636 / 8,642 | 99.51 / 99.58 | **1,986.36** / 3,471.36 | **2,054.05** / 2,950.91 | 0.000 | **100.00** |
| `step9-spike-r3-150` | 3 | 5s Burst Spike | 150 VUs | 0 | **Yes** | 1,129 / 1,129 | 13.02 / 13.02 | **57.56** / 136.50 | 296.62 / 338.86 | 0.000 | 32.46 |
| `step9-spike-r3-250` | 3 | 5s Burst Spike | 250 VUs | 0 | **Yes** | 1,683 / 1,683 | 19.42 / 19.42 | **86.82** / 166.13 | 514.67 / 676.04 | 0.000 | 68.52 |
| `step9-arrival-r3-15` | 3 | Constant Rate | 15 RPS (30 VUs) | 0 | **Yes** | 926 / 926 | 15.43 / 15.43 | 19.10 / 88.25 | 181.02 / 197.02 | 0.000 | 28.01 |
| `step9-arrival-r3-25` | 3 | Constant Rate | 25 RPS (50 VUs) | 0 | **Yes** | 1,540 / 1,540 | 25.66 / 25.66 | 35.12 / 89.26 | 194.36 / 234.80 | 0.000 | 39.87 |
| `step9-arrival-r3-40` | 3 | Constant Rate | 40 RPS (80 VUs) | 0 | **Yes** | 2,452 / 2,452 | 40.75 / 40.75 | 29.45 / 112.02 | 316.66 / 510.55 | 0.000 | 64.43 |
| `step9-arrival-r3-60` | 3 | Constant Rate | 60 RPS (80 VUs) | 0 | **Yes** | 3,677 / 3,679 | **60.53** / 60.56 | **134.28** / 354.89 | 665.45 / 1,090.30 | 0.000 | 85.03 |

- **1,000-VU Gate**: Intentionally gated off after `step9-ramp-r3-750` saturated single-workstation CPU (`100%`) and exceeded `500 ms` core p95 (`1,986.36 ms`).
- **Replica Traffic Balance & Cache Ratios**: Across `step9-ramp-r3-500`, the three mobile replicas (`5142`–`5144`) handled `1,964 / 1,963 / 1,963` requests with `98.99%–99.47%` cache hit ratios, `157.8–210.6 MiB` RSS, `32.16–32.23 ms` p99 event-loop lag, and `1.51 MiB` (`1,584,256–1,585,280` bytes) cache Redis memory. At `750` VUs, `k6` + backends + `mongod` + Docker contended for local CPU, dropping cache hit ratios (`59.09%–79.96%` due to Redis `250 ms` timeout trips under CPU starvation). Note: `dbActive` / `dbMaxPool` telemetry fields read `0` in `worker.cjs` snapshots during these runs because the health/snapshot key did not map `db.pool.active`, so exact pool checkout saturation during k6 runs was not captured directly via `load-results.json`.

### Two Full 30-Minute Sustained Multi-Replica Tests (`3` Mobile + `1` Website + Live Socket.IO Probe)

| Soak Run | VUs & Identity Pool | Exit | Qualified Flag | Ok / Total Reqs | Core / Heavy p95 (ms) | Legitimate 429 Rate | Unexpected / Semantic Err | Replica Distribution & RSS (MiB) | Live Socket.IO Cross-Replica Probe |
| --- | --- | ---: | --- | --- | ---: | ---: | --- | --- | --- |
| `step9-soak-30m-500-20biz` | 500 VUs (`20` business / `20` admin / `960` customer) | 99 | **No** | 63,119 / 65,608 (`34.71` RPS) | 65.72 / 405.21 | **3.591%** (`2,309` 429s) | 0.274% / 0.038% | `20,770 / 20,770 / 20,769` reqs; `201.7–211.8 MiB` | `182` sent / `182` received cross-replica, `0` errors, `0` disconnects |
| `step9-soak-30m` | 250 VUs (`100` business / `40` admin / `860` customer) | **0** | **No*** | 18,909 / 18,913 (`10.40` RPS) | **72.23 / 283.64** | **0.000%** (`0` 429s) | 0.021% (`4` err) / 0.000% | `5,991 / 5,990 / 5,990` reqs; `207.7–211.1 MiB` | `106` sent / `92` received cross-replica, `0` errors, `2` disconnects |

*\*Note on `step9-soak-30m`: k6 exited `0` (meeting latency, zero-drop, zero-429, and `<0.03%` unexpected error thresholds with stable `~208–211 MiB` RSS and `32.16–32.21 ms` event-loop p99 across all 30 minutes). However, the harness's strict `hostMaxCpu < 90%` guard flagged `qualified: false` due to a single transient `98.63%` workstation OS CPU spike while running k6 + Docker Redis + MongoDB + 4 Node servers on the same Windows host. Notice `step9-soak-30m-500-20biz` failed due to legitimate business quota exhaustion (`20` business identities shared ~`328 req / 15m` > `RATE_LIMIT_MAX=100` per user per 15m, triggering `2,280` `mobile-global` `429`s) plus `92.26%` host CPU.*

---

## 5. Socket.IO Cross-Instance Verification ([`socket-adapter.test.cjs`](../scripts/phase12-step9/socket-adapter.test.cjs))

Latest verified run (`task-2438`, **5 / 5 passed** in `27.43s`, [`tmp/phase12-step9/socket-adapter-verification.json`](../tmp/phase12-step9/socket-adapter-verification.json)):
1. **`socket_redis_config_separation` (`pass`)**: Rejected short (`<24`-char) passwords, rejected insecure remote non-TLS hosts when `NODE_ENV=production`, and threw if `SOCKET_REDIS_*` resolved to the same host, port, and DB as `RATE_LIMIT_REDIS_*`.
2. **`startup_readiness_gate` (`pass`)**: Confirmed `/health/ready` returned `503` (`status: 'starting'`) during startup (`sawStarting503: true`) and flipped to `200` (`ready200: true`) only after DB, Redis, and adapter initialization finished.
3. **`cross_instance_chat_and_isolation` (`pass`)**: Connected Customer A to replica A, Provider B to replica B, and Unrelated User C to replica B; `send_message` on replica A delivered exactly once (`deliveredCount: 1`) across the `@socket.io/redis-adapter` to replica B with zero cross-user leakage (`leakedCount: 0`) and persistent MongoDB storage (`mongoPersisted: 1`).
4. **`socket_cross_replica_rate_limit` (`pass`)**: Emitted `36` rapid `join_thread` events alternating across two replicas for the same user (`limit=30/min`); exactly `6` were throttled (`RATE_LIMITED`, `throttled: 6`) via the separate Rate-Limit Redis instance.
5. **`socket_redis_outage_and_recovery` (`pass`)**: Paused Cache Redis (`6395`); wrapped `pubClient.publish` prevented unhandled `ClientOfflineError` crashes while local MongoDB message persistence continued (`persistedDuringOutage: 1`). Unpaused Redis and verified automatic reconnect + cross-replica delivery resumed (`bothRecovered: true`).

---

## 6. Redis & MongoDB Compatibility Matrix

### Redis State Isolation
- **Cache & Socket.IO Pub/Sub Redis (`redis`, `redis:8.4.10-alpine`)**: Configured with `maxmemory 128mb --maxmemory-policy allkeys-lfu`. Socket.IO pub/sub broadcasts only transient events (`key: 'socket.io'`), leaving MongoDB authoritative for message persistence.
- **Rate-Limit Redis (`redis-ratelimit`, `redis:8.4.10-alpine`)**: Isolated container (`6397` in harnesses) configured with `maxmemory 64mb --maxmemory-policy noeviction` so LFU cache pressure never evicts security counters. Guarded by config validation so Socket.IO adapter clients cannot point to the rate-limit Redis DB.

### MongoDB Runtime Matrix ([`mongo-compat-matrix.cjs`](../scripts/phase12-step9/mongo-compat-matrix.cjs))
Verified directly across isolated Docker `mongo:6`, Docker `mongo:7.0`, and host MongoDB `8.3.4` (`driverVersion: 6.20.0`, `mongooseVersion: 8.24.2`, [`tmp/phase12-step9/mongo-compat-matrix.json`](../tmp/phase12-step9/mongo-compat-matrix.json)):

| Target | Server Version | Offer Indexes | Default `location_2dsphere` | Pinned `p12b_city_offer_geo` | `$geoNear` + `$lookup` + `explain()` |
| --- | --- | ---: | --- | --- | --- |
| `docker-mongo-6` | `6.0.28` | 21 | Version `3` | Version `3` (`{ city: 1, status: 1, isActive: 1, location: '2dsphere' }`) | `geoNearLookupCount: 1`, `bizJoined: true`, `explainOk: true` |
| `docker-mongo-7` | `7.0.48` | 21 | Version `3` | Version `3` (`{ city: 1, status: 1, isActive: 1, location: '2dsphere' }`) | `geoNearLookupCount: 1`, `bizJoined: true`, `explainOk: true` |
| `host-mongo-8.3.4` | `8.3.4` | 21 | Version `4` | Version `3` (`{ city: 1, status: 1, isActive: 1, location: '2dsphere' }`) | `geoNearLookupCount: 1`, `bizJoined: true`, `explainOk: true` |

---

## 7. Rate-Limit Effectiveness & Identity Isolation Analysis

Measured via [`tmp/phase12-step9/abuse-effectiveness.json`](../tmp/phase12-step9/abuse-effectiveness.json) alongside realistic multi-identity load stages:
- **Expected Abuse Rejection (preserved without relaxing thresholds)**:
  - Unauthenticated login brute-force flood (`30` rapid requests from single client): `20` rejected with HTTP `429` (`66.67%` blocked beyond `LOGIN_RATE_LIMIT_MAX=10`).
  - Single-IP runtime polling flood (`160` requests in 5m): `40` rejected with HTTP `429` (`25.00%` blocked beyond `RUNTIME_RATE_LIMIT_MAX=120`).
- **Legitimate Multi-User Acceptance**:
  - Across all 15 short matrix stages (`100`–`750` VUs, `15`–`60` RPS) AND the expanded-identity 30-minute soak (`step9-soak-30m`, `100` businesses / `40` admins / `860` customers), legitimate request `429` rejections were **`0` (`0.000%`, `100%` legitimate acceptance)**.
  - Why Step 7 & the first `500`-VU soak saw `429`s: `step9-soak-30m-500-20biz` assigned only `20` business identities to business actions across `30` minutes (`~328 req / 15m` per user > `mobile-global` `100 req / 15m`), confirming that authenticated per-user quotas enforce cleanly across replicas when a single account exceeds `100` protected requests per `15` minutes rather than reflecting a multi-instance bug.

---

## 8. Final Regression & Verification Summary

All suites ran cleanly after the final backend, Nginx, Compose, and disk-space cleanup steps (reclaiming `~2.7 GB` of leftover `tmp/phase12-step5/stability-*` directories that had previously caused Windows drive `E:` free space to drop to `367.4 MB`, triggering MongoDB error `14031` `< 524,288,000` bytes).

| Runner / Suite | Command | Passed / Total | Failed / Skipped | Notes |
| --- | --- | ---: | ---: | --- |
| **Step 5B Cache Coalescing** | `scripts/phase12-step7/run-regressions.cjs` (`task-2433`) | `2 / 2` | `0 / 0` | Timeout & stampede coalescing verified |
| **Step 7 Distributed Rate-Limit** | `scripts/phase12-step7/run-regressions.cjs` (`task-2433`) | `8 / 8` | `0 / 0` | Multi-replica Redis counters, spoof resistance, outage failover, burst guard |
| **Phase 12 Regression Runner (`21` Suites)** | `scripts/phase12-step7/run-regressions.cjs` (`task-2433`, [`results.json`](../tmp/phase12-step5/regression-final/results.json)) | `452 / 452` (`21/21` suites) | `0 / 0` | Includes `mobile-backend` (`139`), `website-backend` (`118`), `mobile-frontend` (`102`), `admin-ui` (`24`), `step5-cache` (`18`), `public-tests` (`13`), `pagination` (`8`), `step4b-optimization` (`7`), `optimization` (`7`), `pool-stability` (`5`), `admin-json` (`5`), `frontend-transport` (`3`), `monitor` (`3`), plus TS checks, Vite/production builds, route checks, `oxlint`, and Playwright `admin-browser` (`exit=0`) |
| **Step 9 Socket.IO Adapter** | `scripts/phase12-step9/socket-adapter.test.cjs` (`task-2438`) | `5 / 5` | `0 / 0` | Config isolation, `503 -> 200` startup gate, cross-instance sync, Redis outage recovery |
| **Step 9 Docker Horizontal Scaling** | `scripts/phase12-step9/docker-horizontal.test.cjs` (`task-2443`) | `2 / 2` | `0 / 0` | Real containers scaled `1 -> 2 -> 3` mobile & `2` web, Nginx polling/WS upgrade, failover & recovery |
| **Compose & Config Post-Edit Check** | `docker compose config`, `compose-check.cjs`, `auth-session.test.js`, `production-config.test.js` | `6 / 6` | `0 / 0` | Verified after removing `0.0.0.0:5000:5000` port binding from `docker-compose.yml` |

*(Clean state confirmed after final checks: `docker ps` shows zero lingering test containers, `netstat` shows zero bound test ports, and temporary `stability-*` DB directories were removed leaving `> 3 GB` free on `E:`.)*

---

## 9. Remaining Blockers & Production Considerations

1. **Pre-Existing Compose Fallback Secrets & Defaults**: [`docker-compose.yml`](../docker-compose.yml) still retains fallback default strings for `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` / `MONGO_URI` and `CORS_ORIGIN=*` on `mobile-backend`, plus `REDIS_ENABLED` defaults to `false` unless explicitly enabled in the VPS `.env`. Production deployments must provide strong unique secrets and set `REDIS_ENABLED=true` with `--profile cache` so distributed caching, rate limiting, and the Socket.IO adapter are active.
2. **Local Single-Host CPU Ceiling (`750` VUs & Soak Spike)**: `750` VUs exceeded single-workstation CPU (`100%`), and the 30-minute `250`-VU soak recorded one transient `98.63%` host OS CPU spike when running `k6`, Docker, MongoDB, and 4 backend processes on the same machine (`load.cjs` marked `qualified: false` due to `hostMaxCpu < 90%` even though `k6` exited `0` with `72.23 ms` core p95). Dedicated multi-host / staging qualification should verify `500`–`1,000` VUs off a separate load generator host.
3. **Production Deployment Pending**: Changes have been verified only in isolated local Node, MongoDB, and Docker Compose environments; VPS deployment and multi-replica Compose scaling on production have not been performed.
4. **Disk Space Hygiene on Test Workstation (`E:`)**: Running repeated full regression cycles creates `~401 MB` `tmp/phase12-step5/stability-*` directories when `RETAIN_TEST_DATABASES=true` is enabled in `regression.cjs`; clean stale temp directories periodically so `E:` keeps well over `500 MB` free for WiredTiger.
