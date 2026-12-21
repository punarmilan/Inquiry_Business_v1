#!/usr/bin/env bash
# Encrypted MongoDB Atlas/local logical backup, archive integrity check & isolated restore verification.
# Refuses to restore over any production URI or database. Uses shared deployment lock on backup.
set -euo pipefail
umask 077

usage() {
  echo "Usage: $0 <backup|verify-archive|verify-restore> <staging|production> [archive_path]" >&2
  exit 64
}

[[ $# -ge 2 && $# -le 3 ]] || usage
action=$1
stage=$2
[[ $stage =~ ^(staging|production)$ ]] || usage
case "$action" in
  backup) [[ $# -eq 2 ]] || usage ;;
  verify-archive|verify-restore) [[ $# -eq 2 || -n "$3" ]] || usage ;;
  *) usage ;;
esac
[[ "$(id -u)" -eq 0 ]] || exit 1
cd /
source /usr/local/lib/inquiry-ci/ci-common.sh

env_file="/etc/ie-backup/$stage.env"
trusted_path "$env_file" && [[ -f "$env_file" ]] || { echo "Missing or untrusted backup config: $env_file" >&2; exit 1; }
# shellcheck source=/dev/null
source "$env_file"

: "${BACKUP_ROOT:=/var/backups/inquiryexperts/$stage}"
: "${BACKUP_RETENTION_DAYS:=14}"
: "${MONGO_URI:?MONGO_URI required in $env_file}"
: "${BACKUP_PASSPHRASE_FILE:?BACKUP_PASSPHRASE_FILE required in $env_file}"
trusted_path "$BACKUP_PASSPHRASE_FILE" && [[ -f "$BACKUP_PASSPHRASE_FILE" ]] || exit 1
trusted_path "$(dirname -- "$BACKUP_ROOT")" || exit 1
if [[ ! -e "$BACKUP_ROOT" && ! -L "$BACKUP_ROOT" ]]; then mkdir -m 700 -- "$BACKUP_ROOT"; fi
trusted_path "$BACKUP_ROOT" && [[ -d "$BACKUP_ROOT" ]] || exit 1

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

verified_archive() {
  local path="$1" name digest
  path=$(realpath -e -- "$path") || return 1
  name=${path##*/}
  [[ "${path%/*}" == "$BACKUP_ROOT" && "$name" =~ ^$stage-[0-9]{8}T[0-9]{6}Z\.archive\.gz\.enc$ ]] || return 1
  trusted_path "$path" && trusted_path "$path.sha256" && [[ -f "$path" && -f "$path.sha256" ]] || return 1
  read -r digest _ < "$path.sha256" || return 1
  [[ "$digest" =~ ^[0-9a-f]{64}$ ]] || return 1
  printf '%s  %s\n' "$digest" "$path" | sha256sum -c --status - || return 1
  printf '%s\n' "$path"
}

if [[ "$action" == "backup" ]]; then
  exec 9>"$CI_LOCK"
  flock -w 120 9 || { echo 'Another deployment/backup holds the CI lock' >&2; exit 75; }

  ts=$(date -u +%Y%m%dT%H%M%SZ)
  tmp_archive=$(mktemp "$BACKUP_ROOT/.dump.XXXXXX")
  out_enc="$BACKUP_ROOT/$stage-$ts.archive.gz.enc"
  sha_file="$out_enc.sha256"
  trap 'rm -f "$tmp_archive"' EXIT
  [[ ! -e "$out_enc" && ! -L "$out_enc" && ! -e "$sha_file" && ! -L "$sha_file" ]] || exit 1

  run_mongodump "$tmp_archive"
  [[ -s "$tmp_archive" ]] && gzip -t "$tmp_archive"
  openssl enc -aes-256-cbc -pbkdf2 -iter 100000 -salt -pass "file:$BACKUP_PASSPHRASE_FILE" -in "$tmp_archive" -out "$out_enc"
  (cd "$BACKUP_ROOT" && sha256sum "$(basename "$out_enc")" > "$(basename "$sha_file")")
  chmod 600 "$out_enc" "$sha_file"
  ln -sfnT "$out_enc" "$BACKUP_ROOT/latest.archive.gz.enc"
  ln -sfnT "$sha_file" "$BACKUP_ROOT/latest.archive.gz.enc.sha256"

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
  archive_real=$(verified_archive "${3:-$BACKUP_ROOT/latest.archive.gz.enc}") || {
    echo "No valid encrypted backup archive or checksum found inside $BACKUP_ROOT" >&2
    exit 1
  }
  openssl enc -d -aes-256-cbc -pbkdf2 -iter 100000 -pass "file:$BACKUP_PASSPHRASE_FILE" -in "$archive_real" | gzip -t
  echo "Backup archive checksum & decryption/gzip integrity verified: $archive_real"
  exit 0
fi

if [[ "$action" == "verify-restore" ]]; then
  archive_enc=$(verified_archive "${3:-$BACKUP_ROOT/latest.archive.gz.enc}") || exit 1
  exec 9>"$CI_LOCK"
  flock -w 120 9 || exit 75
  container=$(docker run -d --network none mongo:7 --bind_ip 127.0.0.1)
  trap 'docker rm -fv "$container" >/dev/null' EXIT
  ready=false
  for _ in {1..30}; do
    if docker exec "$container" mongosh --quiet --eval 'quit(db.hello().isWritablePrimary ? 0 : 1)' >/dev/null 2>&1; then
      ready=true
      break
    fi
    sleep 1
  done
  [[ "$ready" == true ]] || exit 1
  openssl enc -d -aes-256-cbc -pbkdf2 -iter 100000 -pass "file:$BACKUP_PASSPHRASE_FILE" -in "$archive_enc" |
    docker exec -i "$container" mongorestore --archive --gzip --quiet
  docker exec "$container" mongosh --quiet --eval 'const d = db.adminCommand({listDatabases:1}); quit(d.databases.some(x => !["admin","local","config"].includes(x.name) && !x.empty) ? 0 : 1)'
  echo "Isolated restore verification succeeded"
  exit 0
fi

usage
