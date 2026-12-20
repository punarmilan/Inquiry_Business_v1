#!/usr/bin/env bash
# Root-owned host entry point. Promotes pre-built immutable artifacts and rolls back automatically on failure.
# Database state is never downgraded automatically during an application rollback.
set -euo pipefail
umask 077

[[ $# == 2 && $1 =~ ^(staging|production)$ && $2 =~ ^[0-9a-f]{40}$ ]] || exit 64
stage=$1
release_sha=$2
root=/srv/inquiry/$stage

exec 9>/run/lock/inquiry-release.lock
flock -n 9

previous_release=""
if [[ -L "$root/current" ]]; then
  previous_release=$(readlink -f "$root/current" || true)
fi

cd "$root/releases/$release_sha"
envfile=/etc/inquiry/$stage/runtime.env
[[ -f $envfile && -f images.env && $(cat environment) == "$stage" ]]

image_lines=$(grep -Ec '^(MOBILE_BACKEND|WEBSITE_BACKEND|ADMIN_FRONTEND|WEBSITE_FRONTEND|GATEWAY|OLLAMA)_IMAGE=[a-z0-9./_-]+@sha256:[a-f0-9]{64}$' images.env)
total_lines=$(wc -l < images.env)
[[ $image_lines -ge 5 && $image_lines == "$total_lines" ]]

dc() { docker compose -p "ie-$stage" --env-file "$envfile" --env-file images.env -f compose.vps.json "$@"; }
dc config --quiet

domain=inquiry.business
gateway_port=8088
if [[ $stage == staging ]]; then
  domain=staging.$domain
  gateway_port=8089
  grep -qxE 'RAZORPAY_KEY_ID=rzp_test_[A-Za-z0-9]+' "$envfile"
  if command -v node >/dev/null 2>&1; then
    dc config --format json | node deploy/vps/check-staging.cjs
  else
    mob_img=$(awk -F= '/^MOBILE_BACKEND_IMAGE=/{print substr($0,index($0,"=")+1); exit}' images.env)
    dc config --format json | docker run --rm -i --network none \
      -v /etc/inquiry/staging:/etc/inquiry/staging:ro \
      -v "$PWD/deploy/vps:/check:ro" \
      "$mob_img" node /check/check-staging.cjs
  fi
  if ! docker inspect ie-staging-gateway-1 >/dev/null 2>&1; then
    avail_mb=$(free -m | awk 'NR==2{print $7}')
    [[ "$avail_mb" -ge 900 ]] || { echo "Insufficient free RAM (${avail_mb} MiB < 900 MiB) to start isolated staging alongside live services" >&2; exit 1; }
  fi
fi

rollback_app() {
  if [[ -z $previous_release || ! -d $previous_release ]]; then
    echo "Release failed and no previous application release exists for automatic rollback." >&2
    return 1
  fi
  echo "Rolling back $stage application containers to $previous_release (database untouched)..." >&2
  cd "$previous_release"
  docker compose -p "ie-$stage" --env-file "$envfile" --env-file images.env -f compose.vps.json up -d --wait --wait-timeout 300
  ln -sfn "$previous_release" "$root/current"
}

dc pull
if ! dc up -d --wait --wait-timeout 600; then
  rollback_app
  exit 1
fi

if ! dc exec -T gateway nginx -t; then
  rollback_app
  exit 1
fi

for host in "$domain" "admin.$domain" "webapi.$domain" "api.$domain"; do
  route=/
  case "$host" in
    admin.*) route=/login ;;
    webapi.*|api.*) route=/health/ready ;;
  esac
  code=$(curl -sS --max-time 12 --noproxy '*' --resolve "$host:$gateway_port:127.0.0.1" -o /dev/null -w '%{http_code}' "http://$host:$gateway_port$route" || echo "000")
  if [[ $code != "200" ]]; then
    echo "Gateway smoke check failed for $host$route (HTTP $code)" >&2
    rollback_app
    exit 1
  fi
done

ln -sfn "$root/releases/$release_sha" "$root/current"
printf '%s %s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$stage" "$release_sha" >> "$root/release-history.log"
