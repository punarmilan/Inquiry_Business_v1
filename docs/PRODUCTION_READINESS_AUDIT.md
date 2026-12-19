# InquiryExperts Production Readiness Audit

**Audit Date:** 2026-12-19  
**Repository:** `C:\Worknai Project\Inquiry_Business_v1` (remote `https://github.com/punarmilan/Inquiry_Business_v1.git`)  
**Decision:** **NO-GO for immediate production cutover** — local application fixes, domain alignment, Dockerfiles, Nginx gateway, CI/CD workflow, and backup/rollback tooling are verified locally, while live VPS TLS SANs/edge vhosts (`api.`, `webapi.`, `staging.`, `monitor.`), Redis/Docker soak verification, Atlas backups + restore rehearsal, secret rotation, and co-hosted VPS contention (`Lovenzea` crash loop) remain gated on VPS execution and owner approvals.

---

## 1. Repository & Infrastructure Discovery (Phase 1)

| Area | Status | Observed Evidence |
| --- | --- | --- |
| Application Architecture | `VERIFIED` | Two Express/Node 22 APIs (`mobile/backend` port `5000` with Socket.IO; `website/backend` port `5001`), two Vite/React SPAs (`website/frontend` marketing site; `website/admin-frontend` Admin Center), Expo SDK 57 React Native Android app (`mobile/frontend`), shared package `packages/cache-core` (`@inquiryexperts/cache-core`). No duplicate backend services needed. |
| Phase 12A–12B Hardening Presence | `VERIFIED` | Confirmed present: cursor pagination, geospatial/compound indexes (`0` schema conflicts in `scripts/phase12/audit-indexes.cjs`), `readTimeout.js` (`maxTimeMS`), `db.js` pool budgeting + readiness gate (`/health/ready`), `shutdown.js` graceful drain, `packages/cache-core` (`burstGuard`, Redis cache, separate `redis-ratelimit`), JWT `jti` claim (`tokens.js`), `assertProductionReadiness` (`env.js`), Prometheus `/internal/metrics`. |
| Loading / Lagging / Hanging Audit | `VERIFIED` | Inspected & fixed: (1) `.env.local` vs `.env` precedence without `override: true`, (2) `hideTabBarOnScroll.ts` `resetPending` guard + `StitchTabBar.tsx` `useEffect` move stopping scroll bridge thrashing, (3) `useHyperlocalLocation.ts` `refreshStoredLocation(preloadedCities?)` eliminating duplicate `/cities` calls and redundant `AsyncStorage` writes, (4) `mobile/frontend/src/services/api.ts` bounded timeouts (`8s` UI runtime, `15s` GET, `90s` write) and single-flight refresh. |
| Local Laptop Toolchain | `VERIFIED` | `node v26.15.1`, `npm 11.21.3`, `ssh`/`scp` (`OpenSSH`), `.local-mongo/bin/mongod.exe`. Missing on this laptop: `docker`, `nginx`, `trivy`, `pwsh`. |
| Old Laptop Fixture Baseline | `FAILED` / `BLOCKED` | Gitignored `tmp/phase12-{2,4,4b,5,5b}` fixtures from lost `E:` drive are absent on this laptop; historical `docker-compose.monitoring.yml` & three snapshot-comparison tests reference them. |
| Target Hostinger VPS (`187.127.132.81`) | `BLOCKED` (direct SSH not run autonomously; prior operator logs) | Prior operator-supplied SSH output: Ubuntu 24.04 LTS, **2 vCPU / 8 GB RAM** (~2.8 GB free RAM, 0 swap, 43 GB free disk) — *supersedes* the 4 vCPU / 16 GB RAM assumption in `docs/PRODUCTION_VPS_DEPLOYMENT_READINESS_REPORT.md`. Co-hosted `Lovenzea` systemd service has >32,647 restarts saturating CPU to 99–100%. Direct SSH inspection & backup checks remain pending operator execution. |

---

## 2. Architecture & Domain Gap Fixed Locally

- **DNS vs Repo Mismatch:** Owner DNS uses `api.inquiry.business` and `webapi.inquiry.business` (plus `staging.inquiry.business` and `monitor.inquiry.business`). Repo defaults previously pointed to `app-api.inquiry.business` and `web-api.inquiry.business`, both of which return `NXDOMAIN`.
- **Resolutions Applied:**
  - Updated `mobile/frontend/src/services/api.ts` `FALLBACK_API_BASE_URL` to `https://api.inquiry.business`.
  - Updated `website/frontend/Dockerfile` and `website/admin-frontend/Dockerfile` `VITE_API_BASE_URL` defaults to `https://webapi.inquiry.business`.
  - Updated `nginx/nginx.conf` to accept `api.inquiry.business` & `webapi.inquiry.business` alongside legacy `app-api.` & `web-api.`, added canonical `www.inquiry.business -> https://inquiry.business` redirect, compression, and security headers.
  - Hardened `docker-compose.yml` (`127.0.0.1:8088:80`, removed public `5012`/`5013` ports, gated optional `mongodb`/`ollama` under profiles to avoid 5 GB OOM on 8 GB VPS).
  - Hardened `mobile/backend/Dockerfile` & `website/backend/Dockerfile` to multi-stage builds running as non-root `USER node`.

---

## 3. Remaining Owner Actions & Blockers Before Cutover

1. **VPS Read-Only Inspection & Co-Hosted Service Decision:** Run VPS inspection over SSH (`root@187.127.132.81`) and explicitly approve/reject stopping the crashing `Lovenzea` systemd unit.
2. **TLS & Edge Reverse Proxy Update on VPS:** Issue/expand Let's Encrypt certificate SANs to cover `api.inquiry.business`, `webapi.inquiry.business`, `staging.inquiry.business`, and `monitor.inquiry.business` (currently serving fallback `CN=lovenzea.com` / LovenZea HTML!), and configure `deploy/vps/edge.production.conf` + `edge.staging.conf`.
3. **Credential Rotation & GitHub Secrets:** Rotate MongoDB Atlas, JWT/OTP secrets, Docker Hub PAT, Razorpay live/test keys, Cloudinary, and Grafana admin credentials per `docs/SECURITY_VERIFICATION_REPORT.md`; provision GitHub Environments (`candidate-build`, `staging`, `production`) and secrets.
4. **Database Backup + Isolated Restore Verification:** Execute `deploy/vps/db-backup-restore.sh` (`backup` + `verify-restore`) on VPS against an isolated test DB prior to cutover.
5. **Docker/Redis Candidate Qualification:** Deploy isolated staging/candidate on VPS (`deploy/vps/compose.candidate.yml` / `release.sh`) and run Redis cache, rate-limit, Socket.IO, and pool checks in real Docker containers.
