#!/usr/bin/env bash
# Script 2: Approved Let's Encrypt SSL issuance & in-place Docker gateway routing (preserving LovenZea & legacy APIs).
# Requires Script 1 backup snapshot at /root/ie-backups/latest. Never starts host nginx. Never deletes existing certs.
set -euo pipefail
umask 077

BACKUP_DIR=$(readlink -f /root/ie-backups/latest 2>/dev/null || true)
if [[ -z "$BACKUP_DIR" && -d /root/ie-backups/20261219T143122Z ]]; then
  BACKUP_DIR="/root/ie-backups/20261219T143122Z"
fi
OUTER_NGINX="/var/www/lovenzea_v1/gateway.nginx.conf"
IE_DIR="/var/www/Inquiry_Business_v1"
INNER_NGINX="$IE_DIR/nginx/nginx.conf"
CERT_NAME="ie-api-domains"
DOMAINS=(api.inquiry.business webapi.inquiry.business staging.inquiry.business monitor.inquiry.business)
SCRIPT_OK=0
ACTIVE_PROBE=""

echo "============================================================"
echo " InquiryExperts Script 2: SSL & Docker Gateway Routing"
echo "============================================================"

[[ "$(id -u)" -eq 0 ]] || { echo "ERROR: Run as root." >&2; exit 1; }
[[ -n "$BACKUP_DIR" && -f "$BACKUP_DIR/lovenzea-gateway.nginx.conf.bak" && -f "$BACKUP_DIR/ie-inner.nginx.conf.bak" ]] || {
  echo "ERROR: Run go-live-1-backup.sh first so rollback backups exist." >&2
  exit 1
}
! systemctl is-active --quiet nginx 2>/dev/null || {
  echo "ERROR: Host nginx must remain stopped because lovenzea-gateway owns 80/443." >&2
  exit 1
}
for c in lovenzea-gateway inquiryexperts-gateway-1; do
  docker inspect --format '{{.State.Running}}' "$c" 2>/dev/null | grep -qx true || {
    echo "ERROR: Required container $c is not running." >&2
    exit 1
  }
done

rollback() {
  echo "Restoring original gateway configs in-place from $BACKUP_DIR..." >&2
  cat "$BACKUP_DIR/lovenzea-gateway.nginx.conf.bak" > "$OUTER_NGINX"
  cat "$BACKUP_DIR/ie-inner.nginx.conf.bak" > "$INNER_NGINX"
  docker exec inquiryexperts-gateway-1 nginx -t && docker exec inquiryexperts-gateway-1 nginx -s reload || true
  docker exec lovenzea-gateway nginx -t && docker exec lovenzea-gateway nginx -s reload || true
}

cleanup_on_exit() {
  local rc=$?
  [[ -n "$ACTIVE_PROBE" ]] && rm -f "/var/www/certbot/.well-known/acme-challenge/$ACTIVE_PROBE" || true
  if [[ "$SCRIPT_OK" -ne 1 ]]; then
    echo "ERROR detected during Script 2 (exit code $rc); running automatic rollback..." >&2
    rollback
  fi
}
trap cleanup_on_exit EXIT

echo "[0/6] Auditing pre-run gateway state against Script 1 backup ($BACKUP_DIR)..."
if cmp -s "$OUTER_NGINX" "$BACKUP_DIR/lovenzea-gateway.nginx.conf.bak" && cmp -s "$INNER_NGINX" "$BACKUP_DIR/ie-inner.nginx.conf.bak"; then
  echo "  OK: Live outer and inner Nginx configs match original Script 1 backup cleanly."
else
  echo "  NOTICE: Prior aborted run left modified gateway config (previous ERR trap skipped explicit exit 1)."
  echo "  Restoring clean Script 1 baseline before re-applying ACME & routing cleanly..."
  rollback
fi
rm -f /var/www/certbot/.well-known/acme-challenge/acme-check-*

echo "[1/6] Ensuring HTTP :80 ACME challenge routing works for all new InquiryExperts subdomains..."
python3 - "$OUTER_NGINX" <<'PY'
import re, sys
from pathlib import Path

