#!/usr/bin/env bash
set -euo pipefail
umask 077
[[ $# == 1 && $1 =~ ^(staging|production)$ ]] || exit 64
stage=$1
source "/etc/ie-backup/$stage.env"
: "${RESTIC_REPOSITORY:?}" "${RESTIC_PASSWORD_FILE:?}"
export RESTIC_REPOSITORY RESTIC_PASSWORD_FILE
exec 9>/run/lock/inquiry-release.lock
flock -w 900 9
restic backup --quiet --tag "$stage" "/etc/inquiry/$stage" "/srv/inquiry/$stage" /etc/nginx /etc/letsencrypt /usr/local/sbin/ie-release /usr/local/sbin/ie-backup /etc/cron.d/ie-backup
restic check --read-data-subset=5%
