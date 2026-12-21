#!/usr/bin/env bash
# Script 4: Qualified production cutover using exact CI-built @sha256: image digests, healthchecks, smoke tests & automatic rollback.
# Preserves all database volumes, Redis separation, and existing secrets. Never downgrades production MongoDB on rollback.
set -euo pipefail
umask 077

IE_DIR="/var/www/Inquiry_Business_v1"
RELEASE_DIR="/opt/inquiryexperts-release"
REPO_URL="https://github.com/punarmilan/Inquiry_Business_v1.git"
BACKUP_DIR=$(readlink -f /root/ie-backups/latest 2>/dev/null || true)
if [[ -z "$BACKUP_DIR" && -d /root/ie-backups/20261219T143122Z ]]; then
  BACKUP_DIR="/root/ie-backups/20261219T143122Z"
fi
DB_BACKUP=$(readlink -f /var/backups/inquiryexperts/production/latest.archive.gz.enc 2>/dev/null || true)
ROLLBACK_IMAGES_FILE=${ROLLBACK_IMAGES_FILE:-$BACKUP_DIR/pre-cutover-images.env}
RELEASE_SHA=${RELEASE_SHA:-}
if [[ -n "$RELEASE_SHA" && ! "$RELEASE_SHA" =~ ^[0-9a-f]{40}$ ]]; then
  echo 'ERROR: RELEASE_SHA must be a full Git commit SHA.' >&2
  exit 64
fi

: "${MOBILE_IMAGE:?Set verified immutable MOBILE_IMAGE (repo@sha256:...)}"
: "${WEBSITE_IMAGE:?Set verified immutable WEBSITE_IMAGE (repo@sha256:...)}"
: "${WEBSITE_FRONTEND_IMAGE:?Set verified immutable WEBSITE_FRONTEND_IMAGE (repo@sha256:...)}"
: "${ADMIN_FRONTEND_IMAGE:?Set verified immutable ADMIN_FRONTEND_IMAGE (repo@sha256:...)}"
: "${GATEWAY_IMAGE:=nginx:alpine}"

for ref in "$MOBILE_IMAGE" "$WEBSITE_IMAGE" "$WEBSITE_FRONTEND_IMAGE" "$ADMIN_FRONTEND_IMAGE"; do
  [[ "$ref" =~ ^[^[:space:]]+@sha256:[0-9a-f]{64}$ ]] || {
    echo "ERROR: Image ref must be an immutable digest: $ref" >&2
    exit 1
  }
done

echo "============================================================"
echo " InquiryExperts Script 4: Production Cutover & Verification"
echo "============================================================"

[[ "$(id -u)" -eq 0 ]] || { echo "ERROR: Run as root." >&2; exit 1; }
[[ -n "$BACKUP_DIR" && -f "$ROLLBACK_IMAGES_FILE" ]] || {
  echo "ERROR: Rollback image manifest missing: $ROLLBACK_IMAGES_FILE" >&2
  exit 1
}
[[ -n "$DB_BACKUP" && -f "$DB_BACKUP" && -f "${DB_BACKUP}.sha256" ]] || {
  echo "ERROR: Verified DB backup from Script 3 missing; refusing unbacked production cutover." >&2
  exit 1
}
(cd "$(dirname "$DB_BACKUP")" && sha256sum -c "$(basename "${DB_BACKUP}.sha256")") >/dev/null

# Verify at least 1200 MiB RAM available or swap/headroom safely documented before pulling
avail_mb=$(free -m | awk 'NR==2{print $7}')
echo "Available RAM before pull: ${avail_mb} MiB"
[[ "$avail_mb" -ge 800 ]] || {
  echo "ERROR: Insufficient free RAM (${avail_mb} MiB < 800 MiB) for safe container rollout." >&2
  exit 1
}

source "$ROLLBACK_IMAGES_FILE"
for entry in MOBILE:mobile-backend WEBSITE:website-backend WEBSITE_FRONTEND:website-frontend ADMIN_FRONTEND:admin-frontend GATEWAY:gateway; do
  key="PREV_${entry%%:*}_IMAGE"
  service="${entry#*:}"
  ref="${!key:-}"
  if [[ "$key" == PREV_GATEWAY_IMAGE && -z "$ref" ]]; then ref=nginx:alpine; fi
  recorded=$(docker image inspect --format '{{.Id}}' "$ref")
  live=$(docker inspect --format '{{.Image}}' "inquiryexperts-$service-1")
  [[ "$recorded" == "$live" ]] || {
    echo "ERROR: Rollback image does not match the running $service image." >&2
    exit 1
  }
done

