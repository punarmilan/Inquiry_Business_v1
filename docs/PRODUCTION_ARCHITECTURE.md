# InquiryExperts Production Architecture

**Status:** `VERIFIED` (local Dockerfiles, Compose, Nginx gateway, monitoring & renderer verified locally; VPS deployment `PENDING APPROVAL`)

---

## 1. Service Topology & Domain Mapping

All public traffic enters the Hostinger VPS (`187.127.132.81`) through the host TLS edge reverse proxy (`ports 80/443`) and proxies only over loopback (`127.0.0.1:8088` production, `127.0.0.1:8089` staging, `127.0.0.1:3005` monitoring) into Docker internal networks.

| Owner DNS Record | Role | Host Edge Upstream | Docker Internal Upstream |
| --- | --- | --- | --- |
| `inquiry.business` | Public Marketing Website | `127.0.0.1:8088` | `website-frontend:80` |
| `www.inquiry.business` | Canonical HTTPS Redirect (`301`) | Edge `301 -> https://inquiry.business$request_uri` | Also enforced in `nginx/nginx.conf` |
| `api.inquiry.business` | Mobile Backend REST + Socket.IO | `127.0.0.1:8088` | `mobile-backend:5000` |
| `admin.inquiry.business` | Admin Control Panel SPA | `127.0.0.1:8088` | `admin-frontend:80` |
| `webapi.inquiry.business` | Website & Admin Backend API | `127.0.0.1:8088` | `website-backend:5001` |
| `staging.inquiry.business` | Isolated Staging (`auth_basic` / CIDR gated) | `127.0.0.1:8089` | Separate `ie-staging` Compose project |
| `monitor.inquiry.business` | Grafana Dashboards (`auth_basic` + Grafana login) | `127.0.0.1:3005` | `grafana:3000` (`ie-production`) |

Legacy hyphenated hostnames (`app-api.inquiry.business`, `web-api.inquiry.business`) remain aliased inside `nginx/nginx.conf` for transition compatibility, while all production application defaults use `api.inquiry.business` and `webapi.inquiry.business`.

---

## 2. Container & Network Isolation

- **Docker Compose Base ([`docker-compose.yml`](../docker-compose.yml)):**
  - `gateway`: `nginx:alpine`, `127.0.0.1:8088:80`, `256m` RAM / `0.50` CPU, `init: true`, JSON log rotation (`10m x 3`), `server_tokens off`, gzip, `/internal/` & `/__internal/` blocked (`404`).
  - `mobile-backend`: Multi-stage Node 22 Alpine, non-root `USER node`, `512m` RAM / `1.0` CPU, `expose: ["5000"]`, `/health/ready` readiness check, `stop_grace_period: 15s`, `SHUTDOWN_TIMEOUT_MS=10000`.
  - `website-backend`: Multi-stage Node 22 Alpine, non-root `USER node`, `512m` RAM / `1.0` CPU, `expose: ["5001"]`, `/health/ready` readiness check, `stop_grace_period: 15s`.
  - `website-frontend` & `admin-frontend`: Multi-stage Node 22 build -> `nginx:alpine` static servers, `128m` RAM / `0.25` CPU, `expose: ["80"]` (no public ports `5012`/`5013`), `/index.html` no-store + immutable asset caching + `HEALTHCHECK`.
  - `redis` (cache + Socket.IO pub/sub): `redis:8.4.10-alpine` pinned `@sha256:`, `allkeys-lfu`, `128mb` maxmemory / `192m` limit, `protected-mode yes`, internal-only `cache-internal` network, `>=24`-char `REDIS_PASSWORD` enforced at entrypoint.
  - `redis-ratelimit` (security rate-limit counters): Separate `redis:8.4.10-alpine` pinned `@sha256:`, `noeviction`, `64mb` maxmemory / `96m` limit, internal-only `cache-internal` network, dedicated `RATE_LIMIT_REDIS_PASSWORD`.
  - Optional `mongodb` (`profiles: ["local-db"]`) and `ollama`/`ollama-model` (`profiles: ["local-ai"]`) are disabled by default for production Atlas + external/isolated AI deployments, preventing 5 GB OOM risk on the 8 GB VPS.
- **VPS Renderer ([`deploy/vps/render.cjs`](../deploy/vps/render.cjs)):**
  - Verified locally for both `staging` and `production` (`ALL_YAML_VALID=true`): merges `docker-compose.yml`, `docker-compose.monitoring.yml`, `nginx/nginx.conf`, and `monitoring/*` into standalone `compose.vps.json`, `gateway.vps.conf`, plus monitoring configs when enabled.
  - Excludes local `mongodb` and `ollama` by default on `2 vCPU / 8 GB RAM` VPS (`OLLAMA_PRESENT=False`), keeps `monitoring-private` internal, binds Grafana strictly to `127.0.0.1:3005`, and routes `website-backend` Alertmanager queries over `http://alertmanager:9093`.
  - **Lightweight Staging Budget (`1,248 MiB` total):** In `staging` (`ENABLE_STAGING_MONITORING` unset/`false`), disables duplicate `prometheus`, `grafana`, `alertmanager`, and `metrics-collector` containers and sets compact limits (`mobile-backend` `384m` x1, `website-backend` `384m` x1, `gateway` `128m`, `website-frontend` `64m`, `admin-frontend` `64m`, `redis` `128m`, `redis-ratelimit` `96m`) so staging fits safely inside the VPS's `~2.8 GB` observed free headroom alongside production without starving unrelated containers. `website/admin-frontend/src/api/client.ts` resolves `https://webapi.staging.inquiry.business` automatically when served on `admin.staging.inquiry.business`, enabling single-build artifact promotion.

---

## 3. Staging vs Production Separation

| Dimension | Staging (`ie-staging`) | Production (`ie-production`) |
| --- | --- | --- |
| Project & Paths | `/srv/inquiry/staging`, `/etc/inquiry/staging/runtime.env` | `/srv/inquiry/production`, `/etc/inquiry/production/runtime.env` |
| Database | Separate sandbox MongoDB Atlas DB & credentials | Live MongoDB Atlas DB & dedicated prod user |
| Redis & Cache Namespace | Separate `redis` / `redis-ratelimit` containers, `ie-staging` namespace | Dedicated `redis` / `redis-ratelimit` containers, `inquiryexperts-prod` namespace |
| Gateway Loopback Port | `127.0.0.1:8089:80` | `127.0.0.1:8088:80` |
| Payment & OTP Guard | Enforced `rzp_test_*` & isolated webhook (`check-staging.cjs`) | `rzp_live_*` & production SMS/OTP provider |
| External Exposure | Host Nginx `auth_basic` + CIDR restriction + `noindex` | Public HTTPS on app/API hosts; `auth_basic` on `monitor.inquiry.business` |
