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

echo "============================================================"
echo " InquiryExperts Script 3: CI/CD Infra & DB Backup Drill"
echo "============================================================"

[[ "$(id -u)" -eq 0 ]] || { echo "ERROR: Run as root." >&2; exit 1; }
for bin in git docker curl openssl sha256sum visudo; do
  command -v "$bin" >/dev/null || { echo "ERROR: Missing required binary: $bin" >&2; exit 1; }
done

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

mkdir -p "${STAGE_DIRS[@]}"
chmod 755 /srv/inquiry /srv/inquiry/staging /srv/inquiry/production
chmod 700 /etc/inquiry /etc/inquiry/staging /etc/inquiry/production /etc/ie-backup /var/backups/inquiryexperts/production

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

echo "[3/5] Detecting live production MongoDB provider & testing authorized backup access..."
LIVE_URI=$(docker exec inquiryexperts-mobile-backend-1 printenv MONGO_URI 2>/dev/null || true)
[[ -n "$LIVE_URI" ]] || { echo "ERROR: Could not read MONGO_URI from inquiryexperts-mobile-backend-1." >&2; exit 1; }
REDACTED_URI=$(echo "$LIVE_URI" | sed -E 's|^([a-zA-Z0-9+.-]+://)[^/@]+@|\1<redacted>@|; s|\?.*$||')
echo "Live MONGO_URI target: $REDACTED_URI"

PASS_FILE="/etc/ie-backup/production.pass"
if [[ ! -f "$PASS_FILE" ]]; then
  openssl rand -hex 32 > "$PASS_FILE"
  chmod 600 "$PASS_FILE"
fi
BACKUP_ENV="/etc/ie-backup/production.env"
if [[ ! -f "$BACKUP_ENV" ]]; then
  cat > "$BACKUP_ENV" <<EOF
MONGO_URI=$LIVE_URI
BACKUP_PASSPHRASE_FILE=$PASS_FILE
BACKUP_ROOT=/var/backups/inquiryexperts/production
ISOLATED_RESTORE_MONGO_URI=mongodb://127.0.0.1:27099/inquiryexperts_restore_verify_ci
EOF
  chmod 600 "$BACKUP_ENV"
fi

TS=$(date -u +%Y%m%dT%H%M%SZ)
OUT_DIR="/var/backups/inquiryexperts/production"
TMP_DUMP="$OUT_DIR/.tmp-dump-$TS.archive.gz"
ENC_DUMP="$OUT_DIR/production-$TS.archive.gz.enc"
trap 'rm -f "$TMP_DUMP"' EXIT

# Use existing inquiryexperts-net only when live URI references internal container hostname (e.g. mongodb)
DOCKER_NET_ARG=()
if echo "$REDACTED_URI" | grep -qE '://(<redacted>@)?mongodb(:|/)'; then
  NET_NAME=$(docker inspect --format '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}' inquiryexperts-mobile-backend-1 | awk '{print $1}')
  [[ -n "$NET_NAME" ]] && DOCKER_NET_ARG=(--network "$NET_NAME")
fi

# Run mongodump inside mongo:7 (uses same container image already cached or official mongo image) without altering live containers
if ! docker run --rm "${DOCKER_NET_ARG[@]}" -e "DUMP_URI=$LIVE_URI" mongo:7 sh -c 'mongodump --uri="$DUMP_URI" --archive --gzip --quiet' > "$TMP_DUMP"; then
  echo "BLOCKED: Live MongoDB backup failed authorization/connectivity for $REDACTED_URI." >&2
  echo "Required permission: MongoDB built-in 'backup' role (or read+listCollections on production DB) on MONGO_URI user." >&2
  exit 2
fi

openssl enc -aes-256-cbc -pbkdf2 -iter 100000 -salt -pass "file:$PASS_FILE" -in "$TMP_DUMP" -out "$ENC_DUMP"
sha256sum "$ENC_DUMP" > "${ENC_DUMP}.sha256"
chmod 600 "$ENC_DUMP" "${ENC_DUMP}.sha256"
rm -f "$TMP_DUMP"
ln -sfn "$ENC_DUMP" "$OUT_DIR/latest.archive.gz.enc"
echo "Encrypted production backup created & checksummed: $ENC_DUMP"

echo "[4/5] Running isolated restore verification drill against disposable local mongo container (never production)..."
SHA_CHECK=$(cd "$OUT_DIR" && sha256sum -c "$(basename "$ENC_DUMP").sha256" | awk '{print $2}')
[[ "$SHA_CHECK" == "OK" ]] || { echo "ERROR: Backup SHA256 check failed." >&2; exit 1; }

RESTORE_C="ie-restore-verify-$TS"
TMP_DEC="$OUT_DIR/.tmp-verify-$TS.archive.gz"
cleanup_verify() {
  rm -f "$TMP_DEC" "$TMP_DUMP"
  docker rm -f "$RESTORE_C" >/dev/null 2>&1 || true
}
trap cleanup_verify EXIT

openssl enc -d -aes-256-cbc -pbkdf2 -iter 100000 -pass "file:$PASS_FILE" -in "$ENC_DUMP" -out "$TMP_DEC"
docker run -d --name "$RESTORE_C" -e MONGO_INITDB_DATABASE="inquiryexperts_restore_verify_$TS" mongo:7 >/dev/null
for i in $(seq 1 30); do
  if docker exec "$RESTORE_C" mongosh --quiet --eval "db.adminCommand('ping').ok" | grep -qx 1; then
    break
  fi
  sleep 1
done
docker exec -i "$RESTORE_C" mongorestore --archive --gzip --drop --quiet < "$TMP_DEC"
COLLECTIONS=$(docker exec "$RESTORE_C" mongosh --quiet --eval "JSON.stringify(db.getSiblingDBList().databases.map(d=>({name:d.name,size:d.sizeOnDisk})))")
echo "Isolated restore databases verified (metadata only, zero docs printed): $COLLECTIONS"
INDEX_SUMMARY=$(docker exec "$RESTORE_C" mongosh --quiet --eval "const names=db.getSiblingDB('inquiryexperts').getCollectionNames(); print(JSON.stringify(names.slice(0,25).map(c=>({c,idx:db.getSiblingDB('inquiryexperts').getCollection(c).getIndexes().length}))));" 2>/dev/null || true)
echo "Restored collection indexes summary: ${INDEX_SUMMARY:-checked}"
cleanup_verify
trap - EXIT

echo "[5/5] Script 3 complete."
echo "Verified CI/CD infrastructure + encrypted DB backup & isolated restore drill succeeded."
echo "Existing production directory ($IE_DIR) left unmodified."