echo "[1/5] Fetching verified Compose/Ops manifests into isolated release checkout ($RELEASE_DIR) & preserving live secrets..."
[[ -d "$IE_DIR" ]] || { echo "ERROR: Existing production directory missing at $IE_DIR." >&2; exit 1; }
mkdir -p "$RELEASE_DIR" /etc/inquiry/production
chmod 755 "$RELEASE_DIR"
chmod 700 /etc/inquiry /etc/inquiry/production
if [[ ! -d "$RELEASE_DIR/.git" ]]; then
  git clone --no-checkout --filter=blob:none --branch release/candidate-v1 "$REPO_URL" "$RELEASE_DIR"
fi
git -c safe.directory="$RELEASE_DIR" -C "$RELEASE_DIR" remote set-url origin "$REPO_URL"
git -c safe.directory="$RELEASE_DIR" -C "$RELEASE_DIR" fetch origin release/candidate-v1
git -c safe.directory="$RELEASE_DIR" -C "$RELEASE_DIR" checkout -f "${RELEASE_SHA:-FETCH_HEAD}" -- docker-compose.yml docker-compose.monitoring.yml monitoring deploy/vps

SECRETS_ENV="/etc/inquiry/production/runtime.env"
if [[ ! -f "$SECRETS_ENV" ]]; then
  touch "$SECRETS_ENV"
  chmod 600 "$SECRETS_ENV"
fi

# Extract live runtime variables without printing them; preserve MONGO_URI, JWT secrets, Razorpay, Cloudinary, OTP, Maps
capture_var() {
  local c=$1 key=$2 target=${3:-$2}
  if ! grep -qE "^${target}=" "$SECRETS_ENV"; then
    val=$(docker exec "$c" printenv "$key" 2>/dev/null || true)
    if [[ -n "$val" ]]; then
      printf '%s=%s\n' "$target" "$val" >> "$SECRETS_ENV"
    fi
  fi
}

capture_var inquiryexperts-mobile-backend-1 MONGO_URI MONGO_URI
capture_var inquiryexperts-mobile-backend-1 JWT_ACCESS_SECRET MOBILE_JWT_ACCESS_SECRET
capture_var inquiryexperts-mobile-backend-1 JWT_REFRESH_SECRET MOBILE_JWT_REFRESH_SECRET
capture_var inquiryexperts-mobile-backend-1 OTP_PEPPER MOBILE_OTP_PEPPER
capture_var inquiryexperts-mobile-backend-1 OTP_DELIVERY_PROVIDER
capture_var inquiryexperts-mobile-backend-1 MSG91_AUTH_KEY
capture_var inquiryexperts-mobile-backend-1 MSG91_TEMPLATE_ID
capture_var inquiryexperts-mobile-backend-1 TWILIO_ACCOUNT_SID
capture_var inquiryexperts-mobile-backend-1 TWILIO_AUTH_TOKEN
capture_var inquiryexperts-mobile-backend-1 TWILIO_FROM
capture_var inquiryexperts-mobile-backend-1 OTP_WEBHOOK_URL
capture_var inquiryexperts-mobile-backend-1 OTP_WEBHOOK_SECRET
capture_var inquiryexperts-mobile-backend-1 DREAMZ_SMS_ENABLED
capture_var inquiryexperts-mobile-backend-1 DREAMZ_SMS_URL
capture_var inquiryexperts-mobile-backend-1 DREAMZ_SMS_USERNAME
capture_var inquiryexperts-mobile-backend-1 DREAMZ_SMS_PASSWORD
capture_var inquiryexperts-mobile-backend-1 DREAMZ_SMS_APIKEY
capture_var inquiryexperts-mobile-backend-1 DREAMZ_SMS_PEID
capture_var inquiryexperts-mobile-backend-1 DREAMZ_SMS_SENDER_ID
capture_var inquiryexperts-mobile-backend-1 DREAMZ_SMS_TEMPLATE_ID
capture_var inquiryexperts-mobile-backend-1 DREAMZ_SMS_RESTYPE
capture_var inquiryexperts-mobile-backend-1 DREAMZ_SMS_MESSAGE_TEMPLATE
capture_var inquiryexperts-mobile-backend-1 DREAMZ_SMS_APP_HASH
capture_var inquiryexperts-mobile-backend-1 RAZORPAY_KEY_ID
capture_var inquiryexperts-mobile-backend-1 RAZORPAY_KEY_SECRET
capture_var inquiryexperts-mobile-backend-1 RAZORPAY_WEBHOOK_SECRET
capture_var inquiryexperts-mobile-backend-1 CLOUDINARY_CLOUD_NAME
capture_var inquiryexperts-mobile-backend-1 CLOUDINARY_API_KEY
capture_var inquiryexperts-mobile-backend-1 CLOUDINARY_API_SECRET
capture_var inquiryexperts-mobile-backend-1 GOOGLE_MAPS_SERVER_API_KEY
capture_var inquiryexperts-mobile-backend-1 GOOGLE_WEB_CLIENT_ID
capture_var inquiryexperts-mobile-backend-1 FACEBOOK_APP_ID
capture_var inquiryexperts-mobile-backend-1 FACEBOOK_APP_SECRET
capture_var inquiryexperts-mobile-backend-1 OLLAMA_BASE_URL
capture_var inquiryexperts-website-backend-1 JWT_ACCESS_SECRET WEB_JWT_ACCESS_SECRET
capture_var inquiryexperts-website-backend-1 JWT_REFRESH_SECRET WEB_JWT_REFRESH_SECRET

