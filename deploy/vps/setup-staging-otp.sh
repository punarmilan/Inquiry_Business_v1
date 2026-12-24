#!/usr/bin/env bash
# Root-only provisioning helper for the isolated STAGING-ONLY OTP receiver (`ie-staging-otp`).
# Never touches production, never prints secrets, never modifies databases.
#
# Usage:
#   sudo bash setup-staging-otp.sh install "+919000000001,+919000000002"
#   sudo bash setup-staging-otp.sh retrieve "+919000000001"
#   sudo bash setup-staging-otp.sh status
#   sudo bash setup-staging-otp.sh remove
set -euo pipefail
umask 077

MODE="${1:-}"
[[ "$(id -u)" -eq 0 ]] || { echo "ERROR: Run as root." >&2; exit 1; }

SCRIPT_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
STAGING_DIR="/etc/inquiry/staging"
RUNTIME_ENV="$STAGING_DIR/runtime.env"
COMPOSE_FILE="$SCRIPT_DIR/staging-otp-compose.yml"
RECEIVER_FILE="$SCRIPT_DIR/staging-otp-receiver.cjs"
PROJECT="ie-staging-otp"

verify_staging_isolation() {
  [[ -d "$STAGING_DIR" && ! -L "$STAGING_DIR" && "$(stat -c '%u:%g %a' "$STAGING_DIR")" == "0:0 700" ]] || {
    echo "ERROR: $STAGING_DIR must be a non-symlink directory owned by 0:0 with mode 700." >&2; exit 1;
  }
  [[ -f "$RUNTIME_ENV" && ! -L "$RUNTIME_ENV" ]] || { echo "ERROR: Missing or symlinked $RUNTIME_ENV" >&2; exit 1; }
  docker inspect ie-staging-mobile-backend-1 >/dev/null 2>&1 || { echo "ERROR: ie-staging-mobile-backend-1 not running" >&2; exit 1; }

  # Fail closed if staging backend is not strictly isolated to staging-mongodb/inquiryexperts_staging.
  docker exec ie-staging-mobile-backend-1 node -e '
    const db = new URL(process.env.MONGO_URI || "");
    if (db.protocol !== "mongodb:" || db.hostname !== "staging-mongodb" || db.pathname !== "/inquiryexperts_staging") {
      throw new Error("DB isolation check failed");
    }
    if (String(process.env.OTP_DELIVERY_PROVIDER || "").toLowerCase() !== "webhook") {
      throw new Error("OTP_DELIVERY_PROVIDER must be webhook");
    }
    if (String(process.env.OTP_DEV_RESPONSE_ENABLED || "false").toLowerCase() === "true") {
      throw new Error("OTP_DEV_RESPONSE_ENABLED must be false");
    }
    if (String(process.env.DREAMZ_SMS_ENABLED || "false").toLowerCase() === "true") {
      throw new Error("DREAMZ_SMS_ENABLED must be false");
    }
    if (/^rzp_live_/i.test(String(process.env.RAZORPAY_KEY_ID || ""))) {
      throw new Error("Live Razorpay key detected in staging");
    }
  '
  docker network inspect ie-staging_inquiryexperts-net >/dev/null 2>&1 || {
    echo "ERROR: Expected network ie-staging_inquiryexperts-net missing" >&2; exit 1;
  }
}

