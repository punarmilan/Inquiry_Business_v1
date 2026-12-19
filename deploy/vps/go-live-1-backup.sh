#!/usr/bin/env bash
# Script 1: Read-only VPS prerequisite verification & timestamped, secret-protected configuration backups.
# Safe to run on live VPS; modifies no running containers, proxies, databases, or unrelated services.
set -euo pipefail
umask 077

OUTER_NGINX="/var/www/lovenzea_v1/gateway.nginx.conf"
IE_DIR="/var/www/Inquiry_Business_v1"
INNER_NGINX="$IE_DIR/nginx/nginx.conf"
TIMESTAMP=$(date -u +%Y%m%dT%H%M%SZ)
BACKUP_ROOT="/root/ie-backups"
BACKUP_DIR="$BACKUP_ROOT/$TIMESTAMP"

echo "============================================================"
echo " InquiryExperts Script 1: Backup & Prerequisite Verification"
echo " Timestamp (UTC): $TIMESTAMP"
echo "============================================================"

[[ "$(id -u)" -eq 0 ]] || { echo "ERROR: Run as root (sudo -i)." >&2; exit 1; }
for bin in docker curl grep sed tar awk python3 certbot; do
  command -v "$bin" >/dev/null || { echo "ERROR: Missing required binary: $bin" >&2; exit 1; }
done
[[ -f "$OUTER_NGINX" ]] || { echo "ERROR: Outer Nginx config not found: $OUTER_NGINX" >&2; exit 1; }
[[ -f "$INNER_NGINX" ]] || { echo "ERROR: Inner Nginx config not found: $INNER_NGINX" >&2; exit 1; }
[[ -d "/etc/letsencrypt" ]] || { echo "ERROR: Missing /etc/letsencrypt" >&2; exit 1; }

if systemctl is-active --quiet nginx 2>/dev/null; then
  echo "ERROR: Host systemd nginx is active; expected lovenzea-gateway Docker container to own 80/443." >&2
  exit 1
fi
docker inspect --format '{{.State.Running}}' lovenzea-gateway 2>/dev/null | grep -qx true || {
  echo "ERROR: lovenzea-gateway container is not running." >&2
  exit 1
}
docker inspect --format '{{.State.Running}}' inquiryexperts-gateway-1 2>/dev/null | grep -qx true || {
  echo "ERROR: inquiryexperts-gateway-1 container is not running." >&2
  exit 1
}

mkdir -p "$BACKUP_ROOT" "$BACKUP_DIR"
chmod 700 "$BACKUP_ROOT" "$BACKUP_DIR"

echo "[1/6] Backing up outer/inner Nginx configs, Compose manifests, .env files, and /etc/letsencrypt..."
cp -a "$OUTER_NGINX" "$BACKUP_DIR/lovenzea-gateway.nginx.conf.bak"
cp -a "$INNER_NGINX" "$BACKUP_DIR/ie-inner.nginx.conf.bak"
for f in "$IE_DIR"/docker-compose*.yml; do
  [[ -f "$f" ]] && cp -a "$f" "$BACKUP_DIR/$(basename "$f").bak"
done
find "$IE_DIR" -maxdepth 3 -name '.env*' -type f 2>/dev/null | while IFS= read -r envfile; do
  safe_name=$(echo "${envfile#$IE_DIR/}" | tr '/' '__')
  cp -a "$envfile" "$BACKUP_DIR/${safe_name}.bak"
  chmod 600 "$BACKUP_DIR/${safe_name}.bak"
done
tar czf "$BACKUP_DIR/letsencrypt-backup.tgz" -C / etc/letsencrypt
(cd "$IE_DIR" && git rev-parse HEAD > "$BACKUP_DIR/ie-git-head.txt" 2>/dev/null || echo "unknown" > "$BACKUP_DIR/ie-git-head.txt")
(cd "$IE_DIR" && git status --short > "$BACKUP_DIR/ie-git-status.txt" 2>/dev/null || true)

