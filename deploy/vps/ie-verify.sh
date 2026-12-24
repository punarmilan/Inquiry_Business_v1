#!/usr/bin/env bash
# Root-owned, strictly READ-ONLY verification suite for InquiryExperts staging & production.
# Never creates users, sends SMS, creates payments, mutates MongoDB, or prints secrets.
set -euo pipefail
umask 077

usage() {
  echo "Usage: $0 <staging|production> [expected_40_hex_sha]" >&2
  exit 64
}

[[ $# -ge 1 && $# -le 2 ]] || usage
stage=$1
expected_sha=${2:-}
[[ "$stage" =~ ^(staging|production)$ ]] || usage
if [[ $# -eq 2 && ! "$expected_sha" =~ ^[0-9a-f]{40}$ ]]; then
  echo "ERROR: expected_sha must be a full 40-hex commit SHA." >&2
  exit 64
fi
[[ "$(id -u)" -eq 0 ]] || { echo "ERROR: Run as root (via least-privilege sudo)." >&2; exit 1; }
cd /
source /usr/local/lib/inquiry-ci/ci-common.sh
trusted_path "/srv/inquiry/$stage" || exit 1
envfile="/etc/inquiry/$stage/runtime.env"
if [[ -e "$envfile" || -L "$envfile" ]]; then trusted_path "$envfile" && [[ -f "$envfile" ]] || exit 1; fi
approved=""
if [[ -n "$expected_sha" ]]; then
  approved=$(approved_release "$stage" "$expected_sha") || { echo 'ERROR: Expected release is not root-approved.' >&2; exit 1; }
  [[ "$(approved_pointer "$stage" "/srv/inquiry/$stage/current")" == "$approved" ]] ||
    { echo 'ERROR: Expected release is not active.' >&2; exit 1; }
fi

python3 - "$stage" "$expected_sha" "$approved" <<'PY'
import datetime, json, os, re, ssl, socket, subprocess, sys, urllib.request, urllib.error
from urllib.parse import urlparse

stage = sys.argv[1]
expected_sha = sys.argv[2]
domain = "staging.inquiry.business" if stage == "staging" else "inquiry.business"
envfile = f"/etc/inquiry/{stage}/runtime.env"
root = f"/srv/inquiry/{stage}"

# Auto-detect active production Compose project (legacy 'inquiryexperts' vs managed 'ie-production').
def run(cmd, timeout=15):
    try:
        p = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=timeout)
        return p.returncode, p.stdout.strip(), p.stderr.strip()
    except subprocess.TimeoutExpired:
        return 124, "", "timeout"

if stage == "staging":
    project = "ie-staging"
    gw_port = 8089
else:
    rc, _, _ = run(["docker", "inspect", "ie-production-gateway-1"])
    project = "ie-production" if rc == 0 else "inquiryexperts"
    gw_port = 8088

results = []
def add(name, status, detail, mandatory=True):
    assert status in ("PASS", "WARNING", "FAIL")
    results.append({"check": name, "status": status, "mandatory": mandatory, "detail": str(detail)[:240]})

def http_code(url, method="GET", headers=None, data=None, follow=True, timeout=10):
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, hdrs, newurl):
            return None
    opener = urllib.request.build_opener() if follow else urllib.request.build_opener(NoRedirect())
    req = urllib.request.Request(url, data=data, headers=headers or {}, method=method)
    try:
        with opener.open(req, timeout=timeout) as resp:
            return resp.status, resp.read(2048).decode("utf-8", "ignore")
    except urllib.error.HTTPError as e:
        return e.code, (e.read(2048).decode("utf-8", "ignore") if e.fp else "")
    except Exception as e:
        return 0, e.__class__.__name__

def load_env_file(path):
    kv = {}
    if not os.path.isfile(path):
        return kv
    with open(path, encoding="utf-8") as f:
        for raw in f:
            line = raw.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                kv[k] = v
    return kv

def container_env(name):
    rc, out, _ = run(["docker", "exec", name, "printenv"])
    if rc != 0:
        return {}
    return dict(line.split("=", 1) for line in out.splitlines() if "=" in line)

# 1. Website HTTPS availability
code, _ = http_code(f"https://{domain}/")
add("Website HTTPS availability", "PASS" if code == 200 else "FAIL", f"https://{domain}/ -> HTTP {code}")

# 2. Canonical www redirect (production)
if stage == "production":
    code, _ = http_code("https://www.inquiry.business/", follow=False)
    add("Canonical www redirect", "PASS" if code in (301, 302, 307, 308) else "WARNING", f"HTTP {code}", mandatory=False)

# 3. Mobile backend health
api_base = f"https://{domain}/api" if stage == "staging" else "https://api.inquiry.business"
webapi_base = f"https://{domain}/webapi" if stage == "staging" else "https://webapi.inquiry.business"
c1, _ = http_code(f"{api_base}/health")
c2, _ = http_code(f"{api_base}/health/ready")
add("Mobile backend health", "PASS" if c1 == 200 and c2 == 200 else "FAIL", f"/health={c1}, /health/ready={c2}")

# 4. Website backend health
w1, _ = http_code(f"{webapi_base}/health")
w2, _ = http_code(f"{webapi_base}/health/ready")
add("Website backend health", "PASS" if w1 == 200 and w2 == 200 else "FAIL", f"/health={w1}, /health/ready={w2}")

# 5. Admin frontend availability
if stage == "production":
    ac, _ = http_code("https://admin.inquiry.business/login")
    add("Admin frontend availability", "PASS" if ac == 200 else "FAIL", f"https://admin.inquiry.business/login -> HTTP {ac}")
else:
    rc, out, _ = run(["curl", "-sS", "--max-time", "8", "--resolve", f"admin.{domain}:{gw_port}:127.0.0.1", "-o", "/dev/null", "-w", "%{http_code}", f"http://admin.{domain}:{gw_port}/login"])
    add("Admin frontend availability", "PASS" if out == "200" else "FAIL", f"admin.{domain}/login (loopback) -> HTTP {out}")

# 6. Docker container health
expected_svcs = ["mobile-backend", "website-backend", "website-frontend", "admin-frontend", "gateway"]
if project != "inquiryexperts":
    expected_svcs += ["redis", "redis-ratelimit"]
if stage == "staging":
    expected_svcs += ["staging-mongodb"]
bad_containers = []
for svc in expected_svcs:
    cname = f"{project}-{svc}-1"
    rc, out, _ = run(["docker", "inspect", "--format", "{{.State.Status}}/{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}", cname])
    if rc != 0 or not (out.startswith("running/healthy") or out == "running/none"):
        bad_containers.append(f"{cname}={out or 'MISSING'}")
add("Docker container health", "PASS" if not bad_containers else "FAIL", f"project={project}; unhealthy={bad_containers or 'none'}")

# 7. Running image digest parity
if expected_sha:
    images_file = os.path.join(sys.argv[3], "images.env")
    if os.path.isfile(images_file):
        exp = load_env_file(images_file)
        mapping = {
            "mobile-backend": "MOBILE_BACKEND_IMAGE",
            "website-backend": "WEBSITE_BACKEND_IMAGE",
            "website-frontend": "WEBSITE_FRONTEND_IMAGE",
            "admin-frontend": "ADMIN_FRONTEND_IMAGE",
        }
        mismatches = []
        for svc, key in mapping.items():
            cname = f"{project}-{svc}-1"
            _, got, _ = run(["docker", "inspect", "--format", "{{.Config.Image}}", cname])
            if exp.get(key) and got != exp.get(key):
                mismatches.append(f"{svc}:mismatch")
        add("Running image digest parity", "PASS" if not mismatches else "FAIL", f"expected_sha={expected_sha[:12]}; mismatches={mismatches or 'none'}")
    else:
        add("Running image digest parity", "WARNING", f"images.env missing for {expected_sha[:12]}", mandatory=False)
else:
    add("Running image digest parity", "WARNING", "No expected_sha provided; skipped strict parity check", mandatory=False)

# 8 & 9. MongoDB connectivity + required indexes + duplicate-key risk (read-only)
mob_c = f"{project}-mobile-backend-1"
mongo_script = """
const mongoose = require("mongoose");
(async () => {
  await mongoose.connect(process.env.MONGO_URI, { autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 5000, maxPoolSize: 2, readPreference: "secondaryPreferred" });
  const db = mongoose.connection.db;
  const out = { db: mongoose.connection.name, paymentIdx: false, walletIdx: false, pDup: 0, wDup: 0 };
  const cols = (await db.listCollections().toArray()).map(c => c.name);
  if (cols.includes("payments")) {
    const idxs = await db.collection("payments").indexes();
    out.paymentIdx = idxs.some(i => i.key && i.key.providerPaymentId === 1 && i.unique === true && i.partialFilterExpression);
    const d = await db.collection("payments").aggregate([{ $match: { providerPaymentId: { $type: "string", $gt: "" } } }, { $group: { _id: "$providerPaymentId", c: { $sum: 1 } } }, { $match: { c: { $gt: 1 } } }, { $count: "n" }], { maxTimeMS: 5000 }).toArray();
    out.pDup = d[0]?.n || 0;
  }
  if (cols.includes("wallettransactions")) {
    const idxs = await db.collection("wallettransactions").indexes();
    out.walletIdx = idxs.some(i => i.key && i.key.payment === 1 && i.unique === true && i.partialFilterExpression);
    const d = await db.collection("wallettransactions").aggregate([{ $match: { payment: { $type: "objectId" } } }, { $group: { _id: "$payment", c: { $sum: 1 } } }, { $match: { c: { $gt: 1 } } }, { $count: "n" }], { maxTimeMS: 5000 }).toArray();
    out.wDup = d[0]?.n || 0;
  }
  await mongoose.disconnect();
  console.log(JSON.stringify(out));
})().catch(e => { console.error(e.name); process.exit(1); });
"""
rc, out, err = run(["docker", "exec", mob_c, "node", "-e", mongo_script], timeout=20)
if rc == 0 and out:
    m = json.loads(out.splitlines()[-1])
    iso_ok = True if stage == "production" else (m.get("db") == "inquiryexperts_staging")
    add("MongoDB connectivity", "PASS" if iso_ok else "FAIL", f"connected_db={m.get('db')}")
    idx_ok = m.get("paymentIdx") and m.get("walletIdx") and m.get("pDup", 1) == 0 and m.get("wDup", 1) == 0
    idx_status = "PASS" if idx_ok else ("WARNING" if (m.get("pDup", 1) == 0 and m.get("wDup", 1) == 0) else "FAIL")
    add("Required database indexes", idx_status, f"payment_unique_partial={m.get('paymentIdx')}, wallet_unique_partial={m.get('walletIdx')}, dup_payment={m.get('pDup')}, dup_wallet={m.get('wDup')}", mandatory=(m.get("pDup", 0) > 0 or m.get("wDup", 0) > 0))
else:
    add("MongoDB connectivity", "FAIL", f"ro_check_error={err or 'failed'}")
    add("Required database indexes", "FAIL", "Skipped due to MongoDB connectivity failure")

# 10 & 11. Redis connectivity & rate limiting
mob_env = container_env(mob_c)
if project != "inquiryexperts":
    r1_pw = mob_env.get("REDIS_PASSWORD", "")
    r2_pw = mob_env.get("RATE_LIMIT_REDIS_PASSWORD", "")
    rc1, o1, _ = run(["docker", "exec", "-e", f"REDISCLI_AUTH={r1_pw}", f"{project}-redis-1", "redis-cli", "ping"])
    rc2, o2, _ = run(["docker", "exec", "-e", f"REDISCLI_AUTH={r2_pw}", f"{project}-redis-ratelimit-1", "redis-cli", "ping"])
    add("Redis connectivity", "PASS" if o1 == "PONG" and o2 == "PONG" else "FAIL", f"cache={o1 or 'ERR'}, ratelimit={o2 or 'ERR'}")
    rl_on = mob_env.get("RATE_LIMIT_REDIS_ENABLED") == "true"
    add("Rate limiting", "PASS" if rl_on and o2 == "PONG" else "FAIL", f"RATE_LIMIT_REDIS_ENABLED={mob_env.get('RATE_LIMIT_REDIS_ENABLED') or 'MISSING'}")
else:
    add("Redis connectivity", "WARNING", "Legacy 'inquiryexperts' stack has no Redis containers yet", mandatory=False)
    add("Rate limiting", "WARNING", "In-memory rate limiting only until upgraded to ie-production", mandatory=False)

# 12 & 13. OTP provider configuration & raw OTP exposure protection
otp_provider = (mob_env.get("OTP_DELIVERY_PROVIDER") or "").strip().lower()
dreamz_enabled = (mob_env.get("DREAMZ_SMS_ENABLED") or "false").strip().lower()
dev_otp = (mob_env.get("OTP_DEV_RESPONSE_ENABLED") or "false").strip().lower()
if stage == "staging":
    ok_otp = otp_provider == "webhook" and dreamz_enabled != "true"
    add("OTP provider configuration", "PASS" if ok_otp else "FAIL", f"provider={otp_provider or 'MISSING'}, dreamz_enabled={dreamz_enabled}")
else:
    ok_otp = otp_provider in ("msg91", "twilio", "webhook") or (otp_provider == "dreamz" and dreamz_enabled == "true")
    add("OTP provider configuration", "PASS" if ok_otp else "FAIL", f"provider={otp_provider or 'MISSING'}, dreamz_enabled={dreamz_enabled}")
staging_display = (mob_env.get("STAGING_OTP_DISPLAY_ENABLED") or "false").strip().lower() == "true"
staging_display_key_set = bool((mob_env.get("STAGING_OTP_DISPLAY_KEY") or "").strip())
app_env = (mob_env.get("APP_ENV") or "").strip().lower()
if stage == "production":
    otp_safe = dev_otp != "true" and mob_env.get("NODE_ENV") == "production" and not staging_display and not staging_display_key_set
else:
    otp_safe = dev_otp != "true" and mob_env.get("NODE_ENV") == "production" and (not staging_display or app_env == "staging")
add("Raw OTP exposure protection", "PASS" if otp_safe else "FAIL", f"NODE_ENV={mob_env.get('NODE_ENV')}, APP_ENV={app_env or 'UNSET'}, OTP_DEV_RESPONSE_ENABLED={dev_otp}, STAGING_OTP_DISPLAY_ENABLED={staging_display}")

# 14. Online payment / Razorpay configuration & webhook protection
online_payments = (mob_env.get("ONLINE_PAYMENTS_ENABLED") or "false").strip().lower() == "true"
rzp = mob_env.get("RAZORPAY_KEY_ID") or ""
rzp_prefix = "rzp_test_*" if rzp.startswith("rzp_test_") else ("rzp_live_*" if rzp.startswith("rzp_live_") else "MISSING/OTHER")
has_wh_secret = bool(mob_env.get("RAZORPAY_WEBHOOK_SECRET"))
wh_code, _ = http_code(f"{api_base}/payments/webhook", method="POST", headers={"Content-Type": "application/json"}, data=b"{}")
if not online_payments:
    add("Online payments / inquiry mode", "PASS" if wh_code == 400 else "WARNING",
        f"ONLINE_PAYMENTS_ENABLED=false (offline inquiry mode), key={rzp_prefix}, unsigned_webhook_http={wh_code}")
else:
    rzp_ok = rzp_prefix == "rzp_test_*" and has_wh_secret and wh_code == 400
    add("Razorpay config & webhook readiness", "PASS" if rzp_ok else ("WARNING" if wh_code == 400 and has_wh_secret else "FAIL"),
        f"key={rzp_prefix}, webhook_secret_set={has_wh_secret}, unsigned_webhook_http={wh_code}")

# 15. Nginx routing syntax check
rc_gw, _, _ = run(["docker", "exec", f"{project}-gateway-1", "nginx", "-t"])
rc_edge, _, _ = run(["docker", "exec", "lovenzea-gateway", "nginx", "-t"])
add("Nginx routing", "PASS" if rc_gw == 0 and rc_edge == 0 else "FAIL", f"{project}-gateway nginx -t rc={rc_gw}, lovenzea-gateway nginx -t rc={rc_edge}")

# 16. SSL certificate validity
hosts = [domain] if stage == "staging" else ["inquiry.business", "admin.inquiry.business", "api.inquiry.business", "webapi.inquiry.business"]
ssl_issues = []
min_days = 9999
for h in hosts:
    try:
        ctx = ssl.create_default_context()
        with socket.create_connection((h, 443), timeout=8) as sock:
            with ctx.wrap_socket(sock, server_hostname=h) as ssock:
                cert = ssock.getpeercert()
                exp = datetime.datetime.strptime(cert["notAfter"], "%b %d %H:%M:%S %Y %Z").replace(tzinfo=datetime.timezone.utc)
                days = (exp - datetime.datetime.now(datetime.timezone.utc)).days
                min_days = min(min_days, days)
                if days < 14:
                    ssl_issues.append(f"{h}:{days}d")
    except Exception as e:
        ssl_issues.append(f"{h}:{e.__class__.__name__}")
        min_days = -1
ssl_status = "PASS" if not ssl_issues else ("FAIL" if min_days < 7 else "WARNING")
add("SSL certificate validity", ssl_status, f"min_days_remaining={min_days}, issues={ssl_issues or 'none'}")

# 17. CPU, RAM & disk availability
_, free_out, _ = run(["free", "-m"])
avail_mb = int(free_out.splitlines()[1].split()[6]) if len(free_out.splitlines()) > 1 else 0
_, df_out, _ = run(["df", "-BG", "/srv"])
free_gb = int(df_out.splitlines()[1].split()[3].rstrip("G")) if len(df_out.splitlines()) > 1 else 0
load1 = os.getloadavg()[0]
res_status = "PASS" if (avail_mb >= 800 and free_gb >= 5) else ("WARNING" if (avail_mb >= 500 and free_gb >= 3) else "FAIL")
add("CPU, RAM and disk availability", res_status, f"load1={load1:.2f}, avail_ram_mb={avail_mb}, free_srv_gb={free_gb}")

# 18. Backup freshness (production mandatory)
if stage == "production":
    backup_root = "/var/backups/inquiryexperts/production"
    latest = os.path.realpath(f"{backup_root}/latest.archive.gz.enc")
    if (os.path.dirname(latest) == backup_root and
            re.fullmatch(r"production-[0-9]{8}T[0-9]{6}Z\.archive\.gz\.enc", os.path.basename(latest))
            and os.path.isfile(latest) and os.path.isfile(latest + ".sha256")):
        age_h = (datetime.datetime.now().timestamp() - os.path.getmtime(latest)) / 3600.0
        rc_sum, _, _ = run(["/usr/local/sbin/ie-db-backup-restore", "verify-archive", "production", latest], timeout=30)
        b_status = "PASS" if (rc_sum == 0 and age_h <= 24) else ("WARNING" if (rc_sum == 0 and age_h <= 48) else "FAIL")
        add("Backup freshness", b_status, f"age_hours={age_h:.1f}, checksum_rc={rc_sum}")
    else:
        add("Backup freshness", "FAIL", "latest.archive.gz.enc or .sha256 missing")
else:
    add("Backup freshness", "PASS", "Not required for disposable staging database", mandatory=False)

# 19. Rollback readiness
lkg = os.path.realpath(os.path.join(root, "last-known-good"))
legacy_rb = "/root/ie-backups/rollback-20261221T095301Z.sT7N7f/pre-cutover-images.env"
if (os.path.dirname(lkg) == f"/var/lib/inquiry-ci/releases/{stage}"
        and os.path.isfile(os.path.join(lkg, ".approved-sha256"))):
    add("Rollback readiness", "PASS", f"last-known-good={os.path.basename(lkg)}")
elif stage == "production" and os.path.isfile(legacy_rb):
    add("Rollback readiness", "WARNING", "Using legacy pre-cutover-images.env until first ie-production deploy", mandatory=False)
else:
    add("Rollback readiness", "WARNING" if stage == "staging" else "FAIL", "No last-known-good release pointer found", mandatory=(stage == "production"))

# 20. Internal metrics protection & recent errors
m1, _ = http_code(f"{api_base}/internal/metrics")
m2, _ = http_code(f"{api_base}/__internal/metrics")
add("Internal metrics endpoint protection", "PASS" if m1 == 404 and m2 == 404 else "FAIL", f"/internal/metrics={m1}, /__internal/metrics={m2}")

rc_log, log_out, _ = run(["docker", "logs", "--since", "1h", mob_c], timeout=10)
err_count = len(re.findall(r"(?i)\b(error|exception|fatal|unhandled|econnrefused)\b", log_out)) if rc_log == 0 else -1
err_status = "PASS" if (0 <= err_count <= 5) else ("WARNING" if err_count > 5 else "WARNING")
add("Recent application errors (1h)", err_status, f"mobile_backend_error_lines={err_count}", mandatory=False)

failed = [r for r in results if r["status"] == "FAIL" and r["mandatory"]]
summary = {
    "stage": stage,
    "project": project,
    "expected_sha": expected_sha or None,
    "checked_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
    "pass_count": sum(1 for r in results if r["status"] == "PASS"),
    "warning_count": sum(1 for r in results if r["status"] == "WARNING"),
    "fail_count": sum(1 for r in results if r["status"] == "FAIL"),
    "overall": "FAIL" if failed else "PASS",
    "checks": results,
}

print("===IE_VERIFY_JSON_BEGIN===")
print(json.dumps(summary, indent=2))
print("===IE_VERIFY_JSON_END===")
sys.exit(1 if failed else 0)
PY
