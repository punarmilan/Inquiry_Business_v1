#!/usr/bin/env bash
# Staging bootstrap, SSH/secret check, synthetic seed & live verification for isolated ie-staging.
# Never touches production Atlas, /var/www/Inquiry_Business_v1, or live production containers.
set -euo pipefail
umask 077

MODE="${1:-}"
RELEASE_DIR="/opt/inquiryexperts-release"
REPO_URL="https://github.com/punarmilan/Inquiry_Business_v1.git"
STAGING_ENV="/etc/inquiry/staging/runtime.env"
DEPLOY_USER="iedeploy"
KEY_FILE="/root/ie-backups/iedeploy_ed25519"

usage() {
  echo "Usage: $0 <prep|verify>" >&2
  exit 64
}

[[ "$MODE" == "prep" || "$MODE" == "verify" ]] || usage
[[ "$(id -u)" -eq 0 ]] || { echo "ERROR: Run as root." >&2; exit 1; }
if [[ "$MODE" == prep && -e /usr/local/lib/inquiry-ci/ci-common.sh ]]; then
  echo 'CI access is managed by setup-ci-access.sh. Existing staging runtime is preserved.' >&2
  exit 1
fi
for bin in git docker curl openssl ssh ssh-keyscan python3 awk grep sed; do
  command -v "$bin" >/dev/null || { echo "ERROR: Missing required binary: $bin" >&2; exit 1; }
done

if [[ "$MODE" == "prep" ]]; then
  echo "============================================================"
  echo " InquiryExperts Staging Prep & iedeploy Verification"
  echo "============================================================"

  echo "[1/4] Checking VPS resource headroom & existing production protection..."
  avail_mb=$(free -m | awk 'NR==2{print $7}')
  avail_disk_gb=$(df -BG /srv | awk 'NR==2{gsub(/G/,"",$4); print $4}')
  echo "Available RAM: ${avail_mb} MiB | Free disk (/srv): ${avail_disk_gb} GB"
  if ! docker inspect ie-staging-redis-1 >/dev/null 2>&1; then
    [[ "$avail_mb" -ge 900 ]] || { echo "BLOCKED: Less than 900 MiB RAM available (${avail_mb} MiB) for safe isolated staging." >&2; exit 1; }
  else
    [[ "$avail_mb" -ge 500 ]] || { echo "BLOCKED: Less than 500 MiB RAM headroom (${avail_mb} MiB) with staging partial containers active." >&2; exit 1; }
  fi
  [[ "$avail_disk_gb" -ge 3 ]] || { echo "BLOCKED: Less than 3 GB disk free." >&2; exit 1; }
  for prod_c in lovenzea-gateway inquiryexperts-gateway-1 inquiryexperts-mobile-backend-1; do
    docker inspect --format '{{.State.Running}}' "$prod_c" 2>/dev/null | grep -qx true || {
      echo "ERROR: Expected live container $prod_c is not running." >&2
      exit 1
    }
  done

  echo "[2/4] Verifying $DEPLOY_USER SSH connectivity & sudoers without printing credentials..."
  [[ -f "$KEY_FILE" && -f /etc/sudoers.d/iedeploy ]] || {
    echo "ERROR: Missing $KEY_FILE or /etc/sudoers.d/iedeploy from Script 3." >&2
    exit 1
  }
  TMP_KH=$(mktemp)
  trap 'rm -f "$TMP_KH"' EXIT
  ssh-keyscan -H 127.0.0.1 > "$TMP_KH" 2>/dev/null
  ssh -i "$KEY_FILE" -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$TMP_KH" \
    "$DEPLOY_USER@127.0.0.1" \
    "sudo -n -l | grep -q '/usr/local/sbin/ie-release' && sudo -n -l | grep -q '/usr/local/sbin/ie-db-backup-restore' && echo '  OK: SSH keypair + sudoers verified for $DEPLOY_USER'"
  rm -f "$TMP_KH"
  trap - EXIT

  echo "[3/4] Updating isolated release checkout ($RELEASE_DIR) & /usr/local/sbin/ie-* wrappers..."
  mkdir -p "$RELEASE_DIR" /etc/inquiry/staging /srv/inquiry/staging/releases
  chmod 755 "$RELEASE_DIR" /srv/inquiry /srv/inquiry/staging /srv/inquiry/staging/releases
  chmod 700 /etc/inquiry /etc/inquiry/staging
  chown "$DEPLOY_USER:$DEPLOY_USER" /srv/inquiry/staging/releases
  if [[ ! -d "$RELEASE_DIR/.git" ]]; then
    git clone --no-checkout --filter=blob:none --branch release/candidate-v1 "$REPO_URL" "$RELEASE_DIR"
  fi
  git -c safe.directory="$RELEASE_DIR" -C "$RELEASE_DIR" remote set-url origin "$REPO_URL"
  git -c safe.directory="$RELEASE_DIR" -C "$RELEASE_DIR" fetch origin release/candidate-v1
  git -c safe.directory="$RELEASE_DIR" -C "$RELEASE_DIR" checkout -f FETCH_HEAD -- deploy/vps docker-compose.yml docker-compose.monitoring.yml monitoring
  for pair in \
    "deploy/vps/release.sh:/usr/local/sbin/ie-release" \
    "deploy/vps/db-backup-restore.sh:/usr/local/sbin/ie-db-backup-restore" \
    "deploy/vps/backup.sh:/usr/local/sbin/ie-backup"; do
    install -m 750 -o root -g root "$RELEASE_DIR/${pair%%:*}" "${pair##*:}"
  done

  echo "[4/4] Preparing isolated /etc/inquiry/staging/runtime.env (disposable MongoDB + test integrations only)..."
  if [[ ! -f "$STAGING_ENV" || "${FORCE_REGENERATE_STAGING_ENV:-false}" == "true" ]]; then
    STAGING_MONGO_PASS=$(openssl rand -hex 24)
    cat > "$STAGING_ENV" <<EOF
