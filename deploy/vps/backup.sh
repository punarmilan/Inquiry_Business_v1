#!/usr/bin/env bash
set -euo pipefail
umask 077
[[ $# == 1 && $1 =~ ^(staging|production)$ ]] || exit 64
stage=$1
[[ "$(id -u)" -eq 0 ]] || exit 1
cd /
source /usr/local/lib/inquiry-ci/ci-common.sh
env_file="/etc/ie-backup/$stage.env"
trusted_path "$env_file" && [[ -f "$env_file" ]] || exit 1
source "$env_file"
: "${RESTIC_REPOSITORY:?}" "${RESTIC_PASSWORD_FILE:?}"
trusted_path "$RESTIC_PASSWORD_FILE" && [[ -f "$RESTIC_PASSWORD_FILE" ]] || exit 1
export RESTIC_REPOSITORY RESTIC_PASSWORD_FILE
exec 9>"$CI_LOCK"
flock -w 900 9
restic backup --quiet --tag "$stage" "/etc/inquiry/$stage" "/srv/inquiry/$stage" /etc/nginx /etc/letsencrypt /usr/local/sbin/ie-release /usr/local/sbin/ie-backup /etc/cron.d/ie-backup
restic check --read-data-subset=5%
