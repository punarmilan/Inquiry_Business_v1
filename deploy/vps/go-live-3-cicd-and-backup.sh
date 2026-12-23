#!/usr/bin/env bash
# Script 3: Install CI/CD deploy wrappers & least-privilege SSH deploy user + execute authorized DB backup & isolated restore verification.
# Does not print credentials and never runs tests or restores against production MongoDB.
set -euo pipefail
umask 077

IE_DIR="/var/www/Inquiry_Business_v1"
RELEASE_DIR="/opt/inquiryexperts-release"
REPO_URL="https://github.com/punarmilan/Inquiry_Business_v1.git"
DEPLOY_USER="iedeploy"
STAGE_DIRS=(/srv/inquiry/staging/releases /srv/inquiry/production/releases /etc/inquiry/staging /etc/inquiry/production /etc/ie-backup /var/backups/inquiryexperts/production)
: "${RESUME_RESTORE_ONLY:=false}"
: "${EXISTING_ENC_BACKUP:=}"

echo "============================================================"
echo " InquiryExperts Script 3: CI/CD Infra & DB Backup Drill"
echo "============================================================"

[[ "$(id -u)" -eq 0 ]] || { echo "ERROR: Run as root." >&2; exit 1; }
if [[ -e /usr/local/lib/inquiry-ci/ci-common.sh && "$RESUME_RESTORE_ONLY" != true ]]; then
  echo 'CI access is managed by setup-ci-access.sh. Use the installed root-only backup wrapper.' >&2
  exit 1
fi
for bin in git docker curl openssl sha256sum gzip visudo; do
  command -v "$bin" >/dev/null || { echo "ERROR: Missing required binary: $bin" >&2; exit 1; }
done

if [[ "$RESUME_RESTORE_ONLY" == "true" && -d "$RELEASE_DIR/.git" && -x /usr/local/sbin/ie-release && -x /usr/local/sbin/ie-db-backup-restore ]]; then
  echo "[1/5] Existing isolated release checkout ($RELEASE_DIR) and ie-* wrappers present; skipping redundant Git sync."
else
  echo "[1/5] Fetching verified ops manifests into isolated release checkout ($RELEASE_DIR) & installing wrappers..."
  mkdir -p "$RELEASE_DIR"
  chmod 755 "$RELEASE_DIR"
  if [[ ! -d "$RELEASE_DIR/.git" ]]; then
    git clone --no-checkout --filter=blob:none --branch release/candidate-v1 "$REPO_URL" "$RELEASE_DIR"
  fi
  git -c safe.directory="$RELEASE_DIR" -C "$RELEASE_DIR" remote set-url origin "$REPO_URL"
  git -c safe.directory="$RELEASE_DIR" -C "$RELEASE_DIR" fetch origin release/candidate-v1
  git -c safe.directory="$RELEASE_DIR" -C "$RELEASE_DIR" checkout -f FETCH_HEAD -- deploy/vps docker-compose.yml docker-compose.monitoring.yml monitoring

  for pair in \
    "deploy/vps/release.sh:/usr/local/sbin/ie-release" \
    "deploy/vps/db-backup-restore.sh:/usr/local/sbin/ie-db-backup-restore" \
    "deploy/vps/backup.sh:/usr/local/sbin/ie-backup"; do
    src="$RELEASE_DIR/${pair%%:*}"
    dst="${pair##*:}"
    [[ -f "$src" ]] || { echo "ERROR: Missing $src after fetching release/candidate-v1." >&2; exit 1; }
    install -m 750 -o root -g root "$src" "$dst"
  done
fi

mkdir -p "${STAGE_DIRS[@]}"
chmod 755 /srv/inquiry /srv/inquiry/staging /srv/inquiry/production
chmod 700 /etc/inquiry /etc/inquiry/staging /etc/inquiry/production /etc/ie-backup /var/backups/inquiryexperts/production

