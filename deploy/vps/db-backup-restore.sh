#!/usr/bin/env bash
# Encrypted MongoDB Atlas/local logical backup, archive integrity check & isolated restore verification.
# Refuses to restore over any production URI or database. Uses shared deployment lock on backup.
set -euo pipefail
umask 077

usage() {
  echo "Usage: $0 <backup|verify-archive|verify-restore> <staging|production> [archive_path]" >&2
  exit 64
}

[[ $# -ge 2 ]] || usage
action=$1
stage=$2
[[ $stage =~ ^(staging|production)$ ]] || usage

env_file="/etc/ie-backup/$stage.env"
[[ -f "$env_file" ]] || { echo "Missing backup config: $env_file" >&2; exit 1; }
# shellcheck source=/dev/null
source "$env_file"

: "${BACKUP_ROOT:=/var/backups/inquiryexperts/$stage}"
: "${BACKUP_RETENTION_DAYS:=14}"
: "${MONGO_URI:?MONGO_URI required in $env_file}"
: "${BACKUP_PASSPHRASE_FILE:?BACKUP_PASSPHRASE_FILE required in $env_file}"
[[ -f "$BACKUP_PASSPHRASE_FILE" ]] || { echo "Missing passphrase file: $BACKUP_PASSPHRASE_FILE" >&2; exit 1; }

command -v openssl >/dev/null || { echo "openssl is required" >&2; exit 1; }
command -v gzip >/dev/null || { echo "gzip is required" >&2; exit 1; }
if ! command -v mongodump >/dev/null; then
  command -v docker >/dev/null || { echo "Either mongodump or docker is required" >&2; exit 1; }
fi

docker_net_name() {
  if echo "$MONGO_URI" | grep -qE '://([^/@]+@)?mongodb(:|/)'; then
    docker inspect --format '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}' inquiryexperts-mobile-backend-1 2>/dev/null | awk '{print $1}' || true
  fi
}

run_mongodump() {
  local out_file=$1
  if command -v mongodump >/dev/null; then
    mongodump --uri="$MONGO_URI" --archive="$out_file" --gzip --quiet
  else
    local net_name
    net_name=$(docker_net_name)
    if [[ -n "$net_name" ]]; then
      docker run --rm --network "$net_name" -e "DUMP_URI=$MONGO_URI" mongo:7 sh -c 'mongodump --uri="$DUMP_URI" --archive --gzip --quiet' > "$out_file"
    else
      docker run --rm -e "DUMP_URI=$MONGO_URI" mongo:7 sh -c 'mongodump --uri="$DUMP_URI" --archive --gzip --quiet' > "$out_file"
    fi
  fi
}

run_mongorestore() {
  local target_uri=$1 in_file=$2
  if command -v mongorestore >/dev/null; then
    mongorestore --uri="$target_uri" --archive="$in_file" --gzip --drop --quiet
  else
    docker run --rm -i --network host -e "RESTORE_URI=$target_uri" mongo:7 sh -c 'mongorestore --uri="$RESTORE_URI" --archive --gzip --drop --quiet' < "$in_file"
  fi
}

mkdir -p "$BACKUP_ROOT" && chmod 700 "$BACKUP_ROOT"

if [[ "$action" == "backup" ]]; then
  exec 9>/run/lock/inquiry-release.lock
  flock -w 120 9 || { echo "Another deployment/backup holds /run/lock/inquiry-release.lock" >&2; exit 75; }

  ts=$(date -u +%Y%m%dT%H%M%SZ)
  tmp_archive="$BACKUP_ROOT/.tmp-$stage-$ts.archive.gz"
  out_enc="$BACKUP_ROOT/$stage-$ts.archive.gz.enc"
  sha_file="$out_enc.sha256"
  trap 'rm -f "$tmp_archive"' EXIT

  run_mongodump "$tmp_archive"
  [[ -s "$tmp_archive" ]] && gzip -t "$tmp_archive"
  openssl enc -aes-256-cbc -pbkdf2 -iter 100000 -salt -pass "file:$BACKUP_PASSPHRASE_FILE" -in "$tmp_archive" -out "$out_enc"
  (cd "$BACKUP_ROOT" && sha256sum "$(basename "$out_enc")" > "$(basename "$sha_file")")
  chmod 600 "$out_enc" "$sha_file"
  ln -sfn "$out_enc" "$BACKUP_ROOT/latest.archive.gz.enc"
  ln -sfn "$sha_file" "$BACKUP_ROOT/latest.archive.gz.enc.sha256"

  if [[ -n "${RESTIC_REPOSITORY:-}" && -n "${RESTIC_PASSWORD_FILE:-}" ]] && command -v restic >/dev/null; then
    export RESTIC_REPOSITORY RESTIC_PASSWORD_FILE
    restic backup --quiet --tag "$stage" "$out_enc" "$sha_file" "/etc/inquiry/$stage" /etc/nginx /etc/letsencrypt
    restic forget --quiet --tag "$stage" --keep-daily 7 --keep-weekly 4 --prune
  fi

  find "$BACKUP_ROOT" -maxdepth 1 -name "$stage-*.archive.gz.enc*" -mtime "+$BACKUP_RETENTION_DAYS" -delete
  echo "Encrypted backup created and verified checksum: $out_enc"
  exit 0
fi

if [[ "$action" == "verify-archive" ]]; then
  archive_enc=${3:-$(readlink -f "$BACKUP_ROOT/latest.archive.gz.enc" 2>/dev/null || true)}
  archive_real=$(readlink -f "$archive_enc" 2>/dev/null || true)
  backup_base=$(readlink -f "$BACKUP_ROOT")
  [[ -n "$archive_real" && "$archive_real" == "$backup_base/"* && -f "$archive_real" && -f "$archive_real.sha256" ]] || {
    echo "No valid encrypted backup archive or checksum found inside $BACKUP_ROOT" >&2
    exit 1
  }
  (cd "$(dirname "$archive_real")" && sha256sum -c "$(basename "$archive_real").sha256") >/dev/null
  openssl enc -d -aes-256-cbc -pbkdf2 -iter 100000 -pass "file:$BACKUP_PASSPHRASE_FILE" -in "$archive_real" | gzip -t
  echo "Backup archive checksum & decryption/gzip integrity verified: $archive_real"
  exit 0
fi

if [[ "$action" == "verify-restore" ]]; then
  archive_enc=${3:-$(ls -1t "$BACKUP_ROOT"/$stage-*.archive.gz.enc 2>/dev/null | head -n1 || true)}
  [[ -n "$archive_enc" && -f "$archive_enc" ]] || { echo "No encrypted backup archive found in $BACKUP_ROOT" >&2; exit 1; }
  : "${ISOLATED_RESTORE_MONGO_URI:?ISOLATED_RESTORE_MONGO_URI required for restore verification}"

  # Safety guard: refuse any non-isolated or production restore URI
  if [[ ! "$ISOLATED_RESTORE_MONGO_URI" =~ ^mongodb://127\.0\.0\.1:[0-9]+/inquiryexperts_restore_verify_[a-zA-Z0-9_]+$ ]]; then
    echo "Refusing restore test: ISOLATED_RESTORE_MONGO_URI must target local loopback restore_verify database only" >&2
    exit 1
  fi

  (cd "$(dirname "$archive_enc")" && sha256sum -c "$(basename "$archive_enc").sha256") >/dev/null
  tmp_dec=$(mktemp "$BACKUP_ROOT/.verify-XXXXXX.archive.gz")
  trap 'rm -f "$tmp_dec"' EXIT
  openssl enc -d -aes-256-cbc -pbkdf2 -iter 100000 -pass "file:$BACKUP_PASSPHRASE_FILE" -in "$archive_enc" -out "$tmp_dec"
  run_mongorestore "$ISOLATED_RESTORE_MONGO_URI" "$tmp_dec"
  echo "Isolated restore verification succeeded against $ISOLATED_RESTORE_MONGO_URI"
  exit 0
fi

usage