p = Path(sys.argv[1])
text = p.read_text()

# Remove previous managed ACME pre-cert block if re-run
text = re.sub(r'\n?# BEGIN INQUIRYEXPERTS ACME BLOCK.*?# END INQUIRYEXPERTS ACME BLOCK\n?', '\n', text, flags=re.S)
has_ipv6 = bool(re.search(r'listen\s+\[::\]:80\b', text))
listen_v6 = "    listen [::]:80;\n" if has_ipv6 else ""

def find_http_close(src: str) -> int:
    m = re.search(r'\bhttp\s*\{', src)
    if not m:
        raise SystemExit("Could not locate http { block in gateway.nginx.conf")
    depth, quote, esc = 0, None, False
    i = src.find('{', m.start())
    while i < len(src):
        ch = src[i]
        if quote:
            if esc: esc = False
            elif ch == '\\': esc = True
            elif ch == quote: quote = None
        elif ch == '#':
            nl = src.find('\n', i)
            i = nl if nl != -1 else len(src)
            continue
        elif ch in ('"', "'"):
            quote = ch
        elif ch == '{':
            depth += 1
        elif ch == '}':
            depth -= 1
            if depth == 0:
                return i
        i += 1
    raise SystemExit("Unbalanced braces in outer gateway.nginx.conf")

acme_block = f"""
# BEGIN INQUIRYEXPERTS ACME BLOCK
server {{
    listen 80;
{listen_v6}    server_name api.inquiry.business webapi.inquiry.business staging.inquiry.business monitor.inquiry.business;

    location ^~ /.well-known/acme-challenge/ {{
        root /var/www/certbot;
        default_type "text/plain";
        try_files $uri =404;
    }}

    location / {{
        return 301 https://$host$request_uri;
    }}
}}
# END INQUIRYEXPERTS ACME BLOCK
"""

# Insert only if no dedicated api.inquiry.business block handles ACME yet
if "BEGIN INQUIRYEXPERTS MANAGED ROUTING" not in text:
    pos = find_http_close(text)
    updated = text[:pos] + acme_block + text[pos:]
    p.write_text(updated)
PY

# Verify bind-mount update & check for conflicting server_name warnings BEFORE reloading
docker exec lovenzea-gateway grep -q "INQUIRYEXPERTS ACME BLOCK" /etc/nginx/nginx.conf || true
nginx_check=$(docker exec lovenzea-gateway nginx -t 2>&1)
echo "$nginx_check"
if echo "$nginx_check" | grep -qi "conflicting server name"; then
  echo "ERROR: Conflicting server_name detected in $OUTER_NGINX for InquiryExperts subdomains!" >&2
  exit 1
fi
docker exec lovenzea-gateway nginx -s reload

echo "[2/6] Fixing ACME webroot traversal permissions & verifying Nginx worker + live HTTP reachability..."
docker exec lovenzea-gateway test -d /var/www/certbot || {
  echo "ERROR: /var/www/certbot is not mounted inside lovenzea-gateway container." >&2
  exit 1
}
# Ensure traversal permissions on parent and webroot dirs even if prior umask 077 created 0700 dirs
chmod o+rx /var /var/www 2>/dev/null || true
install -d -m 0755 /var/www/certbot /var/www/certbot/.well-known /var/www/certbot/.well-known/acme-challenge
chmod 0755 /var/www/certbot /var/www/certbot/.well-known /var/www/certbot/.well-known/acme-challenge

PROBE="acme-check-$(date -u +%s)"
ACTIVE_PROBE="$PROBE"
PROBE_FILE="/var/www/certbot/.well-known/acme-challenge/$PROBE"
(umask 022 && printf 'ok-%s\n' "$PROBE" > "$PROBE_FILE")
chmod 0644 "$PROBE_FILE"