if [[ "$RESUME_RESTORE_ONLY" == "true" ]]; then
  echo "[2/5] Resuming from existing backup; preserving existing $DEPLOY_USER SSH keys & sudoers..."
  [[ -f /home/$DEPLOY_USER/.ssh/authorized_keys && -f /etc/sudoers.d/iedeploy ]] || {
    echo "ERROR: Existing $DEPLOY_USER SSH/sudoers config not found; re-run without RESUME_RESTORE_ONLY=true." >&2
    exit 1
  }
else
  echo "[2/5] Configuring least-privilege SSH user ($DEPLOY_USER) for GitHub Actions..."
  if ! id "$DEPLOY_USER" >/dev/null 2>&1; then
    useradd -m -s /bin/bash "$DEPLOY_USER"
  fi
  install -d -m 700 -o "$DEPLOY_USER" -g "$DEPLOY_USER" "/home/$DEPLOY_USER/.ssh"
  install -d -m 755 -o "$DEPLOY_USER" -g "$DEPLOY_USER" /srv/inquiry/staging/releases /srv/inquiry/production/releases
  KEY_FILE="/root/ie-backups/iedeploy_ed25519"
  if [[ ! -f "$KEY_FILE" ]]; then
    ssh-keygen -t ed25519 -N "" -C "github-actions-iedeploy" -f "$KEY_FILE" >/dev/null
  fi
  touch "/home/$DEPLOY_USER/.ssh/authorized_keys"
  grep -qxFf "${KEY_FILE}.pub" "/home/$DEPLOY_USER/.ssh/authorized_keys" || cat "${KEY_FILE}.pub" >> "/home/$DEPLOY_USER/.ssh/authorized_keys"
  chmod 600 "$KEY_FILE" "/home/$DEPLOY_USER/.ssh/authorized_keys"
  chown "$DEPLOY_USER:$DEPLOY_USER" "/home/$DEPLOY_USER/.ssh/authorized_keys"

  cat > /etc/sudoers.d/iedeploy <<EOF
$DEPLOY_USER ALL=(root) NOPASSWD: /usr/local/sbin/ie-release *, /usr/local/sbin/ie-db-backup-restore *
EOF
  chmod 440 /etc/sudoers.d/iedeploy
  visudo -cf /etc/sudoers.d/iedeploy

  echo "GitHub Secret VPS_USER=$DEPLOY_USER"
  echo "GitHub Secret VPS_SSH_KNOWN_HOSTS lines:"
  ssh-keyscan -H 187.127.132.81 2>/dev/null || true
  echo "Private key saved ONLY at $KEY_FILE (copy into GitHub Secret VPS_SSH_KEY securely, never commit)."
fi

PASS_FILE="/etc/ie-backup/production.pass"
BACKUP_ENV="/etc/ie-backup/production.env"
OUT_DIR="/var/backups/inquiryexperts/production"
TS=$(date -u +%Y%m%dT%H%M%SZ)
TMP_DUMP=""

if [[ ! -f "$BACKUP_ENV" ]]; then
  LIVE_URI=$(docker exec inquiryexperts-mobile-backend-1 printenv MONGO_URI 2>/dev/null || true)
  [[ -n "$LIVE_URI" ]] || { echo "ERROR: Could not read MONGO_URI from inquiryexperts-mobile-backend-1." >&2; exit 1; }
  if [[ ! -f "$PASS_FILE" ]]; then
    openssl rand -hex 32 > "$PASS_FILE"
    chmod 600 "$PASS_FILE"
  fi
  cat > "$BACKUP_ENV" <<EOF
MONGO_URI=$LIVE_URI
BACKUP_PASSPHRASE_FILE=$PASS_FILE
BACKUP_ROOT=$OUT_DIR
ISOLATED_RESTORE_MONGO_URI=mongodb://127.0.0.1:27099/inquiryexperts_restore_verify_ci
EOF
  chmod 600 "$BACKUP_ENV"
fi