STAGING_MONGO_PASSWORD=$STAGING_MONGO_PASS
MONGO_URI=mongodb://staging_admin:${STAGING_MONGO_PASS}@staging-mongodb:27017/inquiryexperts_staging?authSource=admin
REDIS_PASSWORD=$(openssl rand -hex 24)
RATE_LIMIT_REDIS_PASSWORD=$(openssl rand -hex 24)
CACHE_NAMESPACE=ie-staging
MOBILE_JWT_ACCESS_SECRET=$(openssl rand -hex 32)
MOBILE_JWT_REFRESH_SECRET=$(openssl rand -hex 32)
MOBILE_OTP_PEPPER=$(openssl rand -hex 32)
WEB_JWT_ACCESS_SECRET=$(openssl rand -hex 32)
WEB_JWT_REFRESH_SECRET=$(openssl rand -hex 32)
MONITORING_METRICS_TOKEN=$(openssl rand -hex 24)
CACHE_METRICS_TOKEN=$(openssl rand -hex 24)
RAZORPAY_KEY_ID=rzp_test_stagingInquiry01
RAZORPAY_KEY_SECRET=staging_test_razorpay_secret_only
RAZORPAY_WEBHOOK_SECRET=staging_test_webhook_secret_only
OTP_DELIVERY_PROVIDER=webhook
OTP_WEBHOOK_URL=https://staging.inquiry.business/__staging_otp
OTP_WEBHOOK_SECRET=$(openssl rand -hex 24)
MOBILE_CORS_ORIGIN=https://staging.inquiry.business,https://admin.staging.inquiry.business
WEB_CORS_ORIGIN=https://staging.inquiry.business,https://admin.staging.inquiry.business
OLLAMA_BASE_URL=http://127.0.0.1:11434
EOF
    chmod 600 "$STAGING_ENV"
    echo "  Created $STAGING_ENV (chmod 600)."
  else
    echo "  Preserved existing $STAGING_ENV (chmod 600)."
  fi

  # Safety check: refuse if staging runtime.env points to Atlas, shares production DB name, or has inconsistent DB creds
  python3 - "$STAGING_ENV" <<'PY'
import sys
from urllib.parse import urlparse, parse_qs, unquote
vals = {}
with open(sys.argv[1], 'r', encoding='utf-8') as f:
    for raw in f:
        line = raw.strip()
        if '=' in line and not line.startswith('#'):
            k, v = line.split('=', 1)
            vals[k] = v
uri = vals.get('MONGO_URI', '')
if 'mongodb+srv://' in uri.lower() or 'hospital123' in uri.lower():
    raise SystemExit('ERROR: Staging runtime.env must not reference Atlas or placeholder credentials.')
u = urlparse(uri)
assert u.scheme == 'mongodb' and u.hostname == 'staging-mongodb' and u.port == 27017, 'Invalid staging MONGO_URI host/port'
assert u.path == '/inquiryexperts_staging' and parse_qs(u.query).get('authSource') == ['admin'], 'Invalid staging DB path/authSource'
pw = vals.get('STAGING_MONGO_PASSWORD', '')
assert unquote(u.username or '') == 'staging_admin' and unquote(u.password or '') == pw and len(pw) >= 32, 'Staging MONGO_URI and STAGING_MONGO_PASSWORD mismatch'
print('  OK: Staging MongoDB credentials consistent and strictly isolated from production.')
PY

  echo ""
  echo "STAGING_PREREQS_OK: Isolated staging runtime, disposable DB config, and iedeploy SSH/sudoers verified."
  echo "GitHub Variable VPS_DEPLOY_ENABLED can now be set to true, then run CI workflow_dispatch (branch: release/candidate-v1, target: staging)."
  exit 0