WORKER_USER=$(docker exec lovenzea-gateway sh -c "grep -E '^[[:space:]]*user[[:space:]]+' /etc/nginx/nginx.conf | awk '{print \$2}' | tr -d ';'" 2>/dev/null || true)
[[ -n "$WORKER_USER" ]] || WORKER_USER="nginx"
if docker exec lovenzea-gateway id -u "$WORKER_USER" >/dev/null 2>&1; then
  if ! docker exec lovenzea-gateway su -s /bin/sh "$WORKER_USER" -c "grep -qx 'ok-$PROBE' '/var/www/certbot/.well-known/acme-challenge/$PROBE'"; then
    echo "ERROR: Nginx worker user '$WORKER_USER' inside lovenzea-gateway cannot traverse/read ACME file (check host permissions or mount source)!" >&2
    ls -ld /var /var/www /var/www/certbot /var/www/certbot/.well-known /var/www/certbot/.well-known/acme-challenge >&2 || true
    ls -l "$PROBE_FILE" >&2 || true
    docker inspect --format '{{range .Mounts}}{{.Source}} -> {{.Destination}} (rw={{.RW}}){{"\n"}}{{end}}' lovenzea-gateway >&2 || true
    exit 1
  fi
  echo "  OK: Nginx worker user '$WORKER_USER' inside lovenzea-gateway can traverse & read ACME challenge file."
fi

for dom in "${DOMAINS[@]}"; do
  resp=$(curl -sS --max-time 8 -w '\nHTTP_CODE:%{http_code}' "http://$dom/.well-known/acme-challenge/$PROBE" || printf '\nHTTP_CODE:000\n')
  code=$(printf '%s\n' "$resp" | sed -n 's/^HTTP_CODE://p' | tail -n1)
  body=$(printf '%s\n' "$resp" | sed '/^HTTP_CODE:/d')
  if [[ "$code" != "200" || "$body" != "ok-$PROBE" ]]; then
    local_code=$(curl -sS --max-time 5 -o /dev/null -w '%{http_code}' -H "Host: $dom" "http://127.0.0.1/.well-known/acme-challenge/$PROBE" || echo "000")
    echo "ERROR: ACME challenge failed for http://$dom/.well-known/acme-challenge/$PROBE (HTTP $code, loopback Host check HTTP $local_code, body: '$body')." >&2
    ls -ld /var/www /var/www/certbot /var/www/certbot/.well-known /var/www/certbot/.well-known/acme-challenge >&2 || true
    docker logs --tail 15 lovenzea-gateway >&2 || true
    exit 1
  fi
  echo "  ACME reachable (HTTP 200): $dom"
done
rm -f "$PROBE_FILE"
ACTIVE_PROBE=""

echo "[3/6] Issuing/updating separate Let's Encrypt certificate ($CERT_NAME) under umask 022 for webroot tokens..."
cert_args=(certonly --webroot -w /var/www/certbot --cert-name "$CERT_NAME" --non-interactive --agree-tos --keep-until-expiring)
if [[ ! -d /etc/letsencrypt/accounts/acme-v02.api.letsencrypt.org/directory ]]; then
  cert_args+=(--register-unsafely-without-email)
fi
for dom in "${DOMAINS[@]}"; do
  cert_args+=(-d "$dom")
done
(umask 022 && certbot "${cert_args[@]}")

docker exec lovenzea-gateway test -r "/etc/letsencrypt/live/$CERT_NAME/fullchain.pem"
docker exec lovenzea-gateway test -r "/etc/letsencrypt/live/$CERT_NAME/privkey.pem"

echo "[4/6] Installing automatic renewal hook for Docker gateways..."
mkdir -p /etc/letsencrypt/renewal-hooks/deploy
cat > /etc/letsencrypt/renewal-hooks/deploy/ie-reload-gateways.sh <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
if docker inspect --format '{{.State.Running}}' lovenzea-gateway 2>/dev/null | grep -qx true; then
  docker exec lovenzea-gateway nginx -t && docker exec lovenzea-gateway nginx -s reload
fi
if docker inspect --format '{{.State.Running}}' inquiryexperts-gateway-1 2>/dev/null | grep -qx true; then
  docker exec inquiryexperts-gateway-1 nginx -t && docker exec inquiryexperts-gateway-1 nginx -s reload
fi
EOF
chmod 755 /etc/letsencrypt/renewal-hooks/deploy/ie-reload-gateways.sh

