# Phase 12A Step 10C — Complete Live Monitoring Integration

**Date:** 16 December 2026 (Asia/Kolkata; raw JSON timestamps in UTC).
**Project root:** `E:/Worknai Projects/InquiryExperts`.
**Evidence workspace (C:):** `C:/InquiryExperts-TestWorkspace/` (zero build/test artifacts added to `E:`).
**Baseline reference:** [`PHASE12A_STEP10_MONITORING_OBSERVABILITY_REPORT.md`](PHASE12A_STEP10_MONITORING_OBSERVABILITY_REPORT.md) (`492` unique baseline cases).

**Verdict: Step 10C Live Monitoring Integration COMPLETE — standalone development backends (`mobile-backend` `:5000`, `website-backend` `:5001`) now expose protected `/internal/metrics` scraped cleanly by Prometheus (`mobile-backend-dev` and `website-backend-dev` `up`), MongoDB Atlas (`punebus.gvc7kqy.mongodb.net`) pool/latency/read-only `dbStats` telemetry and privacy-preserving live user/session metrics flow end-to-end into Prometheus, Alertmanager, and the Admin Panel `System Monitoring` page (`/monitoring`), and all 7 Admin Panel monitoring tabs passed authenticated Playwright verification (`0` page errors, `0` leaked secrets). Full Step 10 completion remains INCOMPLETE pending E: Docker image builds and multi-stage monitored k6 load qualification.**

---

## 1. Completed Implementation Summary

1. **Task 1 — Live Standalone Backend Metrics & Deduplicated Prometheus Discovery**:
   - Updated [`mobile/backend/src/config/observability.js`](../mobile/backend/src/config/observability.js) and [`website/backend/src/config/observability.js`](../website/backend/src/config/observability.js) so non-test `development` servers automatically read the local Step 10 token (`tmp/phase12-step10/private/metrics-token`, unless `MONITORING_ENABLED=false`) and expose authenticated `/internal/metrics` (`404` when unauthenticated or in `NODE_ENV=test` without opt-in; `200` with bearer token).
   - Added `mergeLocalDevBackends` in [`monitoring/discovery.cjs`](../monitoring/discovery.cjs) and loopback probing in [`monitoring/host-agent.cjs`](../monitoring/host-agent.cjs) (`probeLocalDevServices`), writing `host.docker.internal:5000` (`mobile-backend-dev`) and `host.docker.internal:5001` (`website-backend-dev`) to `tmp/phase12-step10/runtime/targets/backends.json` **only** when Docker Compose containers for that service are absent, preventing duplicate scraping and keeping `/internal/` denied on Nginx.
2. **Task 2 — MongoDB Atlas Development Monitoring**:
   - Confirmed both dev `.env` files target MongoDB Atlas (`mongodb+srv://***@punebus.gvc7kqy.mongodb.net`, DB `kaamsaathi`), not stopped local `127.0.0.1:27039`.
   - Kept [`host-agent.cjs`](../monitoring/host-agent.cjs) strictly read-only on local URIs without putting Atlas credentials in `host-agent.json`. Instead, with `observability.enabled = true`, Mongoose `monitorCommands: true` captures real Atlas query latencies (`inquiry_mongo_command_duration_seconds_bucket`), CMAP listeners capture pool checkouts/waiters/timeouts (`inquiry_mongo_pool_*`, `inquiry_mongo_available = 1`), and a 60s background refresher executes lightweight read-only `db.command({ dbStats: 1, scale: 1 }, { maxTimeMS: 1500 })` (`inquiry_mongo_db_storage_bytes{kind="data|storage|indexes"}`), touching zero customer documents.