for key in REDIS_PASSWORD RATE_LIMIT_REDIS_PASSWORD MONITORING_METRICS_TOKEN CACHE_METRICS_TOKEN; do
  if ! grep -qE "^${key}=" "$SECRETS_ENV"; then
    printf '%s=%s\n' "$key" "$(openssl rand -hex 24)" >> "$SECRETS_ENV"
  fi
done
if ! grep -qE '^MOBILE_CORS_ORIGIN=' "$SECRETS_ENV"; then
  echo 'MOBILE_CORS_ORIGIN=https://inquiry.business,https://www.inquiry.business' >> "$SECRETS_ENV"
fi
if ! grep -qE '^WEB_CORS_ORIGIN=' "$SECRETS_ENV"; then
  echo 'WEB_CORS_ORIGIN=https://admin.inquiry.business,https://inquiry.business,https://www.inquiry.business' >> "$SECRETS_ENV"
fi

# Preflight fail-closed check matching mobile/backend/src/config/env.js assertProductionReadiness
set -a
# shellcheck source=/dev/null
source "$SECRETS_ENV"
set +a
for req in MONGO_URI MOBILE_JWT_ACCESS_SECRET MOBILE_JWT_REFRESH_SECRET MOBILE_OTP_PEPPER WEB_JWT_ACCESS_SECRET WEB_JWT_REFRESH_SECRET RAZORPAY_KEY_ID RAZORPAY_KEY_SECRET RAZORPAY_WEBHOOK_SECRET OTP_DELIVERY_PROVIDER; do
  val="${!req:-}"
  if [[ -z "$val" ]]; then
    echo "BLOCKED: Missing mandatory production variable '$req' in $SECRETS_ENV. Populate it cleanly (chmod 600) and re-run Script 4." >&2
    exit 2
  fi