verify_allowlist_sync() {
  local expected_raw="${1:-}"
  local runtime_raw
  runtime_raw=$(awk -F= '$1=="STAGING_OTP_ALLOWED_IDENTIFIERS"{sub(/^[^=]*=/,""); print; exit}' "$RUNTIME_ENV")
  local receiver_raw="$expected_raw"
  if [[ -z "$receiver_raw" && -f "$STAGING_DIR/otp-allowed-identifiers" ]]; then
    receiver_raw=$(<"$STAGING_DIR/otp-allowed-identifiers")
  fi
  if [[ -z "$runtime_raw" || -z "$receiver_raw" ]]; then
    return 0
  fi
  python3 - "$runtime_raw" "$receiver_raw" <<'PY'
import re, sys

def norm_set(raw):
    out = set()
    for part in str(raw or "").split(","):
        v = part.strip()
        if not v:
            continue
        if "*" in v:
            raise SystemExit("ERROR: Wildcard forbidden in staging OTP allowlist.")
        if "@" in v:
            out.add(v.lower())
        else:
            c = re.sub(r"[\s\-()]", "", v)
            if re.fullmatch(r"\+91\d{10}", c):
                out.add(c)
            elif re.fullmatch(r"\d{10}", c):
                out.add("+91" + c)
            elif re.fullmatch(r"91\d{10}", c):
                out.add("+" + c)
            else:
                out.add(c)
    return out

if norm_set(sys.argv[1]) != norm_set(sys.argv[2]):
    raise SystemExit("ERROR: Allowlist mismatch between runtime.env STAGING_OTP_ALLOWED_IDENTIFIERS and /etc/inquiry/staging/otp-allowed-identifiers.")
PY
}

resolve_receiver_image() {
  local allow_existing_fallback="${1:-false}"
  local img=""
  if [[ "$allow_existing_fallback" == "true" ]]; then
    local existing_id
    existing_id=$(docker ps -aq --filter "label=com.docker.compose.project=$PROJECT" --filter "label=com.docker.compose.service=staging-otp-receiver" | head -n1 || true)
    if [[ -n "$existing_id" ]]; then
      img=$(docker inspect --format '{{.Config.Image}}' "$existing_id" 2>/dev/null || true)
    fi
  fi
  if [[ -z "$img" ]]; then
    img=$(docker inspect --format '{{.Config.Image}}' ie-staging-mobile-backend-1 2>/dev/null || true)
  fi
  [[ "$img" =~ ^[a-z0-9./_-]+@sha256:[a-f0-9]{64}$ ]] || {
    echo "ERROR: Could not resolve pinned @sha256: STAGING_OTP_IMAGE." >&2
    exit 1
  }
  export STAGING_OTP_IMAGE="$img"
}