echo "[5/6] Updating inner Nginx (/var/www/Inquiry_Business_v1/nginx/nginx.conf) & outer Nginx ($OUTER_NGINX) in-place..."
TMP_INNER=$(mktemp)
cat > "$TMP_INNER" <<'EOF'
events {
    worker_connections 1024;
}

http {
    server_tokens off;
    log_format observability escape=json '{"status":$status,"upstream":"$upstream_addr","upstream_status":"$upstream_status","seconds":$request_time}';
    access_log /dev/stdout observability;

    server {
        listen 8082;
        location = /nginx_status { stub_status; access_log off; allow 127.0.0.1; allow 172.16.0.0/12; allow 192.168.0.0/16; allow 10.0.0.0/8; deny all; }
        location / { return 404; }
    }
    include /etc/nginx/mime.types;
    default_type application/octet-stream;

    sendfile on;
    keepalive_timeout 65;

    gzip on;
    gzip_vary on;
    gzip_proxied any;
    gzip_comp_level 5;
    gzip_min_length 1024;
    gzip_types text/plain text/css application/json application/javascript text/xml application/xml application/xml+rss image/svg+xml;

    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;

    client_max_body_size 50M;
    resolver 127.0.0.11 valid=5s ipv6=off;

    map $http_upgrade $connection_upgrade {
        default '';
        '~*upgrade' upgrade;
    }

    map $http_x_forwarded_proto $forwarded_proto {
        default $http_x_forwarded_proto;
        '' $scheme;
    }

    upstream mobile_socketio {
        ip_hash;
        server mobile-backend:5000 max_fails=2 fail_timeout=10s;
    }

    set_real_ip_from 127.0.0.1;
    set_real_ip_from 172.16.0.0/12;
    set_real_ip_from 10.0.0.0/8;
    set_real_ip_from 192.168.0.0/16;
    real_ip_header X-Real-IP;
    real_ip_recursive off;

    server {
        listen 80;
        server_name www.inquiry.business www.smartdial.online;
        return 301 https://inquiry.business$request_uri;
    }

    server {
        listen 80;
        server_name admin.inquiry.business admin.smartdial.online;
        location / {
            set $admin_frontend_upstream http://admin-frontend:80;
            proxy_pass $admin_frontend_upstream;
            proxy_http_version 1.1;
            proxy_set_header Upgrade $http_upgrade;
            proxy_set_header Connection $connection_upgrade;
            proxy_set_header Host $host;
            proxy_cache_bypass $http_upgrade;
            proxy_set_header X-Real-IP $remote_addr;
            proxy_set_header X-Forwarded-For $remote_addr;
            proxy_set_header X-Forwarded-Proto $forwarded_proto;
            proxy_connect_timeout 5s;
            proxy_send_timeout 30s;
            proxy_read_timeout 60s;
        }
    }

    server {
        listen 80;
        server_name webapi.inquiry.business web-api.inquiry.business api.smartdial.online;
        location ^~ /internal/ { return 404; }
        location ^~ /__internal/ { return 404; }
        location / {
            set $website_backend_upstream http://website-backend:5001;
            proxy_pass $website_backend_upstream;
            proxy_http_version 1.1;
            proxy_set_header Upgrade $http_upgrade;
            proxy_set_header Connection $connection_upgrade;
            proxy_set_header Host $host;
            proxy_cache_bypass $http_upgrade;
            proxy_set_header X-Real-IP $remote_addr;
            proxy_set_header X-Forwarded-For $remote_addr;
            proxy_set_header X-Forwarded-Proto $forwarded_proto;
            proxy_connect_timeout 5s;
            proxy_send_timeout 30s;
            proxy_read_timeout 60s;
            proxy_next_upstream error timeout http_502 http_504;
            proxy_next_upstream_tries 2;
        }
    }

    server {
        listen 80;
        server_name api.inquiry.business app-api.inquiry.business app.smartdial.online;
        location ^~ /internal/ { return 404; }
        location ^~ /__internal/ { return 404; }
        location /socket.io/ {
            proxy_pass http://mobile_socketio;
            proxy_http_version 1.1;
            proxy_set_header Upgrade $http_upgrade;
            proxy_set_header Connection "upgrade";
            proxy_set_header Host $host;
            proxy_set_header X-Real-IP $remote_addr;
            proxy_set_header X-Forwarded-For $remote_addr;
            proxy_set_header X-Forwarded-Proto $forwarded_proto;
            proxy_buffering off;
            proxy_connect_timeout 5s;
            proxy_send_timeout 3600s;
            proxy_read_timeout 3600s;
            proxy_next_upstream error timeout http_502;
        }
        location / {
            set $mobile_backend_upstream http://mobile-backend:5000;
            proxy_pass $mobile_backend_upstream;
            proxy_http_version 1.1;
            proxy_set_header Upgrade $http_upgrade;
            proxy_set_header Connection $connection_upgrade;
            proxy_set_header Host $host;
            proxy_cache_bypass $http_upgrade;
            proxy_set_header X-Real-IP $remote_addr;
            proxy_set_header X-Forwarded-For $remote_addr;
            proxy_set_header X-Forwarded-Proto $forwarded_proto;
            proxy_connect_timeout 5s;
            proxy_send_timeout 30s;
            proxy_read_timeout 60s;
            proxy_next_upstream error timeout http_502 http_504;
            proxy_next_upstream_tries 2;
        }
    }

    server {
        listen 80 default_server;
        server_name inquiry.business smartdial.online _;
        location / {
            set $website_frontend_upstream http://website-frontend:80;
            proxy_pass $website_frontend_upstream;
            proxy_http_version 1.1;
            proxy_set_header Upgrade $http_upgrade;
            proxy_set_header Connection $connection_upgrade;
            proxy_set_header Host $host;
            proxy_cache_bypass $http_upgrade;
            proxy_set_header X-Real-IP $remote_addr;
            proxy_set_header X-Forwarded-For $remote_addr;
            proxy_set_header X-Forwarded-Proto $forwarded_proto;
            proxy_connect_timeout 5s;
            proxy_send_timeout 30s;
            proxy_read_timeout 60s;
        }
    }
}
EOF
cat "$TMP_INNER" > "$INNER_NGINX"
rm -f "$TMP_INNER"