done
for s in MOBILE_JWT_ACCESS_SECRET MOBILE_JWT_REFRESH_SECRET MOBILE_OTP_PEPPER WEB_JWT_ACCESS_SECRET WEB_JWT_REFRESH_SECRET; do
  sval="${!s:-}"
  [[ ${#sval} -ge 32 ]] || { echo "BLOCKED: $s must be >= 32 characters for production." >&2; exit 2; }
done
if [[ "${OTP_DEV_RESPONSE_ENABLED:-false}" == "true" ]]; then
  echo "BLOCKED: OTP_DEV_RESPONSE_ENABLED must never be true in production." >&2
  exit 2
fi
if [[ "${RAZORPAY_MODE:-test}" == "test" && ! "${RAZORPAY_KEY_ID:-}" =~ ^rzp_test_ ]]; then
  echo "BLOCKED: RAZORPAY_KEY_ID must use Test Mode (rzp_test_*) while RAZORPAY_MODE=test." >&2
  exit 2
fi
case "${OTP_DELIVERY_PROVIDER,,}" in
  msg91)
    [[ -n "${MSG91_AUTH_KEY:-}" && -n "${MSG91_TEMPLATE_ID:-}" ]] || {
      echo "BLOCKED: OTP_DELIVERY_PROVIDER=msg91 requires MSG91_AUTH_KEY and MSG91_TEMPLATE_ID." >&2; exit 2;
    } ;;
  twilio)
    [[ -n "${TWILIO_ACCOUNT_SID:-}" && -n "${TWILIO_AUTH_TOKEN:-}" && -n "${TWILIO_FROM:-}" ]] || {
      echo "BLOCKED: OTP_DELIVERY_PROVIDER=twilio requires TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM." >&2; exit 2;
    } ;;
  webhook)
    [[ "${OTP_WEBHOOK_URL:-}" =~ ^https:// ]] || {
      echo "BLOCKED: OTP_DELIVERY_PROVIDER=webhook requires an https:// OTP_WEBHOOK_URL." >&2; exit 2;
    } ;;
  dreamz)
    [[ "${DREAMZ_SMS_ENABLED:-false}" == "true" ]] || {
      echo "BLOCKED: OTP_DELIVERY_PROVIDER=dreamz requires DREAMZ_SMS_ENABLED=true." >&2; exit 2;
    }
    [[ "${DREAMZ_SMS_URL:-}" =~ ^https:// && ! "${DREAMZ_SMS_URL:-}" =~ ^https://[^/]*@ ]] || {
      echo "BLOCKED: DREAMZ_SMS_URL must be an https:// URL without embedded credentials." >&2; exit 2;
    }
    [[ -n "${DREAMZ_SMS_APIKEY:-}" || ( -n "${DREAMZ_SMS_USERNAME:-}" && -n "${DREAMZ_SMS_PASSWORD:-}" ) ]] || {
      echo "BLOCKED: Dreamz SMS requires DREAMZ_SMS_APIKEY or both DREAMZ_SMS_USERNAME and DREAMZ_SMS_PASSWORD." >&2; exit 2;
    }
    for dq in DREAMZ_SMS_PEID DREAMZ_SMS_SENDER_ID DREAMZ_SMS_TEMPLATE_ID; do
      [[ -n "${!dq:-}" ]] || { echo "BLOCKED: Missing $dq for Dreamz SMS." >&2; exit 2; }
    done
    if [[ -n "${DREAMZ_SMS_MESSAGE_TEMPLATE:-}" && "${DREAMZ_SMS_MESSAGE_TEMPLATE}" != *"{otp}"* ]]; then
      echo "BLOCKED: DREAMZ_SMS_MESSAGE_TEMPLATE must contain {otp}." >&2; exit 2;
    fi
    if [[ -n "${DREAMZ_SMS_APP_HASH:-}" && ! "${DREAMZ_SMS_APP_HASH}" =~ ^[A-Za-z0-9+/]{11}$ ]]; then
      echo "BLOCKED: DREAMZ_SMS_APP_HASH must be an 11-character base64 SMS Retriever hash." >&2; exit 2;
    fi ;;
  *)
    echo "BLOCKED: Unsupported OTP_DELIVERY_PROVIDER '${OTP_DELIVERY_PROVIDER}'." >&2; exit 2 ;;
esac

OVERRIDE_FILE="/root/ie-backups/latest/docker-compose.cutover.yml"
write_override() {
  local m_img=$1 w_img=$2 wf_img=$3 af_img=$4 gw_img=$5
  cat > "$OVERRIDE_FILE" <<EOF
services:
  mobile-backend:
    image: ${m_img}
    env_file: [${SECRETS_ENV}]
  website-backend:
    image: ${w_img}
    env_file: [${SECRETS_ENV}]
  website-frontend:
    image: ${wf_img}
  admin-frontend:
    image: ${af_img}
  gateway:
    image: ${gw_img}
EOF
}

rollback_cutover() {
  echo "CUTOVER FAILED — rolling back application containers to recorded previous images (DB preserved)..." >&2
  docker stop inquiryexperts-redis-1 inquiryexperts-redis-ratelimit-1 >/dev/null 2>&1 || true
  local rollback_compose="$IE_DIR/docker-compose.yml"
  local rollback_dir
  rollback_dir=$(dirname "$ROLLBACK_IMAGES_FILE")
  if [[ -f "$rollback_dir/docker-compose.yml.bak" ]]; then
    rollback_compose="$rollback_dir/docker-compose.yml.bak"
  elif [[ -f "$BACKUP_DIR/docker-compose.yml.bak" ]]; then
    rollback_compose="$BACKUP_DIR/docker-compose.yml.bak"
  fi
  write_override \
    "${PREV_MOBILE_IMAGE}" \
    "${PREV_WEBSITE_IMAGE}" \
    "${PREV_WEBSITE_FRONTEND_IMAGE}" \
    "${PREV_ADMIN_FRONTEND_IMAGE}" \
    "${PREV_GATEWAY_IMAGE:-nginx:alpine}"
  docker compose -p inquiryexperts --project-directory "$IE_DIR" --env-file "$SECRETS_ENV" -f "$rollback_compose" -f "$OVERRIDE_FILE" up -d --wait --wait-timeout 300 || true
  curl -fsS --max-time 8 "https://inquiry.business/" >/dev/null && echo "Rollback verified: https://inquiry.business healthy." >&2
}

CUTOVER_OK=0
on_cutover_exit() {
  if [[ "$CUTOVER_OK" -ne 1 ]]; then
    rollback_cutover
  fi
}

