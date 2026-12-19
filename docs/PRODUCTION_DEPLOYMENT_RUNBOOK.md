# Production Deployment Runbook

**Status:** `PENDING APPROVAL` (local artifacts ready; VPS prerequisites and owner cutover approval required before live changes).

---

## 1. Prerequisites Before First Release

1. **VPS Diagnostics & Co-Hosted Contention Check (Read-Only):**
   Verify CPU headroom and inspect whether the crashing `Lovenzea` systemd unit (>32,647 restarts) is redundant; obtain explicit owner approval before modifying any unrelated service.
2. **Provision Host Directories & Root Wrappers (Once on VPS as `root`):**
   - Install [`deploy/vps/release.sh`](../deploy/vps/release.sh) to `/usr/local/sbin/ie-release` (`chmod 750`).
   - Install [`deploy/vps/db-backup-restore.sh`](../deploy/vps/db-backup-restore.sh) to `/usr/local/sbin/ie-db-backup-restore` (`chmod 750`).
   - Create isolated staging/production directories:
     - `/srv/inquiry/staging/releases`, `/etc/inquiry/staging`, `/etc/ie-backup/staging.env`
     - `/srv/inquiry/production/releases`, `/etc/inquiry/production`, `/etc/ie-backup/production.env`
   - Populate secret files (`chmod 600` under `/etc/inquiry/<stage>/`): `runtime.env`, `prometheus-password`, `alertmanager-password`, `grafana-password`, `metrics-token`, `redis-password`, `ratelimit-password`, `notify-url`, plus bcrypt htpasswd files (`/etc/nginx/auth/staging.htpasswd`, `/etc/nginx/auth/monitor.htpasswd`).
3. **TLS Certificates & Host Edge Nginx:**
   - Obtain Let's Encrypt cert covering `inquiry.business`, `www.inquiry.business`, `api.inquiry.business`, `admin.inquiry.business`, `webapi.inquiry.business`, `monitor.inquiry.business` (and separate `ie-staging` cert for staging).
   - Back up `/etc/nginx/` before installing [`deploy/vps/edge.production.conf`](../deploy/vps/edge.production.conf) and [`deploy/vps/edge.staging.conf`](../deploy/vps/edge.staging.conf); verify `nginx -t` cleanly.
4. **Least-Privilege Deploy User for CI:**
   Configure a dedicated CI SSH user with key-only login and `sudoers` rules scoped exclusively to `/usr/local/sbin/ie-release` and `/usr/local/sbin/ie-db-backup-restore`.

---

## 2. Step-by-Step Deployment Sequence

### Phase A: Staging Qualification
1. Trigger `deploy-staging` (push to `staging` or run `workflow_dispatch` `target=staging`) after verifying all secrets in `/etc/inquiry/staging/runtime.env` (using isolated sandbox Atlas, `rzp_test_*`, webhook OTP).
2. Confirm `/usr/local/sbin/ie-release staging <sha>` exits `0` with `/health/ready` returning `200` on `api.staging.inquiry.business` and `webapi.staging.inquiry.business`.
3. Execute staging smoke tests (auth/OTP, offers/nearby, services/bookings, Razorpay test order, Admin UI editor & monitoring tabs).

### Phase B: Pre-Cutover Production Backup & Restore Drill
1. On VPS: `sudo /usr/local/sbin/ie-db-backup-restore backup production`
2. Verify restore on an isolated loopback MongoDB test database (never production):
   `sudo /usr/local/sbin/ie-db-backup-restore verify-restore production`
3. Record Atlas snapshot timestamp & verify existing `/var/www/Inquiry_Business_v1` Compose state as instant fallback if reverting to legacy container layout.

### Phase C: Controlled Production Go-Live (Requires Explicit Owner Approval)
1. Approve the `production` GitHub Environment gate on the verified release workflow run (tagged `v*.*.*` or manual `target=production`).
2. Verify `/usr/local/sbin/ie-release production <sha>` brings up `ie-production` (`127.0.0.1:8088` & `127.0.0.1:3005`), passes `gateway nginx -t`, and confirms `200 OK` on `inquiry.business`, `admin.inquiry.business`, `webapi.inquiry.business/health/ready`, and `api.inquiry.business/health/ready`.
3. Verify external HTTPS + valid certificates across all 7 domains (`www` 301 redirect, `api.`, `webapi.`, `admin.`, `monitor.` Basic Auth prompt, `staging.` auth gate).
4. Monitor `monitor.inquiry.business` Prometheus/Grafana dashboards and logs for 30 minutes (`0` 5xx spikes, healthy Atlas connections, healthy Redis cache & rate-limit ping).