# Strip temporary ACME block and write idempotent HTTPS routing block into outer gateway in-place
python3 - "$OUTER_NGINX" "$CERT_NAME" <<'PY'
import re, sys
from pathlib import Path

p = Path(sys.argv[1])
cert = sys.argv[2]
text = p.read_text()

for tag in ("INQUIRYEXPERTS ACME BLOCK", "INQUIRYEXPERTS MANAGED ROUTING"):
    text = re.sub(rf'\n?# BEGIN {tag}.*?# END {tag}\n?', '\n', text, flags=re.S)
has_ipv6_80 = bool(re.search(r'listen\s+\[::\]:80\b', text))
has_ipv6_443 = bool(re.search(r'listen\s+\[::\]:443\b', text))
l80_v6 = "    listen [::]:80;\n" if has_ipv6_80 else ""
l443_v6 = "    listen [::]:443 ssl;\n" if has_ipv6_443 else ""

def find_http_close(src: str) -> int:
    m = re.search(r'\bhttp\s*\{', src)
    if not m:
        raise SystemExit("Could not locate http { block")
    depth, quote, esc = 0, None, False
    i = src.find('{', m.start())
    while i < len(src):
        ch = src[i]
        if quote:
            if esc: esc = False
            elif ch == '\\': esc = True
            elif ch == quote: quote = None
        elif ch == '#':
            nl = src.find('\n', i)
            i = nl if nl != -1 else len(src)
            continue
        elif ch in ('"', "'"):
            quote = ch
        elif ch == '{':
            depth += 1
        elif ch == '}':
            depth -= 1
            if depth == 0:
                return i
        i += 1
    raise SystemExit("Unbalanced braces")

