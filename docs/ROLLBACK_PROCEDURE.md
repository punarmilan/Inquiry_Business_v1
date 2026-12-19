# Rollback Procedure

**Status:** `VERIFIED` (automatic application rollback implemented in [`deploy/vps/release.sh`](../deploy/vps/release.sh); live VPS execution `PENDING APPROVAL`).

---

## 1. Non-Negotiable Rollback Principles

1. **Application rollback never downgrades or overwrites the production database.** Automatic rollbacks restore only immutable Docker image references, Compose config, and `/srv/inquiry/<stage>/current` symlinks.
2. **Forward-only / backward-compatible migrations:** Additive indexes (`scripts/phase12/migrate-indexes.cjs`) and backward-compatible schema fields ensure the immediately preceding application release continues operating cleanly if rolled back.
3. **Immutable release retention:** Keep at least the prior `current` release directory (`/srv/inquiry/production/releases/<previous_sha>`) and its `images.env` untouched on VPS.

---

## 2. Automatic Post-Deploy Rollback

In [`deploy/vps/release.sh`](../deploy/vps/release.sh):
- Captures `previous_release=$(readlink -f "$root/current")` before starting the new release.
- Runs `dc up -d --wait --wait-timeout 600`, `dc exec -T gateway nginx -t`, and live HTTP `200` verification across `inquiry.business/`, `admin.inquiry.business/login`, `webapi.inquiry.business/health/ready`, and `api.inquiry.business/health/ready`.
- On any non-zero exit or non-200 route check, `rollback_app()` immediately switches back to `$previous_release`, recreates the previous containers via `docker compose up -d --wait --wait-timeout 300`, and restores the `current` symlink.

---

## 3. Manual Application & Legacy Stack Rollback

### Rolling back between `ie-production` releases
```bash
sudo /usr/local/sbin/ie-release production <previous_40_char_sha>
```

### Reverting from `ie-production` to existing `/var/www/Inquiry_Business_v1` containers (Emergency Cutover Revert)
1. Stop only `ie-production` (`docker compose -p ie-production down`) without deleting `mongo-data`, Atlas data, or backups.
2. Restore the timestamped Nginx backup (`/etc/nginx/...`) and reload (`sudo nginx -t && sudo systemctl reload nginx`).
3. Ensure `/var/www/Inquiry_Business_v1` containers are up on `127.0.0.1:8088` and verify HTTP `200` on `inquiry.business` and `admin.inquiry.business`.

### Incompatible Schema Emergency Recovery
- Never roll back application code blindly if an approved destructive migration has altered required documents.
- Restore the pre-deployment encrypted backup (`deploy/vps/db-backup-restore.sh`) into a **separate** recovery database or Atlas restore target first, validate data integrity, and cut connection strings over only after operator sign-off.