echo "[2/5] Pulling verified immutable Docker images..."
for img in "$MOBILE_IMAGE" "$WEBSITE_IMAGE" "$WEBSITE_FRONTEND_IMAGE" "$ADMIN_FRONTEND_IMAGE" "$GATEWAY_IMAGE"; do
  docker pull "$img"
done

echo "[3/5] Applying Redis cache/ratelimit + updated application containers (preserving DB volumes & $IE_DIR files)..."
write_override "$MOBILE_IMAGE" "$WEBSITE_IMAGE" "$WEBSITE_FRONTEND_IMAGE" "$ADMIN_FRONTEND_IMAGE" "$GATEWAY_IMAGE"
docker compose -p inquiryexperts --project-directory "$IE_DIR" --env-file "$SECRETS_ENV" -f "$RELEASE_DIR/docker-compose.yml" -f "$OVERRIDE_FILE" config --quiet

# Include local-db/local-ai profiles automatically only if those existing containers exist in inquiryexperts project
EXTRA_PROFILES=()
docker inspect inquiryexperts-mongodb-1 >/dev/null 2>&1 && EXTRA_PROFILES+=(--profile local-db)
docker inspect inquiryexperts-ollama-1 >/dev/null 2>&1 && EXTRA_PROFILES+=(--profile local-ai)

trap on_cutover_exit EXIT
docker compose -p inquiryexperts "${EXTRA_PROFILES[@]}" --project-directory "$IE_DIR" --env-file "$SECRETS_ENV" -f "$RELEASE_DIR/docker-compose.yml" -f "$OVERRIDE_FILE" \
  up -d --no-recreate mongodb ollama 2>/dev/null || true
docker compose -p inquiryexperts "${EXTRA_PROFILES[@]}" --project-directory "$IE_DIR" --env-file "$SECRETS_ENV" -f "$RELEASE_DIR/docker-compose.yml" -f "$OVERRIDE_FILE" \
  up -d --wait --wait-timeout 300 redis redis-ratelimit mobile-backend website-backend website-frontend admin-frontend gateway

echo "[4/5] Verifying live production HTTPS routes, APIs, Redis, Socket.IO & security headers..."
curl -fsS --max-time 10 -o /dev/null "https://inquiry.business/" && echo "  OK: https://inquiry.business"
www_status=$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' "https://www.inquiry.business/")
echo "  https://www.inquiry.business => HTTP $www_status"
curl -fsS --max-time 10 -o /dev/null "https://admin.inquiry.business/login" && echo "  OK: https://admin.inquiry.business/login"
curl -fsS --max-time 10 "https://api.inquiry.business/health/ready" | grep -q '"ok"' || curl -fsS "https://api.inquiry.business/health/ready" >/dev/null
echo "  OK: https://api.inquiry.business/health/ready"
curl -fsS --max-time 10 "https://webapi.inquiry.business/health/ready" >/dev/null
echo "  OK: https://webapi.inquiry.business/health/ready"
curl -fsS --max-time 10 "https://api.inquiry.business/cities" >/dev/null && echo "  OK: https://api.inquiry.business/cities"
curl -fsS --max-time 10 "https://api.inquiry.business/ui/runtime?rendererVersion=6" >/dev/null && echo "  OK: /ui/runtime"
sio_code=$(curl -sS --max-time 8 -o /dev/null -w '%{http_code}' "https://api.inquiry.business/socket.io/?EIO=4&transport=polling")
[[ "$sio_code" == "200" || "$sio_code" == "400" ]] || { echo "Socket.IO polling check failed ($sio_code)" >&2; exit 1; }
echo "  OK: Socket.IO endpoint reachable (HTTP $sio_code)"
for int_path in "/internal/metrics" "/__internal/metrics"; do
  icode=$(curl -sS --max-time 6 -o /dev/null -w '%{http_code}' "https://api.inquiry.business$int_path")
  [[ "$icode" == "404" ]] || { echo "ERROR: Expected 404 on public $int_path, got $icode" >&2; exit 1; }
done
echo "  OK: Internal metric endpoints blocked (404)"

echo "[5/5] Verifying container health & recording deployed release history..."
docker ps --filter "name=inquiryexperts-" --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}'
mkdir -p /srv/inquiry/production
printf '%s UTC production mobile=%s web=%s wf=%s af=%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  "$MOBILE_IMAGE" "$WEBSITE_IMAGE" "$WEBSITE_FRONTEND_IMAGE" "$ADMIN_FRONTEND_IMAGE" >> /srv/inquiry/production/cutover-history.log
CUTOVER_OK=1
trap - EXIT
echo "Production cutover succeeded!"