if [[ "$RESUME_RESTORE_ONLY" == "true" ]]; then
  echo "[3/5] Reusing existing encrypted production backup (skipping redundant Atlas dump)..."
  ENC_DUMP="${EXISTING_ENC_BACKUP:-$(readlink -f "$OUT_DIR/latest.archive.gz.enc" 2>/dev/null || true)}"
  [[ -n "$ENC_DUMP" && -s "$ENC_DUMP" && -f "${ENC_DUMP}.sha256" && -f "$PASS_FILE" ]] || {
    echo "ERROR: Valid encrypted backup, .sha256, and $PASS_FILE are required to resume restore verification." >&2
    exit 1
  }
  ln -sfn "$ENC_DUMP" "$OUT_DIR/latest.archive.gz.enc"
  echo "Reusing verified encrypted archive: $ENC_DUMP"
else
  echo "[3/5] Detecting live production MongoDB provider & testing authorized backup access..."
  LIVE_URI=$(docker exec inquiryexperts-mobile-backend-1 printenv MONGO_URI 2>/dev/null || true)
  [[ -n "$LIVE_URI" ]] || { echo "ERROR: Could not read MONGO_URI from inquiryexperts-mobile-backend-1." >&2; exit 1; }
  REDACTED_URI=$(echo "$LIVE_URI" | sed -E 's|^([a-zA-Z0-9+.-]+://)[^/@]+@|\1<redacted>@|; s|\?.*$||')
  echo "Live MONGO_URI target: $REDACTED_URI"

  if [[ ! -f "$PASS_FILE" ]]; then
    openssl rand -hex 32 > "$PASS_FILE"
    chmod 600 "$PASS_FILE"
  fi

  TMP_DUMP="$OUT_DIR/.tmp-dump-$TS.archive.gz"
  ENC_DUMP="$OUT_DIR/production-$TS.archive.gz.enc"
  trap 'rm -f "$TMP_DUMP"' EXIT

  DOCKER_NET_ARG=()
  if echo "$REDACTED_URI" | grep -qE '://(<redacted>@)?mongodb(:|/)'; then
    NET_NAME=$(docker inspect --format '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}' inquiryexperts-mobile-backend-1 | awk '{print $1}')
    [[ -n "$NET_NAME" ]] && DOCKER_NET_ARG=(--network "$NET_NAME")
  fi

  if ! docker run --rm "${DOCKER_NET_ARG[@]}" -e "DUMP_URI=$LIVE_URI" mongo:7 sh -c 'mongodump --uri="$DUMP_URI" --archive --gzip --quiet' > "$TMP_DUMP"; then
    echo "BLOCKED: Live MongoDB backup failed authorization/connectivity for $REDACTED_URI." >&2
    echo "Required permission: MongoDB built-in 'backup' role (or read+listCollections on production DB) on MONGO_URI user." >&2
    exit 2
  fi

  openssl enc -aes-256-cbc -pbkdf2 -iter 100000 -salt -pass "file:$PASS_FILE" -in "$TMP_DUMP" -out "$ENC_DUMP"
  sha256sum "$ENC_DUMP" > "${ENC_DUMP}.sha256"
  chmod 600 "$ENC_DUMP" "${ENC_DUMP}.sha256"
  rm -f "$TMP_DUMP"
  TMP_DUMP=""
  ln -sfn "$ENC_DUMP" "$OUT_DIR/latest.archive.gz.enc"
  echo "Encrypted production backup created & checksummed: $ENC_DUMP"
fi

echo "[4/5] Running isolated restore verification drill against disposable local mongo container (never production)..."
(cd "$(dirname "$ENC_DUMP")" && sha256sum -c "$(basename "$ENC_DUMP").sha256") >/dev/null || {
  echo "ERROR: Backup SHA256 checksum verification failed for $ENC_DUMP." >&2
  exit 1
}

RESTORE_C="ie-restore-verify-$TS"
TMP_DEC="$OUT_DIR/.tmp-verify-$TS.archive.gz"
cleanup_verify() {
  local rc=$?
  rm -f "$TMP_DEC" ${TMP_DUMP:+"$TMP_DUMP"}
  docker rm -f "$RESTORE_C" >/dev/null 2>&1 || true
  return "$rc"
}
trap cleanup_verify EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

