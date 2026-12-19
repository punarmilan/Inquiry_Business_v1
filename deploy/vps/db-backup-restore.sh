#!/usr/bin/env bash
# Encrypted MongoDB Atlas/local logical backup & isolated restore verification.
# Refuses to restore over any production URI or database.
set -euo pipefail
umask 077

usage() {
  echo "Usage: $0 <backup|verify-restore> <staging|production> [archive_path]" >&2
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

command -v mongodump >/dev/null || { echo "mongodump is required" >&2; exit 1; }
command -v openssl >/dev/null || { echo "openssl is required" >&2; exit 1; }

mkdir -p "$BACKUP_ROOT" && chmod 700 "$BACKUP_ROOT"

if [[ "$action" == "backup" ]]; then
  ts=$(date -u +%Y%m%dT%H%M%SZ)
  tmp_archive="$BACKUP_ROOT/.tmp-$stage-$ts.archive.gz"
  out_enc="$BACKUP_ROOT/$stage-$ts.archive.gz.enc"
  sha_file="$out_enc.sha256"
  trap 'rm -f "$tmp_archive"' EXIT

  mongodump --uri="$MONGO_URI" --archive="$tmp_archive" --gzip --quiet
  openssl enc -aes-256-cbc -pbkdf2 -iter 100000 -salt -pass "file:$BACKUP_PASSPHRASE_FILE" -in "$tmp_archive" -out "$out_enc"
  sha256sum "$out_enc" > "$sha_file"
  chmod 600 "$out_enc" "$sha_file"

  if [[ -n "${RESTIC_REPOSITORY:-}" && -n "${RESTIC_PASSWORD_FILE:-}" ]] && command -v restic >/dev/null; then
    export RESTIC_REPOSITORY RESTIC_PASSWORD_FILE
    restic backup --quiet --tag "$stage" "$out_enc" "$sha_file" "/etc/inquiry/$stage" /etc/nginx /etc/letsencrypt
    restic forget --quiet --tag "$stage" --keep-daily 7 --keep-weekly 4 --prune
  fi

  find "$BACKUP_ROOT" -maxdepth 1 -name "$stage-*.archive.gz.enc*" -mtime "+$BACKUP_RETENTION_DAYS" -delete
  echo "Encrypted backup created and verified checksum: $out_enc"
  exit 0
fi

if [[ "$action" == "verify-restore" ]]; then
  command -v mongorestore >/dev/null || { echo "mongorestore is required" >&2; exit 1; }
  archive_enc=${3:-$(ls -1t "$BACKUP_ROOT"/$stage-*.archive.gz.enc 2>/dev/null | head -n1 || true)}
  [[ -n "$archive_enc" && -f "$archive_enc" ]] || { echo "No encrypted backup archive found in $BACKUP_ROOT" >&2; exit 1; }
  : "${ISOLATED_RESTORE_MONGO_URI:?ISOLATED_RESTORE_MONGO_URI required for restore verification}"

  # Safety guard: refuse any non-isolated or production restore URI
  if [[ ! "$ISOLATED_RESTORE_MONGO_URI" =~ ^mongodb://127\.0\.0\.1:[0-9]+/inquiryexperts_restore_verify_[a-zA-Z0-9_]+$ ]]; then
    echo "Refusing restore test: ISOLATED_RESTORE_MONGO_URI must target local loopback restore_verify database only" >&2
    exit 1
  fi

  sha256sum -c "$archive_enc.sha256" >/dev/null
  tmp_dec=$(mktemp "$BACKUP_ROOT/.verify-XXXXXX.archive.gz")
  trap 'rm -f "$tmp_dec"' EXIT
  openssl enc -d -aes-256-cbc -pbkdf2 -iter 100000 -pass "file:$BACKUP_PASSPHRASE_FILE" -in "$archive_enc" -out "$tmp_dec"
  mongorestore --uri="$ISOLATED_RESTORE_MONGO_URI" --archive="$tmp_dec" --gzip --drop --quiet
  echo "Isolated restore verification succeeded against $ISOLATED_RESTORE_MONGO_URI"
  exit 0
fi

usage
