#!/usr/bin/env bash
# Root-owned host entry point. Accept only reviewed, locally installed artifacts.
set -euo pipefail
umask 077
[[ $# == 2 && $1 =~ ^(staging|production)$ && $2 =~ ^[0-9a-f]{40}$ ]] || exit 64
stage=$1
root=/srv/inquiry/$stage
exec 9>/run/lock/inquiry-release.lock
flock -n 9
cd "$root/releases/$2"
envfile=/etc/inquiry/$stage/runtime.env
[[ -f $envfile && -f images.env && $(cat environment) == "$stage" ]]
[[ $(grep -Ec '^(MOBILE_BACKEND|WEBSITE_BACKEND|ADMIN_FRONTEND|WEBSITE_FRONTEND|GATEWAY|OLLAMA)_IMAGE=[a-z0-9./_-]+@sha256:[a-f0-9]{64}$' images.env) == 6 ]]
[[ $(wc -l < images.env) == 6 ]]
dc() { docker compose -p "ie-$stage" --env-file "$envfile" --env-file images.env -f compose.vps.json "$@"; }
dc config --quiet
domain=inquiry.business
if [[ $stage == staging ]]; then
  domain=staging.$domain
  grep -qxE 'RAZORPAY_KEY_ID=rzp_test_[A-Za-z0-9]+' "$envfile"
  dc config --format json | node deploy/vps/check-staging.cjs
fi
dc pull
dc up -d --wait --wait-timeout 600
dc exec -T gateway nginx -t
for route in "$domain/" "admin.$domain/login" "web-api.$domain/health/ready" "app-api.$domain/health/ready"; do
  host=${route%%/*}
  [[ $(curl -sS --max-time 12 --noproxy '*' --resolve "$host:443:127.0.0.1" -o /dev/null -w '%{http_code}' "https://$route") == 200 ]]
done
ln -sfn "$PWD" "$root/current"