echo "[2/6] Recording live container images, digests, mounts, and Compose state..."
: > "$BACKUP_DIR/container-inventory.txt"
: > "$BACKUP_DIR/pre-cutover-images.env"
for c in \
  lovenzea-gateway \
  inquiryexperts-gateway-1 \
  inquiryexperts-mobile-backend-1 \
  inquiryexperts-website-backend-1 \
  inquiryexperts-website-frontend-1 \
  inquiryexperts-admin-frontend-1 \
  inquiryexperts-mongodb-1 \
  inquiryexperts-ollama-1; do
  if docker inspect "$c" >/dev/null 2>&1; then
    img=$(docker inspect --format '{{.Config.Image}}' "$c")
    id=$(docker inspect --format '{{.Image}}' "$c")
    digest=$(docker inspect --format '{{index .RepoDigests 0}}' "$c" 2>/dev/null || echo "$img")
    status=$(docker inspect --format '{{.State.Status}}' "$c")
    ports=$(docker inspect --format '{{range $p,$conf := .NetworkSettings.Ports}}{{$p}}->{{range $conf}}{{.HostIp}}:{{.HostPort}} {{end}}{{end}}' "$c")
    printf '%s | status=%s | image=%s | id=%s | digest=%s | ports=%s\n' "$c" "$status" "$img" "$id" "$digest" "$ports" | tee -a "$BACKUP_DIR/container-inventory.txt"
    case "$c" in
      inquiryexperts-mobile-backend-1) echo "PREV_MOBILE_IMAGE=${digest:-$img}" >> "$BACKUP_DIR/pre-cutover-images.env" ;;
      inquiryexperts-website-backend-1) echo "PREV_WEBSITE_IMAGE=${digest:-$img}" >> "$BACKUP_DIR/pre-cutover-images.env" ;;
      inquiryexperts-website-frontend-1) echo "PREV_WEBSITE_FRONTEND_IMAGE=${digest:-$img}" >> "$BACKUP_DIR/pre-cutover-images.env" ;;
      inquiryexperts-admin-frontend-1) echo "PREV_ADMIN_FRONTEND_IMAGE=${digest:-$img}" >> "$BACKUP_DIR/pre-cutover-images.env" ;;
      inquiryexperts-gateway-1) echo "PREV_GATEWAY_IMAGE=${digest:-$img}" >> "$BACKUP_DIR/pre-cutover-images.env" ;;
    esac
  else
    echo "$c | NOT_FOUND" | tee -a "$BACKUP_DIR/container-inventory.txt"
  fi
done

echo "[3/6] Verifying VPS resource headroom and container mounts..."
free -m | awk 'NR<=2{print}'
df -h / | awk 'NR<=2{print}'
swapon --show || true
echo "lovenzea-gateway mounts: $(docker inspect --format '{{range .Mounts}}{{.Source}}->{{.Destination}} {{end}}' lovenzea-gateway)"
echo "ie-gateway mounts:       $(docker inspect --format '{{range .Mounts}}{{.Source}}->{{.Destination}} {{end}}' inquiryexperts-gateway-1)"

echo "[4/6] Detecting production database provider (credentials redacted)..."
for c in inquiryexperts-mobile-backend-1 inquiryexperts-website-backend-1; do
  raw_uri=$(docker exec "$c" printenv MONGO_URI 2>/dev/null || true)
  redacted=$(echo "$raw_uri" | sed -E 's|^([a-zA-Z0-9+.-]+://)[^/@]+@|\1<redacted>@|; s|\?.*$||')
  echo "$c MONGO_URI => ${redacted:-UNSET}"