case "$MODE" in
  install)
    ALLOWLIST="${2:-}"
    [[ -n "$ALLOWLIST" ]] || { echo "Usage: $0 install <comma-separated-authorized-test-phones-or-emails>" >&2; exit 64; }
    [[ -f "$COMPOSE_FILE" && ! -L "$COMPOSE_FILE" && -f "$RECEIVER_FILE" && ! -L "$RECEIVER_FILE" ]] || {
      echo "ERROR: Missing or symlinked compose/receiver file next to installer." >&2; exit 1;
    }
    verify_staging_isolation
    verify_allowlist_sync "$ALLOWLIST"

    WEBHOOK_SECRET=$(awk -F= '$1=="OTP_WEBHOOK_SECRET"{sub(/^[^=]*=/,""); print; exit}' "$RUNTIME_ENV")
    [[ ${#WEBHOOK_SECRET} -ge 32 ]] || {
      echo "ERROR: OTP_WEBHOOK_SECRET in $RUNTIME_ENV must be at least 32 chars." >&2
      exit 1
    }
    for f in otp-webhook-secret otp-admin-token otp-allowed-identifiers; do
      [[ ! -L "$STAGING_DIR/$f" ]] || { echo "ERROR: Refusing symlink at $STAGING_DIR/$f" >&2; exit 1; }
    done
    printf '%s\n' "$WEBHOOK_SECRET" > "$STAGING_DIR/otp-webhook-secret"
    if [[ ! -s "$STAGING_DIR/otp-admin-token" ]]; then
      openssl rand -hex 32 > "$STAGING_DIR/otp-admin-token"
    fi
    ADMIN_TOKEN=$(<"$STAGING_DIR/otp-admin-token")
    [[ ${#ADMIN_TOKEN} -ge 32 && "$ADMIN_TOKEN" != "$WEBHOOK_SECRET" ]] || {
      echo "ERROR: otp-admin-token invalid or collides with OTP_WEBHOOK_SECRET." >&2
      exit 1
    }
    printf '%s\n' "$ALLOWLIST" > "$STAGING_DIR/otp-allowed-identifiers"

    # Container runs as UID 1000 (node) inside 0700 root:root /etc/inquiry/staging.
    chown 1000:1000 "$STAGING_DIR/otp-webhook-secret" "$STAGING_DIR/otp-admin-token" "$STAGING_DIR/otp-allowed-identifiers"
    chmod 0400 "$STAGING_DIR/otp-webhook-secret" "$STAGING_DIR/otp-admin-token" "$STAGING_DIR/otp-allowed-identifiers"
    for f in otp-webhook-secret otp-admin-token otp-allowed-identifiers; do
      [[ "$(stat -c '%u:%g %a' "$STAGING_DIR/$f")" == "1000:1000 400" ]] || {
        echo "ERROR: Unexpected permissions on $STAGING_DIR/$f" >&2; exit 1;
      }
    done

    resolve_receiver_image false
    docker compose -p "$PROJECT" -f "$COMPOSE_FILE" config --quiet
    docker compose -p "$PROJECT" -f "$COMPOSE_FILE" up -d --wait --wait-timeout 60

    docker compose -p "$PROJECT" -f "$COMPOSE_FILE" exec -T staging-otp-receiver \
      node -e "fetch('http://127.0.0.1:9455/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
    echo "STAGING_OTP_RECEIVER_READY project=$PROJECT admin_access=container_loopback_docker_exec_only"
    echo "IMAGE=$STAGING_OTP_IMAGE"
    ;;

  retrieve)
    TARGET_ID="${2:-}"
    [[ -n "$TARGET_ID" ]] || { echo "Usage: $0 retrieve <authorized-test-phone-or-email>" >&2; exit 64; }
    verify_staging_isolation
    resolve_receiver_image true
    # Pass identifier via stdin JSON and read bearer token strictly inside the container (never on CLI/env/logs).
    printf '{"identifier":%s}' "$(python3 -c 'import json,sys; print(json.dumps(sys.argv[1]))' "$TARGET_ID")" | \
      docker compose -p "$PROJECT" -f "$COMPOSE_FILE" exec -T staging-otp-receiver node -e '
        const fs = require("node:fs");
        let raw = "";
        process.stdin.on("data", (c) => { raw += c; });
        process.stdin.on("end", async () => {
          const token = fs.readFileSync("/run/staging-otp/otp-admin-token", "utf8").trim();
          const res = await fetch("http://127.0.0.1:9455/admin/otp/retrieve", {
            method: "POST",
            headers: { "content-type": "application/json", authorization: "Bearer " + token },
            body: raw,
          });
          const text = await res.text();
          (res.ok ? process.stdout : process.stderr).write(text + "\n");
          process.exit(res.ok ? 0 : 1);
        });
      '
    ;;

  status)
    resolve_receiver_image true
    docker compose -p "$PROJECT" -f "$COMPOSE_FILE" ps
    docker compose -p "$PROJECT" -f "$COMPOSE_FILE" exec -T staging-otp-receiver \
      node -e "fetch('http://127.0.0.1:9455/health').then(async r=>{console.log(await r.text());process.exit(r.ok?0:1)}).catch(()=>process.exit(1))"
    ;;

  remove)
    resolve_receiver_image true
    if ! docker compose -p "$PROJECT" -f "$COMPOSE_FILE" down --remove-orphans; then
      echo "ERROR: Failed to stop $PROJECT; keeping staging secret files intact." >&2
      exit 1
    fi
    rm -f "$STAGING_DIR/otp-webhook-secret" "$STAGING_DIR/otp-admin-token" "$STAGING_DIR/otp-allowed-identifiers"
    echo "STAGING_OTP_RECEIVER_REMOVED"
    ;;

  enroll-tester)
    LABEL="${2:-}"
    IDS="${3:-}"
    SESSION_HOURS="${4:-24}"
    ENROLL_MINUTES="${5:-15}"
    [[ -n "$LABEL" && -n "$IDS" ]] || {
      echo "Usage: $0 enroll-tester <label> <comma-separated-allowlisted-ids> [session-hours=24] [enroll-minutes=15]" >&2
      exit 64
    }
    verify_staging_isolation
    verify_allowlist_sync
    python3 -c 'import json,sys; print(json.dumps({"label":sys.argv[1],"identifiers":sys.argv[2],"sessionHours":float(sys.argv[3]),"enrollMinutes":float(sys.argv[4])}))' \
      "$LABEL" "$IDS" "$SESSION_HOURS" "$ENROLL_MINUTES" | \
      docker exec -i ie-staging-mobile-backend-1 node -e '
        const mongoose = require("mongoose");
        const svc = require("/app/src/services/stagingOtpAuthService");
        let raw = "";
        process.stdin.on("data", (c) => { raw += c; });
        process.stdin.on("end", async () => {
          const input = JSON.parse(raw);
          await mongoose.connect(process.env.MONGO_URI, { autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 5000 });
          try {
            const res = await svc.createEnrollmentRecord({
              label: input.label,
              identifiers: input.identifiers,
              sessionHours: input.sessionHours,
              enrollMinutes: input.enrollMinutes,
            });
            process.stdout.write(JSON.stringify(res, null, 2) + "\n");
          } finally {
            await mongoose.disconnect();
          }
        });
      '
    ;;

  list-testers)
    verify_staging_isolation
    docker exec ie-staging-mobile-backend-1 node -e '
      const mongoose = require("mongoose");
      const svc = require("/app/src/services/stagingOtpAuthService");
      (async () => {
        await mongoose.connect(process.env.MONGO_URI, { autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 5000 });
        try {
          const db = mongoose.connection.db;
          const enrollments = await db.collection(svc.TESTERS_COLLECTION)
            .find({}, { projection: { tokenHash: 0 } })
            .sort({ createdAt: -1 })
            .limit(50)
            .toArray();
          const sessions = await db.collection(svc.SESSIONS_COLLECTION)
            .find({}, { projection: { secretEnc: 0 } })
            .sort({ createdAt: -1 })
            .limit(50)
            .toArray();
          process.stdout.write(JSON.stringify({ enrollments, sessions }, null, 2) + "\n");
        } finally {
          await mongoose.disconnect();
        }
      })();
    '
    ;;

  revoke-tester)
    TARGET="${2:-}"
    [[ -n "$TARGET" ]] || { echo "Usage: $0 revoke-tester <label-or-sessionId>" >&2; exit 64; }
    verify_staging_isolation
    python3 -c 'import json,sys; print(json.dumps({"target":sys.argv[1]}))' "$TARGET" | \
      docker exec -i ie-staging-mobile-backend-1 node -e '
        const mongoose = require("mongoose");
        const svc = require("/app/src/services/stagingOtpAuthService");
        let raw = "";
        process.stdin.on("data", (c) => { raw += c; });
        process.stdin.on("end", async () => {
          const input = JSON.parse(raw);
          await mongoose.connect(process.env.MONGO_URI, { autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 5000 });
          try {
            const res = await svc.revokeTesterByLabelOrSession({ target: input.target });
            process.stdout.write(JSON.stringify(res) + "\n");
          } finally {
            await mongoose.disconnect();
          }
        });
      '
    ;;

  *)
    echo "Usage: $0 install <allowlist> | retrieve <identifier> | status | remove | enroll-tester <label> <ids> [hours] [mins] | list-testers | revoke-tester <label-or-sessionId>" >&2
    exit 64
    ;;
esac