fi

# MODE == verify
echo "============================================================"
echo " InquiryExperts Staging Verification & Synthetic Qualification"
echo "============================================================"

[[ -f "$STAGING_ENV" ]] || { echo "ERROR: Missing $STAGING_ENV; run '$0 prep' first." >&2; exit 1; }

echo "[1/5] Checking isolated ie-staging containers & verifying live production unaffected..."
for c in \
  ie-staging-staging-mongodb-1 ie-staging-redis-1 ie-staging-redis-ratelimit-1 \
  ie-staging-mobile-backend-1 ie-staging-website-backend-1 ie-staging-website-frontend-1 \
  ie-staging-admin-frontend-1 ie-staging-gateway-1; do
  docker inspect --format '{{.State.Running}}' "$c" 2>/dev/null | grep -qx true || {
    echo "ERROR: Staging container $c is not running (run CI deploy-staging first)." >&2
    exit 1
  }
done
for prod_c in lovenzea-gateway inquiryexperts-gateway-1 inquiryexperts-mobile-backend-1 inquiryexperts-website-backend-1; do
  docker inspect --format '{{.State.Running}}' "$prod_c" 2>/dev/null | grep -qx true || {
    echo "ERROR: Production container $prod_c impacted!" >&2
    exit 1
  }
done
echo "  OK: All 8 staging containers running alongside intact production & LovenZea."

echo "[2/5] Verifying staging Redis & disposable DB isolation (zero production Atlas connection)..."
STAGING_CACHE_PASS=$(awk -F= '/^REDIS_PASSWORD=/{print substr($0,index($0,"=")+1); exit}' "$STAGING_ENV")
STAGING_RL_PASS=$(awk -F= '/^RATE_LIMIT_REDIS_PASSWORD=/{print substr($0,index($0,"=")+1); exit}' "$STAGING_ENV")
docker exec -e REDISCLI_AUTH="$STAGING_CACHE_PASS" ie-staging-redis-1 redis-cli ping | grep -qx PONG
docker exec -e REDISCLI_AUTH="$STAGING_RL_PASS" ie-staging-redis-ratelimit-1 redis-cli ping | grep -qx PONG
echo "  OK: Staging Redis cache and rate-limit instances healthy (PONG)."

echo "[3/5] Seeding synthetic test city, user & admin into disposable ie-staging DB..."
SYNTH_PASS=$(openssl rand -hex 12)
SYNTH_PHONE="+919999900001"
SYNTH_EMAIL="staging-admin@inquiry.business"

docker exec -e "SYNTH_PASS=$SYNTH_PASS" -e "SYNTH_PHONE=$SYNTH_PHONE" ie-staging-mobile-backend-1 node -e '
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const City = require("./src/models/City");
const User = require("./src/models/User");
const OtpVerification = require("./src/models/OtpVerification");
(async () => {
  const uri = process.env.MONGO_URI || "";
  if (!/staging-mongodb:27017\/inquiryexperts_staging/.test(uri)) {
    throw new Error("Refusing seed: not isolated staging-mongodb URI");
  }
  await mongoose.connect(uri);
  await OtpVerification.deleteMany({ identifier: process.env.SYNTH_PHONE });
  await City.findOneAndUpdate(
    { slug: "staging-synthetic-city" },
    {
      $set: {
        name: "StagingCity",
        state: "Maharashtra",
        slug: "staging-synthetic-city",
        center: { type: "Point", coordinates: [73.8567, 18.5204] },
        serviceRadiusKm: 15,
        localities: ["StagingZone"],
        isActive: true,
        offersEnabled: true,
        servicesEnabled: true,
      },
    },
    { upsert: true, new: true }
  );
  const hash = await bcrypt.hash(process.env.SYNTH_PASS, 10);
  await User.findOneAndUpdate(
    { phone: process.env.SYNTH_PHONE },
    {
      $set: {
        name: "Staging Synthetic User",
        phone: process.env.SYNTH_PHONE,
        accountType: "employer",
        passwordHash: hash,
        isActive: true,
        isBlocked: false,
      },
    },
    { upsert: true, new: true }
  );
  await mongoose.disconnect();
  console.log("  OK: Synthetic mobile city & user seeded.");
})().catch((e) => { console.error(e); process.exit(1); });
'

