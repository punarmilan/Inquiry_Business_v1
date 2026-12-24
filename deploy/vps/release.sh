#!/usr/bin/env bash
# Root-owned host entry point for InquiryExperts staging and production deployments.
# Promotes pre-built immutable @sha256: artifacts, enforces safety/preflight gates,
# prevents stale releases & duplicate gateways, tracks last-known-good, and rolls back
# application containers automatically on failure (never downgrades or restores MongoDB).
set -euo pipefail
umask 077

usage() {
  echo "Usage: $0 <staging|production> <40-hex-sha> <64-hex-bundle-digest> [--allow-stale]" >&2
  exit 64
}

[[ $# -ge 3 && $# -le 4 ]] || usage
stage=$1
release_sha=$2
bundle_digest=$3
allow_stale=false
if [[ $# -eq 4 ]]; then
  [[ "$4" == "--allow-stale" && -z "${SUDO_USER:-}" ]] || usage
  allow_stale=true
fi

[[ "$stage" =~ ^(staging|production)$ && "$release_sha" =~ ^[0-9a-f]{40}$ && "$bundle_digest" =~ ^[0-9a-f]{64}$ ]] || usage
[[ "$(id -u)" -eq 0 ]] || { echo "ERROR: Run as root (via least-privilege sudo)." >&2; exit 1; }
cd /
source /usr/local/lib/inquiry-ci/ci-common.sh

root="/srv/inquiry/$stage"
envfile="/etc/inquiry/$stage/runtime.env"
release_dir=$(approved_release "$stage" "$release_sha") || { echo 'ERROR: Bundle was not approved by root.' >&2; exit 1; }
[[ "$(<"$release_dir/.approved-sha256")" == "$bundle_digest" ]] || { echo 'ERROR: Approved bundle digest mismatch.' >&2; exit 1; }
log_dir="$root/logs"
audit_log="$root/audit.log"
history_log="$root/release-history.log"
trusted_path "$root" && trusted_path "$envfile" || { echo 'ERROR: Untrusted release state or runtime config.' >&2; exit 1; }
mkdir -p "$log_dir"
trusted_path "$log_dir" || exit 1
for log in "$audit_log" "$history_log"; do
  if [[ -e "$log" || -L "$log" ]]; then trusted_path "$log" && [[ -f "$log" ]] || exit 1; fi
done
chmod 700 "$log_dir"

# Shared lock across deploy, rollback, and backup operations.
exec 9>"$CI_LOCK"
flock -w 90 9 || { echo "ERROR: Another deployment operation holds the CI lock." >&2; exit 75; }

audit_event() {
  local status=$1 detail=$2
  printf '%s stage=%s sha=%s op=release status=%s detail="%s"\n' \
    "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$stage" "$release_sha" "$status" "${detail//\"/\'}" >> "$audit_log"
}

[[ -d "$release_dir" ]] || { echo "ERROR: Release directory missing: $release_dir" >&2; exit 1; }
cd "$release_dir"
[[ -f "$envfile" && -f images.env && -f compose.vps.json && -f environment && "$(cat environment)" == "$stage" ]] || {
  echo "ERROR: Missing runtime.env or invalid release bundle for $stage." >&2
  exit 1
}

image_lines=$(grep -Ec '^(MOBILE_BACKEND|WEBSITE_BACKEND|ADMIN_FRONTEND|WEBSITE_FRONTEND|GATEWAY|OLLAMA)_IMAGE=[a-z0-9./_-]+@sha256:[a-f0-9]{64}$' images.env)
total_lines=$(wc -l < images.env)
[[ "$image_lines" -ge 5 && "$image_lines" == "$total_lines" ]] || {
  echo "ERROR: images.env must contain only immutable @sha256: references." >&2
  exit 1
}

# Stale-release protection: refuse deploying an older commit timestamp over a newer release.
if [[ "$allow_stale" != "true" && -L "$root/current" && -f "$release_dir/release.meta.json" ]]; then
  current_dir=$(approved_pointer "$stage" "$root/current" || true)
  if [[ -n "$current_dir" && "$current_dir" != "$release_dir" && -f "$current_dir/release.meta.json" ]]; then
    python3 - "$current_dir/release.meta.json" "$release_dir/release.meta.json" <<'PY' || {
import json, sys
cur = json.load(open(sys.argv[1]))
nxt = json.load(open(sys.argv[2]))
cur_ts = int(cur.get("commit_ts") or 0)
nxt_ts = int(nxt.get("commit_ts") or 0)
if cur_ts > 0 and nxt_ts > 0 and nxt_ts < cur_ts:
    raise SystemExit(f"BLOCKED: Refusing stale release ({nxt.get('sha','')[:12]} ts={nxt_ts} < current {cur.get('sha','')[:12]} ts={cur_ts}). Use ie-rollback for intentional revert.")
PY
      audit_event "blocked" "stale_release_rejected"
      exit 1
    }
  fi
fi

# Prevent starting duplicate production gateway on port 8088 if legacy 'inquiryexperts' project owns it.
if [[ "$stage" == "production" ]]; then
  if docker inspect inquiryexperts-gateway-1 >/dev/null 2>&1 && ! docker inspect ie-production-gateway-1 >/dev/null 2>&1; then
    echo "BLOCKED: Legacy Compose project 'inquiryexperts' (inquiryexperts-gateway-1) currently owns port 8088." >&2
    echo "Complete the one-time cutover migration to 'ie-production' before enabling automated production deploys." >&2
    audit_event "blocked" "legacy_inquiryexperts_project_owns_port_8088"
    exit 2
  fi
fi

# Resource headroom check.
avail_mb=$(free -m | awk 'NR==2{print $7}')
avail_disk_gb=$(df -BG /srv | awk 'NR==2{gsub(/G/,"",$4); print $4}')
min_ram=800
[[ "$stage" == "staging" ]] && min_ram=500
if [[ "$stage" == "staging" ]] && ! docker inspect ie-staging-redis-1 >/dev/null 2>&1; then
  min_ram=900
fi
[[ "$avail_mb" -ge "$min_ram" ]] || {
  echo "BLOCKED: Insufficient available RAM (${avail_mb} MiB < ${min_ram} MiB)." >&2
  audit_event "blocked" "insufficient_ram_${avail_mb}MiB"
  exit 1
}
[[ "$avail_disk_gb" -ge 3 ]] || {
  echo "BLOCKED: Insufficient free disk on /srv (${avail_disk_gb} GB < 3 GB)." >&2
  audit_event "blocked" "insufficient_disk_${avail_disk_gb}GB"
  exit 1
}

# Strict runtime safety validation (no secrets printed).
python3 - "$stage" "$envfile" <<'PY' || { audit_event "blocked" "runtime_safety_validation_failed"; exit 2; }
import re, sys
stage, path = sys.argv[1], sys.argv[2]
kv = {}
with open(path, encoding="utf-8") as f:
    for raw in f:
        line = raw.strip()
        if line and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1)
            kv[k] = v

if kv.get("OTP_DEV_RESPONSE_ENABLED", "false").strip().lower() == "true":
    raise SystemExit("BLOCKED: OTP_DEV_RESPONSE_ENABLED must never be true in staging or production.")

staging_display_on = kv.get("STAGING_OTP_DISPLAY_ENABLED", "false").strip().lower() == "true"
app_env = kv.get("APP_ENV", "").strip().lower()
if stage == "production":
    if staging_display_on:
        raise SystemExit("BLOCKED: STAGING_OTP_DISPLAY_ENABLED must never be true in production.")
    if kv.get("STAGING_OTP_DISPLAY_KEY", "").strip():
        raise SystemExit("BLOCKED: STAGING_OTP_DISPLAY_KEY must not be configured in production.")
    if app_env == "staging":
        raise SystemExit("BLOCKED: APP_ENV must not be staging in production runtime config.")
elif staging_display_on:
    if app_env not in ("", "staging"):
        raise SystemExit("BLOCKED: APP_ENV must be staging when STAGING_OTP_DISPLAY_ENABLED=true.")
    if kv.get("DREAMZ_SMS_ENABLED", "false").strip().lower() == "true":
        raise SystemExit("BLOCKED: DREAMZ_SMS_ENABLED must remain false when STAGING_OTP_DISPLAY_ENABLED=true.")
    display_key = kv.get("STAGING_OTP_DISPLAY_KEY", "").strip()
    if len(display_key) < 32 or re.match(r"^(?:dev-|test-)|change[-_ ]?me|placeholder", display_key, re.I):
        raise SystemExit("BLOCKED: STAGING_OTP_DISPLAY_KEY must be a non-placeholder secret of at least 32 chars.")
    for other_name in ("MOBILE_JWT_ACCESS_SECRET", "MOBILE_JWT_REFRESH_SECRET", "MOBILE_OTP_PEPPER", "OTP_WEBHOOK_SECRET"):
        other_val = kv.get(other_name, "").strip()
        if other_val and display_key == other_val:
            raise SystemExit(f"BLOCKED: STAGING_OTP_DISPLAY_KEY must not reuse {other_name}.")
    allow_raw = kv.get("STAGING_OTP_ALLOWED_IDENTIFIERS", "").strip()
    if not allow_raw or "*" in allow_raw:
        raise SystemExit("BLOCKED: STAGING_OTP_ALLOWED_IDENTIFIERS must contain explicit test identifiers without wildcards.")

online_payments = kv.get("ONLINE_PAYMENTS_ENABLED", "false").strip().lower() == "true"
rzp_mode = kv.get("RAZORPAY_MODE", "test").strip().lower()
rzp_key = kv.get("RAZORPAY_KEY_ID", "").strip()
if online_payments:
    if rzp_mode == "test" and not re.match(r"^rzp_test_[A-Za-z0-9]+$", rzp_key):
        raise SystemExit("BLOCKED: RAZORPAY_KEY_ID must be a Test Mode key (rzp_test_*) while ONLINE_PAYMENTS_ENABLED=true and RAZORPAY_MODE=test.")
    if rzp_mode == "live" and not re.match(r"^rzp_live_[A-Za-z0-9]+$", rzp_key):
        raise SystemExit("BLOCKED: RAZORPAY_KEY_ID must be a Live Mode key (rzp_live_*) while ONLINE_PAYMENTS_ENABLED=true and RAZORPAY_MODE=live.")

provider = kv.get("OTP_DELIVERY_PROVIDER", "").strip().lower()
if stage == "staging":
    if provider != "webhook":
        raise SystemExit("BLOCKED: Staging OTP_DELIVERY_PROVIDER must be 'webhook'.")
    if kv.get("OTP_WEBHOOK_URL", "").strip() not in (
        "https://staging.inquiry.business/__staging_otp",
        "https://otp.staging.inquiry.business/send",
    ):
        raise SystemExit("BLOCKED: Staging OTP_WEBHOOK_URL must use the approved synthetic sink.")
    if kv.get("DREAMZ_SMS_ENABLED", "false").strip().lower() == "true":
        raise SystemExit("BLOCKED: DREAMZ_SMS_ENABLED must remain false in staging.")
else:
    req_prod = ["MONGO_URI", "MOBILE_JWT_ACCESS_SECRET", "MOBILE_JWT_REFRESH_SECRET", "MOBILE_OTP_PEPPER",
                "WEB_JWT_ACCESS_SECRET", "WEB_JWT_REFRESH_SECRET"]
    if online_payments:
        req_prod += ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET"]
    for req in req_prod:
        if not kv.get(req, "").strip():
            raise SystemExit(f"BLOCKED: Missing mandatory production variable: {req}")
    if provider == "msg91":
        if not (kv.get("MSG91_AUTH_KEY", "").strip() and kv.get("MSG91_TEMPLATE_ID", "").strip()):
            raise SystemExit("BLOCKED: MSG91 requires MSG91_AUTH_KEY and MSG91_TEMPLATE_ID.")
    elif provider == "twilio":
        if not (kv.get("TWILIO_ACCOUNT_SID", "").strip() and kv.get("TWILIO_AUTH_TOKEN", "").strip() and kv.get("TWILIO_FROM", "").strip()):
            raise SystemExit("BLOCKED: Twilio requires TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM.")
    elif provider == "webhook":
        if not kv.get("OTP_WEBHOOK_URL", "").strip().startswith("https://"):
            raise SystemExit("BLOCKED: Webhook OTP provider requires an https:// OTP_WEBHOOK_URL.")
    elif provider == "dreamz":
        if kv.get("DREAMZ_SMS_ENABLED", "false").strip().lower() != "true":
            raise SystemExit("BLOCKED: Dreamz provider selected but DREAMZ_SMS_ENABLED is not true.")
        url = kv.get("DREAMZ_SMS_URL", "").strip()
        if not url.startswith("https://") or re.match(r"^https://[^/]*@", url):
            raise SystemExit("BLOCKED: DREAMZ_SMS_URL must be https:// without embedded credentials.")
        if not (kv.get("DREAMZ_SMS_APIKEY", "").strip() or (kv.get("DREAMZ_SMS_USERNAME", "").strip() and kv.get("DREAMZ_SMS_PASSWORD", "").strip())):
            raise SystemExit("BLOCKED: Dreamz requires DREAMZ_SMS_APIKEY or username+password.")
        for dq in ("DREAMZ_SMS_PEID", "DREAMZ_SMS_SENDER_ID", "DREAMZ_SMS_TEMPLATE_ID"):
            if not kv.get(dq, "").strip():
                raise SystemExit(f"BLOCKED: Missing {dq} for Dreamz SMS.")
        app_hash = kv.get("DREAMZ_SMS_APP_HASH", "").strip()
        if app_hash and not re.match(r"^[A-Za-z0-9+/]{11}$", app_hash):
            raise SystemExit("BLOCKED: DREAMZ_SMS_APP_HASH must be 11-char base64.")
    else:
        raise SystemExit(f"BLOCKED: No functional production OTP_DELIVERY_PROVIDER configured (got '{provider or 'MISSING'}').")
print(f"  OK: Runtime safety validation passed for {stage} (otp_provider={provider}, online_payments={'enabled' if online_payments else 'disabled'}, razorpay_mode={rzp_mode}).")
PY

dc() { docker compose -p "ie-$stage" --env-file "$envfile" --env-file images.env -f compose.vps.json "$@"; }
dc config --quiet

domain=inquiry.business
gateway_port=8088
if [[ "$stage" == "staging" ]]; then
  domain="staging.$domain"
  gateway_port=8089
  if [[ "$(docker network inspect -f '{{.Internal}}/{{.Driver}}' ie-staging-edge)" != true/bridge ]] ||
     ! docker inspect -f '{{range $name, $_ := .NetworkSettings.Networks}}{{println $name}}{{end}}' lovenzea-gateway | grep -Fxq ie-staging-edge; then
    echo 'ERROR: The staging edge bridge and outer gateway attachment must be verified before deployment.' >&2
    exit 1
  fi
  if command -v node >/dev/null 2>&1; then
    dc config --format json | node deploy/vps/check-staging.cjs
  else
    mob_img=$(awk -F= '/^MOBILE_BACKEND_IMAGE=/{print substr($0,index($0,"=")+1); exit}' images.env)
    dc config --format json | docker run --rm -i --network none \
      -v /etc/inquiry/staging:/etc/inquiry/staging:ro \
      -v "$PWD/deploy/vps:/check:ro" \
      "$mob_img" node /check/check-staging.cjs
  fi
fi

# Production preflight: require fresh verified encrypted backup + read-only DB index/duplicate check.
if [[ "$stage" == "production" ]]; then
  db_backup=$(readlink -f /var/backups/inquiryexperts/production/latest.archive.gz.enc 2>/dev/null || true)
  max_age_sec="${BACKUP_MAX_AGE_SECONDS:-3600}"
  [[ -n "$db_backup" && -f "$db_backup" && -f "${db_backup}.sha256" ]] || {
    echo "BLOCKED: Verified encrypted production backup missing." >&2
    audit_event "blocked" "missing_verified_backup"
    exit 2
  }
  backup_age=$(( $(date -u +%s) - $(stat -c %Y "$db_backup") ))
  [[ "$backup_age" -le "$max_age_sec" ]] || {
    echo "BLOCKED: Production backup is stale (${backup_age}s > ${max_age_sec}s)." >&2
    audit_event "blocked" "stale_backup_${backup_age}s"
    exit 2
  }
  /usr/local/sbin/ie-db-backup-restore verify-archive production "$db_backup" >/dev/null
  echo "  OK: Production backup checksum & archive integrity verified (age=${backup_age}s)."
fi

# Capture rollback metadata BEFORE touching running containers.
previous_release=""
if [[ -L "$root/current" ]]; then
  previous_release=$(approved_pointer "$stage" "$root/current" || true)
fi
snapshot_file="$release_dir/pre-deploy-snapshot.json"
python3 - "$stage" "$release_sha" "$previous_release" "$snapshot_file" <<'PY'
import datetime, json, subprocess, sys
stage, sha, prev, out = sys.argv[1:5]
project = f"ie-{stage}"
containers = {}
for svc in ("mobile-backend", "website-backend", "website-frontend", "admin-frontend", "gateway"):
    name = f"{project}-{svc}-1"
    img = subprocess.getoutput(f"docker inspect --format '{{{{.Config.Image}}}}' '{name}' 2>/dev/null").strip()
    img_id = subprocess.getoutput(f"docker inspect --format '{{{{.Image}}}}' '{name}' 2>/dev/null").strip()
    if "Error" not in img and img:
        containers[svc] = {"image": img, "id": img_id}
with open(out, "w", encoding="utf-8") as f:
    json.dump({
        "captured_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "stage": stage,
        "target_sha": sha,
        "previous_release": prev,
        "running_before": containers,
    }, f, indent=2)
PY

# Read-only MongoDB connectivity & duplicate-key migration compatibility check (production).
if [[ "$stage" == "production" ]]; then
  mob_img=$(awk -F= '/^MOBILE_BACKEND_IMAGE=/{print substr($0,index($0,"=")+1); exit}' images.env)
  docker pull "$mob_img" >/dev/null
  MONGO_URI_VAL=$(awk -F= '/^MONGO_URI=/{print substr($0,index($0,"=")+1); exit}' "$envfile")
  docker run --rm --network host -e "CHECK_URI=$MONGO_URI_VAL" "$mob_img" node -e '
    const mongoose = require("mongoose");
    (async () => {
      await mongoose.connect(process.env.CHECK_URI, { autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 5000, maxPoolSize: 2, readPreference: "secondaryPreferred" });
      const db = mongoose.connection.db;
      const pDup = await db.collection("payments").aggregate([
        { $match: { providerPaymentId: { $type: "string", $gt: "" } } },
        { $group: { _id: "$providerPaymentId", c: { $sum: 1 } } },
        { $match: { c: { $gt: 1 } } },
        { $count: "dups" },
      ], { maxTimeMS: 5000 }).toArray();
      const wDup = await db.collection("wallettransactions").aggregate([
        { $match: { payment: { $type: "objectId" } } },
        { $group: { _id: "$payment", c: { $sum: 1 } } },
        { $match: { c: { $gt: 1 } } },
        { $count: "dups" },
      ], { maxTimeMS: 5000 }).toArray();
      await mongoose.disconnect();
      if ((pDup[0]?.dups || 0) > 0 || (wDup[0]?.dups || 0) > 0) {
        console.error("Duplicate keys detected; migration compatibility check failed.");
        process.exit(1);
      }
      console.log("  OK: Read-only MongoDB connectivity and duplicate-key compatibility verified.");
    })().catch((e) => { console.error("MongoDB compatibility check failed:", e.name); process.exit(1); });
  '
  unset MONGO_URI_VAL
fi

save_failure_logs() {
  local ts
  ts=$(date -u +%Y%m%dT%H%M%SZ)
  local fail_log="$log_dir/failed-$release_sha-$ts.log"
  {
    echo "=== FAILED RELEASE $stage $release_sha ($ts) ==="
    docker compose -p "ie-$stage" --env-file "$envfile" --env-file images.env -f compose.vps.json ps -a || true
    local log_svcs=(mobile-backend website-backend gateway)
    for opt_svc in prometheus grafana alertmanager metrics-collector; do
      if grep -q "\"$opt_svc\"" compose.vps.json; then
        log_svcs+=("$opt_svc")
      fi
    done
    docker compose -p "ie-$stage" --env-file "$envfile" --env-file images.env -f compose.vps.json logs --no-color --tail 80 "${log_svcs[@]}" 2>&1 \
      | sed -E 's/(password|apikey|api_key|secret|token|authorization)=[^&[:space:]]+/\1=[REDACTED]/Ig; s/mongodb(\+srv)?:\/\/[^@[:space:]]+@/mongodb\1:\/\/[REDACTED]@/g' || true
  } > "$fail_log" 2>&1 || true
  chmod 600 "$fail_log"
  echo "Failure logs preserved at $fail_log" >&2
}

rollback_app() {
  save_failure_logs
  local rollback_target="$previous_release"
  if [[ -z "$rollback_target" || ! -d "$rollback_target" ]] && [[ -L "$root/last-known-good" ]]; then
    rollback_target=$(approved_pointer "$stage" "$root/last-known-good" || true)
  fi
  if [[ -z "$rollback_target" || ! -d "$rollback_target" ]]; then
    echo "ERROR: Release failed and no previous verified application release exists for automatic rollback." >&2
    audit_event "failed" "no_rollback_target"
    return 1
  fi
  echo "Rolling back $stage application containers to $rollback_target (database and monitoring volumes untouched)..." >&2
  cd "$rollback_target"
  if docker compose -p "ie-$stage" --env-file "$envfile" --env-file images.env -f compose.vps.json up -d --remove-orphans --wait --wait-timeout 300; then
    ln -sfnT "$rollback_target" "$root/current"
    local rb_code
    rb_code=$(curl -sS --max-time 10 --noproxy '*' --resolve "api.$domain:$gateway_port:127.0.0.1" -o /dev/null -w '%{http_code}' "http://api.$domain:$gateway_port/health/ready" || echo "000")
    echo "Rollback health check (api.$domain/health/ready): HTTP $rb_code" >&2
    audit_event "rolled_back" "restored=$(basename "$rollback_target") health=$rb_code"
  else
    audit_event "rollback_failed" "target=$(basename "$rollback_target")"
    echo "CRITICAL: Automatic rollback command failed for $stage." >&2
  fi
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
  ok=0
  for attempt in 1 2 3; do
    code=$(curl -sS --max-time 12 --noproxy '*' --resolve "$host:$gateway_port:127.0.0.1" -o /dev/null -w '%{http_code}' "http://$host:$gateway_port$route" || echo "000")
    if [[ "$code" == "200" ]]; then ok=1; break; fi
    sleep 3
  done
  if [[ "$ok" -ne 1 ]]; then
    echo "Gateway smoke check failed for $host$route (last HTTP $code)" >&2
    rollback_app
    exit 1
  fi
done

# Verify internal metrics endpoints stay blocked (404) through the gateway.
for metric_path in "/internal/metrics" "/__internal/metrics"; do
  mc=$(curl -sS --max-time 8 --noproxy '*' --resolve "api.$domain:$gateway_port:127.0.0.1" -o /dev/null -w '%{http_code}' "http://api.$domain:$gateway_port$metric_path" || echo "000")
  if [[ "$mc" != "404" ]]; then
    echo "Security check failed: api.$domain$metric_path returned HTTP $mc (expected 404)." >&2
    rollback_app
    exit 1
  fi
done

if [[ -n "$previous_release" && -d "$previous_release" && "$previous_release" != "$release_dir" ]]; then
  ln -sfnT "$previous_release" "$root/previous-release"
fi
ln -sfnT "$release_dir" "$root/current"
ln -sfnT "$release_dir" "$root/last-known-good"
printf '%s %s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$stage" "$release_sha" >> "$history_log"
audit_event "succeeded" "promoted_and_verified"
echo "RELEASE_SUCCEEDED stage=$stage sha=$release_sha"