3. **Task 3 — Redis Configuration & Honest Status Reporting**:
   - Verified `REDIS_ENABLED`, `RATE_LIMIT_REDIS_ENABLED`, and `SOCKET_REDIS_ENABLED` are `false` in the local development backends (intentional; local dev does not keep Redis containers running by default). Left application Redis settings untouched and surfaced `inquiry_redis_enabled == 0` / `inquiry_redis_available == 0` so both Prometheus and the Admin UI explicitly classify Redis and Socket.IO Redis Adapter as **`Disabled`** (`cacheHitRatioPercent: null`), never displaying `0%` or `Healthy`.
4. **Task 4 — Socket.IO Live Metrics**:
   - Verified `socketConnected`, `socketDisconnected`, `auth`, `send_message`, `adapter_publish`, and `rate_limited` hooks in [`mobile/backend/src/socket/index.js`](../mobile/backend/src/socket/index.js) and [`mobile/backend/src/config/redisSocket.js`](../mobile/backend/src/config/redisSocket.js), added `join_thread` and `mark_read` success/error event tracking, and exposed connect/disconnect, delivery, and adapter reconnect metrics in the Admin `Socket.IO` tab.
5. **Task 5 — Admin Monitoring Dashboard Enhancements**:
   - Preserved the existing layout, teal/indigo palette, and 7 fixed tabs in [`MonitoringPage.tsx`](../website/admin-frontend/src/pages/MonitoringPage.tsx) (`System`, `Backend`, `Database`, `Redis`, `Containers`, `Socket.IO`, `Load & capacity`).
   - Added [`GET /monitoring/overview`](../website/backend/src/routes/monitoringRoutes.js) + `readOverview()` in [`monitoringService.js`](../website/backend/src/services/monitoringService.js) and allowlisted `?range=15m|30m|1h|6h` filtering (`400` on unsupported params/ranges).
   - Added overall health banner, per-component badges explicitly distinguishing **`Healthy`**, **`Warning`**, **`Critical`**, **`Offline`**, **`Disabled`**, **`No Data`**, and **`Stale Data`**, CPU/RAM/Disk/API p95/RPS/DB/Redis/Alerts KPI cards, auto-refresh toggle (`30s`/paused), manual refresh, and last-updated timestamp.
6. **Task 6 — Privacy-Preserving Live User & Session Monitoring**:
   - Added SHA-256 hashed 15-minute sliding-window tracking (`recordAuthenticatedActor`, capped at `20,000` entries) in [`mobile/backend/src/config/observability.js`](../mobile/backend/src/config/observability.js) and [`website/backend/src/config/observability.js`](../website/backend/src/config/observability.js), wired into [`mobile/backend/src/middleware/auth.js`](../mobile/backend/src/middleware/auth.js) and [`website/backend/src/middleware/auth.js`](../website/backend/src/middleware/auth.js):
     - `inquiry_active_authenticated_users{window="15m"}`: distinct real authenticated mobile users active within 15 minutes.
     - `inquiry_active_business_accounts{window="15m"}`: distinct real worker/provider/business accounts active within 15 minutes.
     - `inquiry_active_authenticated_admins{window="15m"}`: distinct verified admins active within 15 minutes.
     - `inquiry_active_sessions{window="active_refresh_tokens"}`: 60s cached count of unexpired, non-revoked `RefreshToken` records in Atlas.
     - Synthetic load tagged `x-inquiry-load-test: true` is excluded, keeping real user metrics separated from `inquiry_load_virtual_users` (k6) and `inquiry_historical_benchmark_*`. Zero PII is stored or exported.
7. **Task 7 — Alertmanager Integration & Optional Notification Templates**:
   - Live `/monitoring/overview` pulls all 22 rules (`/api/v1/rules?type=alert`) and Alertmanager alert states (`/api/v2/alerts`), displaying active critical/warning counts, affected service/instance, `activeAt` timestamp, Alertmanager state, and an expandable 22-rule health list.
   - Left live [`monitoring/alertmanager.yml`](../monitoring/alertmanager.yml) strictly on `receiver: local-only` and added a non-sending reference template at [`monitoring/alertmanager.notifications.example.yml`](../monitoring/alertmanager.notifications.example.yml) covering Email (SMTP), Slack, and Webhook receivers.

