#!/usr/bin/env bash
# Root-only, idempotent provisioning of private monitoring credentials & Grafana datasource config.
# Never prints secrets. Generates bcrypt hashes using the approved mobile-backend image (zero host npm dependency).
set -euo pipefail
umask 077

stage=${1:-}
[[ "$stage" =~ ^(staging|production)$ ]] || { echo "Usage: $0 <staging|production>" >&2; exit 64; }
[[ "$(id -u)" -eq 0 ]] || { echo "ERROR: Run as root." >&2; exit 1; }

dir="/etc/inquiry/$stage"
envfile="$dir/runtime.env"
[[ -d "$dir" && -f "$envfile" && ! -L "$envfile" ]] || { echo "ERROR: Missing $envfile" >&2; exit 1; }
chmod 700 "$dir"
mkdir -p "$dir/runtime/textfile"
chmod 755 "$dir/runtime" "$dir/runtime/textfile"

# Ensure required env values exist in runtime.env without modifying unrelated keys or printing values.
read_env() {
  local key=$1
  awk -F= -v k="$key" '$1==k { sub(/^[^=]*=/, ""); print; exit }' "$envfile"
}

REDIS_PW=$(read_env REDIS_PASSWORD)
RL_PW=$(read_env RATE_LIMIT_REDIS_PASSWORD)
[[ ${#REDIS_PW} -ge 24 && ${#RL_PW} -ge 24 ]] || {
  echo "ERROR: REDIS_PASSWORD and RATE_LIMIT_REDIS_PASSWORD (>=24 chars) must exist in $envfile" >&2
  exit 1
}

METRICS_TOKEN=$(read_env MONITORING_METRICS_TOKEN)
if [[ ${#METRICS_TOKEN} -lt 32 ]]; then
  METRICS_TOKEN=$(openssl rand -hex 24)
  printf '\nMONITORING_METRICS_TOKEN=%s\n' "$METRICS_TOKEN" >> "$envfile"
fi
chmod 600 "$envfile"

# Locate an approved mobile-backend image containing bcryptjs (never falls back to unpinned tags).
mob_img=""
for candidate in \
  "/srv/inquiry/$stage/current/images.env" \
  "/var/lib/inquiry-ci/releases/$stage"; do
  if [[ -f "$candidate" ]]; then
    mob_img=$(awk -F= '$1=="MOBILE_BACKEND_IMAGE"{print substr($0,index($0,"=")+1); exit}' "$candidate")
    [[ -n "$mob_img" ]] && break
  fi
done
if [[ -z "$mob_img" && -d "/var/lib/inquiry-ci/releases/$stage" ]]; then
  latest_meta=$(find "/var/lib/inquiry-ci/releases/$stage" -maxdepth 2 -name images.env -printf '%T@ %p\n' 2>/dev/null | sort -nr | head -n1 | cut -d' ' -f2-)
  if [[ -n "$latest_meta" && -f "$latest_meta" ]]; then
    mob_img=$(awk -F= '$1=="MOBILE_BACKEND_IMAGE"{print substr($0,index($0,"=")+1); exit}' "$latest_meta")
  fi
fi
if [[ -z "$mob_img" ]]; then
  mob_img=$(docker inspect --format '{{.Config.Image}}' "ie-${stage}-mobile-backend-1" 2>/dev/null || true)
fi
[[ -n "$mob_img" ]] || { echo "ERROR: Could not find an approved mobile-backend image for bcrypt hashing." >&2; exit 1; }
docker image inspect "$mob_img" >/dev/null 2>&1 || docker pull "$mob_img" >/dev/null

gen_secret() {
  local name=$1
  local target="$dir/$name"
  if [[ ! -s "$target" ]]; then
    openssl rand -hex 24 > "$target"
  fi
}

gen_secret prometheus-password
gen_secret alertmanager-password
gen_secret grafana-password

printf '%s\n' "$METRICS_TOKEN" > "$dir/metrics-token"
printf '%s\n' "$REDIS_PW" > "$dir/redis-password"
printf '%s\n' "$RL_PW" > "$dir/ratelimit-password"

PROM_PW=$(<"$dir/prometheus-password")
AM_PW=$(<"$dir/alertmanager-password")

bcrypt_hash() {
  local pw=$1
  docker run --rm --network none -e "PW_INPUT=$pw" "$mob_img" node -e \
    'const b=require("bcryptjs"); process.stdout.write(b.hashSync(process.env.PW_INPUT,10));'
}

PROM_HASH=$(bcrypt_hash "$PROM_PW")
AM_HASH=$(bcrypt_hash "$AM_PW")
[[ "$PROM_HASH" == \$2* && "$AM_HASH" == \$2* ]] || { echo "ERROR: Failed to generate bcrypt hashes." >&2; exit 1; }

python3 - "$dir" "$PROM_HASH" "$AM_HASH" "$PROM_PW" <<'PY'
import json, pathlib, sys
d = pathlib.Path(sys.argv[1])
prom_hash, am_hash, prom_pw = sys.argv[2:5]
(d / "prometheus-web.yml").write_text(json.dumps({"basic_auth_users": {"monitoring-prom": prom_hash}}) + "\n")
(d / "alertmanager-web.yml").write_text(json.dumps({"basic_auth_users": {"monitoring-alert": am_hash}}) + "\n")
(d / "datasources.yml").write_text(json.dumps({
    "apiVersion": 1,
    "datasources": [{
        "name": "InquiryExperts Prometheus",
        "uid": "inquiry-prometheus",
        "type": "prometheus",
        "access": "proxy",
        "url": "http://prometheus:9090",
        "isDefault": True,
        "basicAuth": True,
        "basicAuthUser": "monitoring-prom",
        "secureJsonData": {"basicAuthPassword": prom_pw},
        "jsonData": {"httpMethod": "POST", "timeInterval": "30s"},
    }],
}) + "\n")
PY

AM_WEBHOOK=$(read_env ALERTMANAGER_WEBHOOK_URL)
if [[ -n "$AM_WEBHOOK" ]]; then
  [[ "$AM_WEBHOOK" =~ ^https:// ]] || { echo "ERROR: ALERTMANAGER_WEBHOOK_URL must use https://" >&2; exit 1; }
  printf '%s\n' "$AM_WEBHOOK" > "$dir/notify-url"
  chown 65534:65534 "$dir/notify-url"
  chmod 0400 "$dir/notify-url"
fi

# Strict permissions inside 0700 root:root /etc/inquiry/<stage>.
# Individual bind mounts are read by non-root container UIDs: Grafana=472, Prom/Alertmanager=65534, Node=1000.
chown 472:472 "$dir/grafana-password" "$dir/datasources.yml"
chmod 0400 "$dir/grafana-password" "$dir/datasources.yml"

chown 65534:65534 "$dir/prometheus-web.yml" "$dir/alertmanager-web.yml"
chmod 0400 "$dir/prometheus-web.yml" "$dir/alertmanager-web.yml"

chown 0:0 "$dir/prometheus-password" "$dir/alertmanager-password" "$dir/metrics-token" "$dir/redis-password" "$dir/ratelimit-password"
chmod 0444 "$dir/prometheus-password" "$dir/alertmanager-password" "$dir/metrics-token" "$dir/redis-password" "$dir/ratelimit-password"

# Verify zero world-access on parent directory.
[[ "$(stat -c '%u %a' "$dir")" == "0 700" ]] || { echo "ERROR: $dir permissions unexpected" >&2; exit 1; }
echo "MONITORING_SECRETS_READY stage=$stage files_dir=$dir"
