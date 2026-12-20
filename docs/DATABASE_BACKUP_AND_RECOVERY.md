# Database Backup and Recovery Strategy

**Status:** `PENDING APPROVAL` (backup/restore tooling implemented in [`deploy/vps/db-backup-restore.sh`](../deploy/vps/db-backup-restore.sh) and [`deploy/vps/backup.sh`](../deploy/vps/backup.sh); live VPS/Atlas execution remains deferred until VPS access & backup destination configuration are provided).

---

## 1. Verified Database & Cache Architecture (Phase 4)

- **Primary Database (Atlas / MongoDB):**
  - Both `mobile/backend` and `website/backend` enforce `autoIndex: false`, `strictQuery: true`, bounded query timeouts (`readTimeout.js` `maxTimeMS` default `15000ms`), startup ping verification, and bounded pool parameters (`MOBILE_MONGO_MAX_POOL_SIZE=25`, `WEB_MONGO_MAX_POOL_SIZE=15`, `MONGO_WAIT_QUEUE_TIMEOUT_MS=5000`, `MONGO_SOCKET_TIMEOUT_MS=45000`).
  - Index integrity verified locally via `node scripts/phase12/audit-indexes.cjs` (`conflicts: 0`) and isolated `127.0.0.1:27038` migration repeatability tests (`scripts/phase12/index-migration.test.cjs` passed, refusing conflicting index replacement).
- **Redis Separation:**
  - `redis` (`allkeys-lfu`, `128mb`, `--save "" --appendonly no`): ephemeral cache + Socket.IO pub/sub adapter.
  - `redis-ratelimit` (`noeviction`, `64mb`, `--save "" --appendonly no`): isolated distributed rate-limit & lockout counters on an internal Docker network with separate `>=24`-char passwords.

---

## 2. Backup Configuration & Encryption

Implemented in [`deploy/vps/db-backup-restore.sh`](../deploy/vps/db-backup-restore.sh):
- **Pre-Deploy & Scheduled Backups:** Runs `mongodump --uri="$MONGO_URI" --archive --gzip --quiet`, encrypts using OpenSSL AES-256-CBC (`-pbkdf2 -iter 100000 -salt`) with root-only passphrase file (`/etc/ie-backup/<stage>.key`, mode `0600`), and generates `.sha256` integrity manifests.
- **Off-Server Encrypted Storage & Retention:** When `RESTIC_REPOSITORY` and `RESTIC_PASSWORD_FILE` are configured (e.g., external S3/Backblaze/SFTP target), uploads encrypted database archives plus `/etc/inquiry/<stage>`, `/etc/nginx`, and `/etc/letsencrypt` and prunes snapshots with `--keep-daily 7 --keep-weekly 4`. Local VPS staging cache retains `BACKUP_RETENTION_DAYS=14`.
- **Atlas Continuous Snapshots:** Must be enabled concurrently in MongoDB Atlas for point-in-time recovery (PITR) before go-live.

---

## 3. Isolated Restore Verification Procedure

`deploy/vps/db-backup-restore.sh verify-restore production` enforces a hard URI guard refusing any non-loopback or production URI (`^mongodb://127\.0\.0\.1:[0-9]+/inquiryexperts_restore_verify_[a-zA-Z0-9_]+$`), validates the archive SHA-256 checksum, decrypts in memory/protected scratch, and restores into an isolated local verification database via `mongorestore --drop`.

### Minimum Database RBAC Permission Matrix (Least Privilege)

| Principal / Role | Scope | Required Permissions | Prohibited Permissions |
| --- | --- | --- | --- |
| Application runtime (`mobile/backend`, `website/backend`) | Production DB only (separate staging user on `inquiry_staging`) | `readWrite` on application database (`find`, `insert`, `update`, `remove`) | `dbAdmin`, `userAdmin`, `clusterMonitor`, `restore`, cross-DB access |
| Automated backup (`ie-db-backup-restore backup`) | Production DB | `backup` built-in role (or `read` + collection snapshot privileges in Atlas UI/API) | Write/drop permissions (`readWrite`, `dropDatabase`) |
| Restore verification (`ie-db-backup-restore verify-restore`) | Isolated local/sandbox DB **only** (`inquiryexperts_restore_verify_*`) | `readWrite` + `dbAdmin` on the isolated verification DB | Any access to production Atlas URI or DB |
| Approved schema index migration (`scripts/phase12/migrate-indexes.cjs`) | Target DB | `createIndex` / `collMod` scoped per release window | `dropCollection` / `dropDatabase` |

### Required Owner Actions (`BLOCKED` Until Executed)
1. Confirm MongoDB Atlas backup tier/PITR snapshots and provide least-privilege `backup`-role credentials in `/etc/ie-backup/production.env` on VPS (never in git), or grant Atlas backup console access.
2. Configure off-host `restic` repository credentials (`RESTIC_REPOSITORY`, `RESTIC_PASSWORD_FILE`) and run the first live backup + isolated `verify-restore` test before production cutover. Production deployment remains **BLOCKED** until restore verification succeeds.