---

## 2. Actual Live Metrics & Service Availability (Verified Post-Final-Edit)

Observed via live `monitoringService.readOverview()`, Prometheus (`http://127.0.0.1:9095`), Grafana (`http://127.0.0.1:3005`), and Alertmanager (`http://127.0.0.1:9096`):

| Service / Target | URL / Instance | Health / Availability | Notes |
| --- | --- | --- | --- |
| **Mobile Backend (Dev)** | `http://host.docker.internal:5000/internal/metrics` (`mobile-backend-dev`) | **UP** (`200` with bearer token; `404` unauth) | Connected to Atlas `kaamsaathi` (`maxPoolSize=30`) |
| **Website Backend (Dev)** | `http://host.docker.internal:5001/internal/metrics` (`website-backend-dev`) | **UP** (`200` with bearer token; `404` unauth) | Connected to Atlas `kaamsaathi` (`maxPoolSize=20`), `/monitoring/*` `401` unauth |
| **Prometheus (`v3.17.0`)** | `http://127.0.0.1:9095` (`localhost:9090`) | **UP & Healthy** (`200`) | All `4` active targets (`mobile-backend-dev`, `website-backend-dev`, `metrics-collector:9400`, `prometheus`) `up` |
| **Grafana (`13.4.0`)** | `http://127.0.0.1:3005` | **UP & Healthy** (`200`, DB `ok`) | Prometheus datasource health: `OK` (`Successfully queried the Prometheus API.`); 7 dashboards `200` |
| **Alertmanager (`v0.35.1`)** | `http://127.0.0.1:9096` | **UP & Healthy** (`200`, `ready`) | Connected to Prometheus (`http://alertmanager:9093/api/v2/alerts`), `local-only` receiver |
| **Metrics Collector + Host Agent** | `metrics-collector:9400` + Windows `host-agent.cjs` | **UP & Healthy** (`collectorAgeSeconds: 10`) | Exposes live Windows CPU/RAM/disk + container telemetry |
| **Redis (Cache / RL / Socket)** | `REDIS_ENABLED=false` | **Disabled** | Intentionally disabled in local dev `.env`; reported cleanly as `Disabled` |
| **Docker Compose Gateway / Backends** | `inquiryexperts` app stack | **Stopped** | Not running; standalone dev backends on `:5000`/`:5001` are monitored instead |

**Sampled Live Overview Values**:
- `statuses`: `overall: Critical` (due to host `E:` low disk), `host: Critical`, `backend: Healthy` (`2 / 2 up`), `database: Healthy`, `redis: Disabled`, `socketAdapter: Disabled`
- Host resources: `cpuPercent: 16.4%` (`18.3%–40.5%` observed across scrapes), `memoryPercent: 85.9%` (`14.41 GB / 16.78 GB`), `diskUsedPercent: 96.2%` (`5.11 GB` / `4.76 GiB` free on `E:` of `125.32 GiB`)
- Backend & Atlas: `apiP95Ms: 46.9 ms` (`23.6 ms` during browser E2E), `successfulRps: 0.01–0.05 req/s`, `mongoQueryP95Ms: 24 ms` (`aggregate 220 ms`, `find 16 ms`, `ping 8 ms` on Atlas), `poolMax: 50` (`poolCheckedOut: 0`), Atlas `dbStats`: `data: 6,696,988` bytes, `indexes: 5,025,792` bytes, `storage: 9,555,968` bytes
- Live users & connections: `activeUsers15m: 0`, `activeBusinesses15m: 0`, `activeAdmins15m: 0` (becomes `1` when authenticated Admin calls `5001` directly), `activeSessions: 1`, `activeSockets: 0`

---

## 3. Active Alert Details & Investigation