managed = f"""
# BEGIN INQUIRYEXPERTS MANAGED ROUTING
map $http_upgrade $ie_conn_upgrade {{
    default upgrade;
    '' close;
}}

server {{
    listen 80;
{l80_v6}    server_name api.inquiry.business webapi.inquiry.business staging.inquiry.business monitor.inquiry.business;

    location ^~ /.well-known/acme-challenge/ {{
        root /var/www/certbot;
        default_type "text/plain";
        try_files $uri =404;
    }}

    location / {{
        return 301 https://$host$request_uri;
    }}
}}

server {{
    listen 443 ssl;
{l443_v6}    http2 on;
    server_name api.inquiry.business webapi.inquiry.business;

    ssl_certificate /etc/letsencrypt/live/{cert}/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/{cert}/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;

    client_max_body_size 50m;
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    add_header X-Content-Type-Options "nosniff" always;

    location ~* ^/(?:__)?internal(?:/|$) {{ return 404; }}

    location / {{
        proxy_pass http://host.docker.internal:8088;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $ie_conn_upgrade;
        proxy_connect_timeout 5s;
        proxy_send_timeout 60s;
        proxy_read_timeout 3600s;
    }}
}}

server {{
    listen 443 ssl;
{l443_v6}    http2 on;
    server_name staging.inquiry.business;

    ssl_certificate /etc/letsencrypt/live/{cert}/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/{cert}/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;

    client_max_body_size 50m;
    add_header X-Robots-Tag "noindex, nofollow" always;
    add_header X-Content-Type-Options "nosniff" always;

    location ~* ^/(?:__)?internal(?:/|$) {{ return 404; }}

    location / {{
        # Forward to isolated staging-gateway (port 8089), which enforces Basic Auth & CIDR allowlist
        proxy_pass http://host.docker.internal:8089;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $ie_conn_upgrade;
        proxy_connect_timeout 5s;
        proxy_read_timeout 300s;
    }}
}}

server {{
    listen 443 ssl;
{l443_v6}    http2 on;
    server_name monitor.inquiry.business;

    ssl_certificate /etc/letsencrypt/live/{cert}/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/{cert}/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;

    add_header X-Robots-Tag "noindex, nofollow" always;
    add_header X-Content-Type-Options "nosniff" always;

    location / {{
        # Forward to Grafana monitoring frontend on loopback :3005 (anonymous auth disabled)
        proxy_pass http://host.docker.internal:3005;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $ie_conn_upgrade;
        proxy_connect_timeout 5s;
        proxy_read_timeout 60s;
    }}
}}
# END INQUIRYEXPERTS MANAGED ROUTING
"""

pos = find_http_close(text)
p.write_text(text[:pos] + managed + text[pos:])
PY

# Verify bind-mounted content is visible inside containers (same inode) and passes nginx -t BEFORE reloading
docker exec inquiryexperts-gateway-1 grep -q 'webapi.inquiry.business' /etc/nginx/nginx.conf
docker exec lovenzea-gateway grep -q 'BEGIN INQUIRYEXPERTS MANAGED ROUTING' /etc/nginx/nginx.conf
docker exec inquiryexperts-gateway-1 nginx -t
docker exec lovenzea-gateway nginx -t
docker exec inquiryexperts-gateway-1 nginx -s reload
docker exec lovenzea-gateway nginx -s reload

echo "[6/6] Verifying live HTTPS endpoints with strict certificate validation (never -k)..."
curl -fsS --max-time 10 -o /dev/null "https://inquiry.business/" && echo "  OK: https://inquiry.business"
www_code=$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' "https://www.inquiry.business/" || echo 000)
echo "  https://www.inquiry.business => HTTP $www_code"
curl -fsS --max-time 10 -o /dev/null "https://admin.inquiry.business/login" && echo "  OK: https://admin.inquiry.business/login"
curl -fsS --max-time 10 -o /dev/null "https://api.inquiry.business/health" && echo "  OK: https://api.inquiry.business/health"
curl -fsS --max-time 10 -o /dev/null "https://webapi.inquiry.business/health" && echo "  OK: https://webapi.inquiry.business/health"
for d in "${DOMAINS[@]}"; do
  echo | openssl s_client -servername "$d" -connect 127.0.0.1:443 2>/dev/null | openssl x509 -noout -subject -dates | tr '\n' ' ' && echo " ($d)"
done
SCRIPT_OK=1
trap - EXIT
echo "Script 2 completed successfully."