done
echo "Environment variable presence check on live mobile-backend (NO VALUES PRINTED):"
for k in MONGO_URI JWT_ACCESS_SECRET JWT_REFRESH_SECRET OTP_PEPPER OTP_DELIVERY_PROVIDER MSG91_AUTH_KEY TWILIO_ACCOUNT_SID OTP_WEBHOOK_URL RAZORPAY_KEY_ID RAZORPAY_KEY_SECRET RAZORPAY_WEBHOOK_SECRET CLOUDINARY_CLOUD_NAME CORS_ORIGIN REDIS_ENABLED REDIS_PASSWORD; do
  len=$(docker exec inquiryexperts-mobile-backend-1 sh -c 'eval "v=\${$1:-}"; printf %s "${#v}"' _ "$k" 2>/dev/null || echo 0)
  printf '  %-25s => %s\n' "$k" "$([[ "$len" -gt 0 ]] && echo "SET (len=$len)" || echo "MISSING")"
done
echo "Website-backend env KEY names only:"
docker exec inquiryexperts-website-backend-1 env 2>/dev/null | cut -d= -f1 | sort | tr '\n' ' ' && echo

echo "[5/6] Checking current upstream health, nginx syntax, and ACME webroot reachability..."
docker exec lovenzea-gateway nginx -t
docker exec inquiryexperts-gateway-1 nginx -t
for port in 5010 5011 5012 5013 8088; do
  code=$(curl -sS --max-time 4 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$port" || echo "000")
  ready=""
  if [[ "$port" == "5010" || "$port" == "5011" ]]; then
    ready=" (/health/ready=$(curl -sS --max-time 4 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$port/health/ready" || echo 000))"
  fi
  echo "Loopback :$port HTTP=$code$ready"
done

echo "--- Active InquiryExperts directives in outer gateway ---"
grep -nE 'server_name|inquiry\.business|well-known|acme-challenge|8088|ssl_certificate' "$OUTER_NGINX" || true
echo "--- Existing Certbot certificates ---"
certbot certificates 2>/dev/null | grep -E 'Certificate Name|Domains|Expiry|Certificate Path|Private Key' || true

if [[ -d /var/www/certbot ]]; then
  mkdir -p /var/www/certbot/.well-known/acme-challenge
  probe="ie-probe-$TIMESTAMP"
  printf 'ok-%s\n' "$TIMESTAMP" > "/var/www/certbot/.well-known/acme-challenge/$probe"
  for dom in inquiry.business api.inquiry.business webapi.inquiry.business staging.inquiry.business monitor.inquiry.business; do
    acode=$(curl -sS --max-time 6 -o /dev/null -w '%{http_code}' "http://$dom/.well-known/acme-challenge/$probe" || echo 000)
    echo "ACME HTTP probe http://$dom/.well-known/acme-challenge/$probe => HTTP $acode"
  done
  rm -f "/var/www/certbot/.well-known/acme-challenge/$probe"
else
  echo "WARN: /var/www/certbot does not exist on host."
fi

chmod 600 "$BACKUP_DIR"/*
ln -sfn "$BACKUP_DIR" "$BACKUP_ROOT/latest"

cat > "$BACKUP_DIR/rollback-gateways.sh" <<EOF
#!/usr/bin/env bash
set -euo pipefail
cat "$BACKUP_DIR/lovenzea-gateway.nginx.conf.bak" > "$OUTER_NGINX"
cat "$BACKUP_DIR/ie-inner.nginx.conf.bak" > "$INNER_NGINX"
docker exec lovenzea-gateway nginx -t && docker exec lovenzea-gateway nginx -s reload
docker exec inquiryexperts-gateway-1 nginx -t && docker exec inquiryexperts-gateway-1 nginx -s reload
echo "Gateway rollback complete from $BACKUP_DIR"
EOF
chmod 700 "$BACKUP_DIR/rollback-gateways.sh"

echo "[6/6] Script 1 complete. Backups & rollback helper ready at: $BACKUP_DIR"
echo "Rollback command (do not run unless needed): $BACKUP_DIR/rollback-gateways.sh"