All **22 rules** in [`monitoring/alerts.yml`](../monitoring/alerts.yml) report `health: "ok"` in Prometheus and sync cleanly to Alertmanager:
- **Resolved During Step 10C (`MissingReplicas`)**: Previously firing (`2` critical alerts) because `backends.json` was empty. Once [`host-agent.cjs`](../monitoring/host-agent.cjs) discovered `mobile-backend-dev` and `website-backend-dev`, both `MissingReplicas` alerts automatically resolved to `inactive`.
- **19 Inactive Rules**: `BackendDown`, `DatabaseUnavailable`, `RedisUnavailable`, `HostCpuWarning`, `HostCpuCritical`, `MemoryCritical`, `MemoryGrowth`, `ApiHighLatency`, `UnexpectedApiErrors`, `PoolSaturated`, `RateLimitRejectionsRequireInvestigation`, `SocketInstability`, `SocketAdapterUnavailable`, `MissingReplicas`, `MonitoringCollectorStale`, `MonitoringScrapeDown`, `ReplicaDiscoveryStale`, `ContainerMemoryWarning`, `ContainerMemoryCritical`.
- **3 Real Firing Alerts (Synced to Alertmanager `active`)**:
  1. `DiskCritical` (`critical`, `metrics-collector:9400`, active since `04:42:55Z` UTC): Real workspace condition — `E:` has `4.76 GiB` free (`3.8%` remaining, below `5%` critical threshold).
  2. `DiskWarning` (`warning`, `metrics-collector:9400`, active since `04:42:55Z` UTC): Companion warning (`< 15%` free).
  3. `MemoryWarning` (`warning`, `metrics-collector:9400`, active since `04:42:55Z` UTC): Real host RAM pressure (`85.9%`–`93.9%` across `16 GiB` RAM running Node servers, Docker Desktop WSL VM, and headless Chromium checks, above `80%` threshold).

---

## 4. Modified & Added Files

*(All existing local monitoring usernames and passwords were preserved untouched in git-ignored files; zero secrets committed.)*
- [`mobile/backend/src/config/observability.js`](../mobile/backend/src/config/observability.js): Auto-enable dev loopback `/internal/metrics` via local token file, 60s cached Atlas `dbStats` (`inquiry_mongo_db_storage_bytes`), `RefreshToken` count (`inquiry_active_sessions`), and 15m hashed actor windows (`inquiry_active_authenticated_users`, `inquiry_active_business_accounts`).
- [`website/backend/src/config/observability.js`](../website/backend/src/config/observability.js): Auto-enable dev `/internal/metrics`, 60s cached Atlas `dbStats`, and 15m hashed admin actor window (`inquiry_active_authenticated_admins`).
- [`mobile/backend/src/middleware/auth.js`](../mobile/backend/src/middleware/auth.js) & [`website/backend/src/middleware/auth.js`](../website/backend/src/middleware/auth.js): Record authenticated actor categories while excluding `x-inquiry-load-test: true` synthetic traffic.
- [`mobile/backend/src/socket/index.js`](../mobile/backend/src/socket/index.js): Added `join_thread` and `mark_read` success/error event metrics.
- [`monitoring/discovery.cjs`](../monitoring/discovery.cjs) & [`monitoring/host-agent.cjs`](../monitoring/host-agent.cjs): Added `mergeLocalDevBackends` and authenticated loopback probing so standalone `:5000`/`:5001` targets register only when Docker Compose containers are absent.
- [`monitoring/alertmanager.notifications.example.yml`](../monitoring/alertmanager.notifications.example.yml) *(added)*: Non-active Email/Slack/Webhook receiver reference template.
- [`website/backend/src/services/monitoringService.js`](../website/backend/src/services/monitoringService.js) & [`website/backend/src/routes/monitoringRoutes.js`](../website/backend/src/routes/monitoringRoutes.js): Added `GET /monitoring/overview`, `range` allowlist (`15m|30m|1h|6h`), Atlas/Socket/Redis queries, explicit status classification, and `31`-point default cap preservation.
- [`website/admin-frontend/src/pages/MonitoringPage.tsx`](../website/admin-frontend/src/pages/MonitoringPage.tsx): Upgraded Admin Monitoring UI with health summary KPIs, 7 explicit status states, live users/connections card, Alertmanager alert panel + 22-rule toggle, time-range selector, auto-refresh toggle, and `Disable`/`No Data` labeling.
- [`website/backend/tests/monitoring.test.js`](../website/backend/tests/monitoring.test.js) & [`scripts/phase12-step10/config.test.cjs`](../scripts/phase12-step10/config.test.cjs): Added tests for `/monitoring/overview`, `range` allowlisting, and `mergeLocalDevBackends` deduplication.
- [`scripts/phase12-step10/admin-monitoring.e2e.cjs`](../scripts/phase12-step10/admin-monitoring.e2e.cjs) *(added)*: Isolated C: Mongo + real JWT login + live Prometheus/Alertmanager browser E2E test capturing all 7 tabs.