docker exec -e "SYNTH_PASS=$SYNTH_PASS" -e "SYNTH_EMAIL=$SYNTH_EMAIL" ie-staging-website-backend-1 node -e '
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const AdminUser = require("./src/models/AdminUser");
(async () => {
  const uri = process.env.MONGO_URI || "";
  if (!/staging-mongodb:27017\/inquiryexperts_staging/.test(uri)) {
    throw new Error("Refusing seed: not isolated staging-mongodb URI");
  }
  await mongoose.connect(uri);
  const hash = await bcrypt.hash(process.env.SYNTH_PASS, 10);
  await AdminUser.findOneAndUpdate(
    { email: process.env.SYNTH_EMAIL },
    {
      $set: {
        name: "Staging Synthetic Admin",
        email: process.env.SYNTH_EMAIL,
        passwordHash: hash,
        role: "admin",
        isActive: true,
      },
    },
    { upsert: true, new: true }
  );
  await mongoose.disconnect();
  console.log("  OK: Synthetic website admin seeded.");
})().catch((e) => { console.error(e); process.exit(1); });
'

echo "[4/5] Verifying live staging website, admin UI, API health, runtime, Redis cache & auth..."
curl -fsS --max-time 10 -o /dev/null "https://staging.inquiry.business/" && echo "  OK: Staging website HTTPS 200"
admin_code=$(curl -sS --max-time 10 --resolve "admin.staging.inquiry.business:8089:127.0.0.1" -o /dev/null -w '%{http_code}' "http://admin.staging.inquiry.business:8089/login")
[[ "$admin_code" == "200" ]] || { echo "ERROR: Staging admin login page returned HTTP $admin_code" >&2; exit 1; }
echo "  OK: Staging admin panel /login HTTP 200"

curl -fsS --max-time 10 "https://staging.inquiry.business/api/health/ready" >/dev/null && echo "  OK: Staging mobile API /health/ready"
curl -fsS --max-time 10 "https://staging.inquiry.business/webapi/health/ready" >/dev/null && echo "  OK: Staging website API /health/ready"
curl -fsS --max-time 10 "https://staging.inquiry.business/api/ui/runtime?rendererVersion=6" | grep -q '"success"' && echo "  OK: Staging /ui/runtime valid"

curl -fsS --max-time 10 "https://staging.inquiry.business/api/cities" >/dev/null
curl -fsS --max-time 10 "https://staging.inquiry.business/api/cities" | grep -q 'StagingCity' && echo "  OK: Synthetic /api/cities live & cached"
db_keys=$(docker exec -e REDISCLI_AUTH="$STAGING_CACHE_PASS" ie-staging-redis-1 redis-cli -n 0 DBSIZE | tr -d '\r')
echo "  OK: Staging Redis DB0 key count: $db_keys"

curl -fsS --max-time 10 -X POST "https://staging.inquiry.business/__staging_otp" -H "Content-Type: application/json" -d '{"probe":true}' | grep -q '"ok":true' && echo "  OK: Staging OTP webhook sink HTTP 200"
otp_code=$(curl -sS --max-time 12 -o /dev/null -w '%{http_code}' -X POST "https://staging.inquiry.business/api/auth/send-otp" \
  -H "Content-Type: application/json" -d "{\"phone\":\"$SYNTH_PHONE\",\"intent\":\"login\"}")
[[ "$otp_code" == "200" ]] || { echo "ERROR: Staging /api/auth/send-otp returned HTTP $otp_code" >&2; exit 1; }
echo "  OK: Staging synthetic OTP flow delivered via test webhook (HTTP 200)"

mob_login=$(curl -fsS --max-time 10 -X POST "https://staging.inquiry.business/api/auth/login" \
  -H "Content-Type: application/json" -d "{\"phone\":\"$SYNTH_PHONE\",\"password\":\"$SYNTH_PASS\"}")
echo "$mob_login" | grep -q '"accessToken"' || { echo "ERROR: Staging mobile login missing accessToken" >&2; exit 1; }
echo "  OK: Staging mobile authentication verified"

admin_login=$(curl -fsS --max-time 10 -X POST "https://staging.inquiry.business/webapi/auth/login" \
  -H "Content-Type: application/json" -d "{\"email\":\"$SYNTH_EMAIL\",\"password\":\"$SYNTH_PASS\"}")
admin_token=$(printf '%s' "$admin_login" | python3 -c "import json,sys; d=json.load(sys.stdin); assert d.get('accessToken'); print(d['accessToken'], end='')")
curl -fsS --max-time 10 -H "Authorization: Bearer $admin_token" "https://staging.inquiry.business/webapi/auth/me" | grep -q "$SYNTH_EMAIL"
echo "  OK: Staging admin login & JWT /auth/me verified"

echo "[5/5] Verifying internal metrics routes remain blocked (404)..."
for p in "/api/internal/metrics" "/webapi/__internal/metrics"; do
  ic=$(curl -sS --max-time 8 -o /dev/null -w '%{http_code}' "https://staging.inquiry.business$p")
  [[ "$ic" == "404" ]] || { echo "ERROR: Expected 404 on $p, got $ic" >&2; exit 1; }
done
echo "  OK: Staging internal metrics endpoints blocked (404)"
echo "STAGING_VERIFICATION_SUCCEEDED"