openssl enc -d -aes-256-cbc -pbkdf2 -iter 100000 -pass "file:$PASS_FILE" -in "$ENC_DUMP" -out "$TMP_DEC"
[[ -s "$TMP_DEC" ]] && gzip -t "$TMP_DEC" || {
  echo "ERROR: Decrypted archive is empty or failed gzip integrity test." >&2
  exit 1
}

# Physically isolate disposable restore container (--network none, loopback only) so it can never touch production
docker run -d --name "$RESTORE_C" --network none mongo:7 --bind_ip 127.0.0.1 >/dev/null
READY=0
CONSECUTIVE_OK=0
for i in $(seq 1 60); do
  if [[ "$(docker inspect --format '{{.State.Running}}' "$RESTORE_C" 2>/dev/null || echo false)" != "true" ]]; then
    echo "ERROR: Disposable restore container $RESTORE_C exited prematurely." >&2
    docker logs --tail 25 "$RESTORE_C" >&2 || true
    exit 1
  fi
  probe=$(docker exec "$RESTORE_C" mongosh --quiet --eval "const h=db.adminCommand({hello:1}); const p=db.adminCommand({ping:1}); print((h.ok===1 && h.isWritablePrimary===true && p.ok===1) ? 'READY' : 'WAIT')" 2>/dev/null || true)
  if [[ "$probe" == "READY" ]]; then
    CONSECUTIVE_OK=$((CONSECUTIVE_OK + 1))
    if [[ "$CONSECUTIVE_OK" -ge 2 ]]; then
      READY=1
      break
    fi
  else
    CONSECUTIVE_OK=0
  fi
  sleep 1
done
[[ "$READY" -eq 1 ]] || {
  echo "ERROR: Disposable MongoDB container $RESTORE_C failed readiness checks after 60s." >&2
  docker logs --tail 25 "$RESTORE_C" >&2 || true
  exit 1
}
echo "  OK: Isolated mongo:7 container ready (loopback ping & primary health confirmed)."

docker exec -i "$RESTORE_C" mongorestore --archive --gzip --drop --quiet < "$TMP_DEC"

VERIFY_JSON=$(docker exec "$RESTORE_C" mongosh --quiet --eval "
  const listed = db.adminCommand({ listDatabases: 1 });
  if (!listed || listed.ok !== 1 || !Array.isArray(listed.databases)) {
    throw new Error('listDatabases command failed');
  }
  const appDbs = listed.databases.filter(d => !['admin', 'local', 'config'].includes(d.name));
  if (appDbs.length === 0) {
    throw new Error('No application databases present after restore');
  }
  let totalCollections = 0;
  let totalDocuments = 0;
  const details = [];
  for (const entry of appDbs) {
    const target = db.getSiblingDB(entry.name);
    const cols = target.getCollectionNames().filter(c => !c.startsWith('system.'));
    for (const c of cols) {
      const coll = target.getCollection(c);
      const docs = coll.countDocuments({});
      const indexes = coll.getIndexes().length;
      totalCollections += 1;
      totalDocuments += docs;
      if (details.length < 40) {
        details.push({ db: entry.name, collection: c, docs, indexes });
      }
    }
  }
  if (totalCollections === 0 || totalDocuments === 0) {
    throw new Error('Restored backup contains zero collections or zero documents');
  }
  print(JSON.stringify({
    databases: appDbs.map(d => ({ name: d.name, sizeOnDisk: d.sizeOnDisk })),
    totalCollections,
    totalDocuments,
    collections: details
  }));
")
[[ -n "$VERIFY_JSON" ]] || { echo "ERROR: Restore verification query produced empty output." >&2; exit 1; }
echo "Isolated restore verified (counts & indexes only, zero document data printed):"
echo "$VERIFY_JSON"

cleanup_verify
trap - EXIT INT TERM

echo "[5/5] Script 3 complete."
echo "Verified CI/CD infrastructure + encrypted DB backup & isolated restore drill succeeded."
echo "Existing production directory ($IE_DIR) left unmodified."