---

## 5. Authentication Verification & Admin Panel Screenshots

- **Authentication Checks (`admin-monitoring.e2e.cjs` + live probes)**:
  - Unauthenticated visit to `http://localhost:5173/monitoring` redirected to `/login`.
  - Live `http://127.0.0.1:5001/monitoring/overview` and `/monitoring/system` returned `401 AUTH_TOKEN_MISSING` without bearer auth.
  - Live `http://127.0.0.1:5000/internal/metrics` and `5001/internal/metrics` returned `404` without valid bearer token and `200` with token.
  - Authenticated Admin login (`POST /auth/login -> 200`) rendered all 7 monitoring tabs against live Prometheus (`9095`) and Alertmanager (`9096`) with **`0` console/page errors** and **`0` leaked secrets**.
  - Grafana (`3005`), Prometheus (`9095`), and Alertmanager (`9096`) preserved existing local authentication (`401` anonymous; `200` authenticated).
- **Captured Admin Panel Screenshots (`C:/InquiryExperts-TestWorkspace/step10c-browser/`)**:
  - `C:/InquiryExperts-TestWorkspace/step10c-browser/tab-system.png` (`272,028` bytes)
  - `C:/InquiryExperts-TestWorkspace/step10c-browser/tab-backend.png` (`227,656` bytes)
  - `C:/InquiryExperts-TestWorkspace/step10c-browser/tab-database.png` (`235,615` bytes)
  - `C:/InquiryExperts-TestWorkspace/step10c-browser/tab-redis.png` (`216,923` bytes)
  - `C:/InquiryExperts-TestWorkspace/step10c-browser/tab-docker.png` (`239,702` bytes)
  - `C:/InquiryExperts-TestWorkspace/step10c-browser/tab-socket.png` (`201,395` bytes)
  - `C:/InquiryExperts-TestWorkspace/step10c-browser/tab-capacity.png` (`264,476` bytes)
  - Metadata log: `C:/InquiryExperts-TestWorkspace/step10c-browser/e2e-verification.json`

---

## 6. Storage-Safe Regression Results (vs 492-Test Step 10B Baseline)

Disk headroom preserved throughout on `C:` (`21.643 GiB` -> `19.992 GiB`) and `E:` (`4.760 GiB` -> `4.760 GiB`, zero growth). All temporary DBs/builds/logs ran inside `C:/InquiryExperts-TestWorkspace/`:

| Suite / Check | Passed / Total | Failed / Skipped | Notes |
| --- | ---: | ---: | --- |
| `mobile-backend` | `139 / 139` | `0 / 0` | `step10b-1797403278132` (`regression-results.json`) |
| `website-backend` (incl. `monitoring.test.js` `4/4` & Mongo `ui-campaign`) | `122 / 122` | `0 / 0` | After fixing initial `31`-point cap failure in `monitoringService.js` (`40 !== 31`) |
| `mobile-frontend` | `107 / 107` | `0 / 0` | `step10b-1797403278132` |
| `admin-frontend` (`dynamic-ui.test.cjs`) | `24 / 24` | `0 / 0` | `step10b-1797403278132` |
| `shared-light` (incl. `config.test.cjs`, `observability.test.cjs`, `app-metrics.test.cjs`, `semantic-diagnostics.test.cjs`) | `44 / 44` | `0 / 0` | `+1` test added in `config.test.cjs` |
| `public-tests` (Vitest) | `13 / 13` | `0 / 0` | `step10b-1797403278132` |
| `redis-cache-integration` (`--cache-only`) | `16 / 16` | `0 / 0` | `step10b-1797403790445` with cached `phase12-step5` Redis |
| `pagination-integration` (`--extras`) | `8 / 8` | `0 / 0` | `step10b-1797403398166` (`4` overlap `shared-light`) |
| `admin-json` (`--extras`) | `5 / 5` | `0 / 0` | `step10b-1797403398166` |
| `controller-integration` (`--more`) | `4 / 4` | `0 / 0` | `step10b-1797403482287` |
| `pool-stability` (`stability.test.cjs` standalone on `C:`) | `5 / 5` | `0 / 0` | Passed standalone after a transient `503 !== 200` on `Task 5` inside `--more` |
| **Reconciled Executed Cases (Step 10C)** | **`487` raw (`483` unique)** | **`0` in final runs** | Baseline `492` + `2` new (`494`); `--sockets` (`13`) and `cached-ui-and-catalog` (`2` raw / `1` net unique; `stopped-safety` in `--more` without Redis up) were not re-executed cleanly in this run |
| **TypeScript, Build, Lint, Route & Browser E2E** | **All Passed** | `0` failed | `admin-types`, `admin-build` (on `C:`), `public-types`, `public-build` (on `C:`), `mobile-types`, `admin-routes`, `oxlint` (`0` errors), `admin-browser`, `admin-monitoring.e2e.cjs` (`7/7` tabs) |

---

## 7. Remaining Monitoring Gaps & Storage Blockers

1. **Redis Cache / Rate-Limiter / Socket.IO Live Traffic Unavailable in Default Dev**: Local dev `.env` leaves `REDIS_ENABLED=false` and `SOCKET_REDIS_ENABLED=false`, so `Redis` and `Socket.IO` adapter panels accurately report `Disabled` unless a local/Compose Redis instance + app restart is enabled.
2. **Nginx Gateway Metrics Unavailable in Standalone Dev**: [`nginx/nginx.conf`](../nginx/nginx.conf) exposes `:8082/nginx_status` and upstream JSON logs only inside the Docker Compose topology, so `Containers` -> `Upstream failures` stays `No Data` outside Compose.
3. **Atlas Server-Level OS/Connections Not Exported**: `kaamsaathi` dev Atlas metrics come from backend Mongoose CMAP events + read-only `dbStats`; Atlas M0/cluster host metrics (`inquiry_mongodb_connections_current`, server RAM) stay local-only (`host-agent.cjs` checks local `27039`, so `database.prom` reports `0` for the stopped local instance while `inquiry_mongo_available == 1` confirms live Atlas connectivity).
4. **Live `k6` Load Metrics (`inquiry_load_*`)**: No active `k6` load stream runs in `monitoring-only`/dev mode; `LIVE virtual users (k6)` and `LIVE semantic failures` cleanly show `No Data` while `HISTORICAL` Step 9 panels stay separated.
5. **Storage Blockers on Drive `E:` (`4.76 GiB` free)**: Full Docker backend image builds (`4–8 GiB` planning budget above `2 GiB` reserve) and full monitored `5/100/250/500`-VU Docker scaling + `k6` load qualification remain blocked until `E:` disk headroom increases, keeping full Phase 12A Step 10 completion **INCOMPLETE**.
