#!/usr/bin/env bash
# Root-owned application-only rollback wrapper. Never overwrites or restores MongoDB data.
set -euo pipefail
umask 077

usage() {
  echo "Usage: $0 <staging|production> [40-hex-sha|last-known-good|previous-release]" >&2
  exit 64
}

[[ $# -ge 1 && $# -le 2 ]] || usage
stage=$1
target=${2:-last-known-good}
[[ "$stage" =~ ^(staging|production)$ ]] || usage
[[ "$target" == "last-known-good" || "$target" == "previous-release" || "$target" =~ ^[0-9a-f]{40}$ ]] || usage
[[ "$(id -u)" -eq 0 ]] || { echo "ERROR: Run as root (via least-privilege sudo)." >&2; exit 1; }
cd /
source /usr/local/lib/inquiry-ci/ci-common.sh

root="/srv/inquiry/$stage"
envfile="/etc/inquiry/$stage/runtime.env"
audit_log="$root/audit.log"
trusted_path "$root" && trusted_path "$envfile" || exit 1
for log in "$audit_log" "$root/release-history.log"; do
  if [[ -e "$log" || -L "$log" ]]; then trusted_path "$log" && [[ -f "$log" ]] || exit 1; fi
done

exec 9>"$CI_LOCK"
flock -w 90 9 || { echo "ERROR: Another deployment/backup/rollback holds /run/lock/inquiry-release.lock." >&2; exit 75; }

if [[ "$target" == "last-known-good" || "$target" == "previous-release" ]]; then
  [[ -L "$root/$target" ]] || { echo "ERROR: No $target symlink found for $stage." >&2; exit 1; }
  target_dir=$(approved_pointer "$stage" "$root/$target") || { echo 'ERROR: Rollback pointer is not root-approved.' >&2; exit 1; }
  target_sha=$(basename "$target_dir")
else
  target_dir=$(approved_release "$stage" "$target") || { echo 'ERROR: Rollback bundle is not root-approved.' >&2; exit 1; }
  target_sha="$target"
fi

# Path containment guard: rollback target must live strictly inside /srv/inquiry/$stage/releases/.
releases_base="$CI_ROOT/releases/$stage"
[[ "$target_dir" == "$releases_base/$target_sha" && "$target_sha" =~ ^[0-9a-f]{40}$ ]] || {
  echo "ERROR: Rollback target escaped releases directory or invalid SHA: $target_dir" >&2
  exit 1
}

[[ -d "$target_dir" && -f "$target_dir/images.env" && -f "$target_dir/compose.vps.json" && -f "$envfile" ]] || {
  echo "ERROR: Rollback target incomplete or missing: $target_dir" >&2
  exit 1
}

# Confirm all referenced images are immutable @sha256: digests.
image_lines=$(grep -Ec '^(MOBILE_BACKEND|WEBSITE_BACKEND|ADMIN_FRONTEND|WEBSITE_FRONTEND|GATEWAY|OLLAMA)_IMAGE=[a-z0-9./_-]+@sha256:[a-f0-9]{64}$' "$target_dir/images.env")
total_lines=$(wc -l < "$target_dir/images.env")
[[ "$image_lines" -ge 5 && "$image_lines" == "$total_lines" ]] || {
  echo "ERROR: Rollback target images.env does not contain valid immutable digests." >&2
  exit 1
}

# Guard against duplicate gateway on legacy 'inquiryexperts' stack.
if [[ "$stage" == "production" ]] && docker inspect inquiryexperts-gateway-1 >/dev/null 2>&1 && ! docker inspect ie-production-gateway-1 >/dev/null 2>&1; then
  echo "BLOCKED: Legacy 'inquiryexperts' stack owns port 8088; use documented pre-cutover rollback manifest instead." >&2
  exit 2
fi

cd "$target_dir"
dc() { docker compose -p "ie-$stage" --env-file "$envfile" --env-file images.env -f compose.vps.json "$@"; }
dc config --quiet
dc pull
dc up -d --remove-orphans --wait --wait-timeout 300
dc exec -T gateway nginx -t

domain=inquiry.business
gateway_port=8088
if [[ "$stage" == "staging" ]]; then
  domain="staging.$domain"
  gateway_port=8089
fi

for host in "$domain" "admin.$domain" "webapi.$domain" "api.$domain"; do
  route=/
  case "$host" in
    admin.*) route=/login ;;
    webapi.*|api.*) route=/health/ready ;;
  esac
  code=$(curl -sS --max-time 12 --noproxy '*' --resolve "$host:$gateway_port:127.0.0.1" -o /dev/null -w '%{http_code}' "http://$host:$gateway_port$route" || echo "000")
  if [[ "$code" != "200" ]]; then
    echo "CRITICAL: Rollback health check failed for $host$route (HTTP $code)." >&2
    printf '%s stage=%s sha=%s op=rollback status=failed detail="%s_http_%s"\n' \
      "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$stage" "$target_sha" "$host" "$code" >> "$audit_log"
    exit 1
  fi
done

ln -sfnT "$target_dir" "$root/current"
printf '%s %s %s (rollback)\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$stage" "$target_sha" >> "$root/release-history.log"
printf '%s stage=%s sha=%s op=rollback status=succeeded detail="app_only_db_untouched"\n' \
  "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$stage" "$target_sha" >> "$audit_log"
echo "ROLLBACK_SUCCEEDED stage=$stage sha=$target_sha"
