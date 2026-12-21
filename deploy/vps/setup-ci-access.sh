#!/usr/bin/env bash
# One-time approved VPS setup/check for automated InquiryExperts CI/CD wrappers.
# Installs root-owned /usr/local/sbin/ie-* scripts and tight least-privilege sudoers.
# Does NOT modify firewall rules, restart sshd/Docker, or touch live production containers.
set -euo pipefail
umask 077

MODE="${1:-install}"
SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
DEPLOY_USER="iedeploy"

[[ "$(id -u)" -eq 0 ]] || { echo "ERROR: Run as root." >&2; exit 1; }

if [[ "$MODE" == "--check" ]]; then
  for f in ie-release ie-verify ie-rollback ie-db-backup-restore ie-backup; do
    [[ -x "/usr/local/sbin/$f" ]] && echo "  OK: /usr/local/sbin/$f" || { echo "  MISSING: /usr/local/sbin/$f" >&2; exit 1; }
  done
  visudo -cf /etc/sudoers.d/iedeploy
  id "$DEPLOY_USER" >/dev/null
  echo "CI_ACCESS_CHECK_OK"
  exit 0
fi

[[ "$MODE" == "install" ]] || { echo "Usage: $0 [install|--check]" >&2; exit 64; }

for bin in docker curl openssl sha256sum gzip python3 visudo; do
  command -v "$bin" >/dev/null || { echo "ERROR: Missing required binary: $bin" >&2; exit 1; }
done

for pair in \
  "release.sh:/usr/local/sbin/ie-release" \
  "ie-verify.sh:/usr/local/sbin/ie-verify" \
  "ie-rollback.sh:/usr/local/sbin/ie-rollback" \
  "db-backup-restore.sh:/usr/local/sbin/ie-db-backup-restore" \
  "backup.sh:/usr/local/sbin/ie-backup"; do
  install -m 750 -o root -g root "$SCRIPT_DIR/${pair%%:*}" "${pair##*:}"
done

if ! id "$DEPLOY_USER" >/dev/null 2>&1; then
  useradd -m -s /bin/bash "$DEPLOY_USER"
fi
install -d -m 755 -o "$DEPLOY_USER" -g "$DEPLOY_USER" /srv/inquiry/staging/releases /srv/inquiry/production/releases
install -d -m 700 -o root -g root /etc/inquiry /etc/inquiry/staging /etc/inquiry/production /etc/ie-backup

cat > /etc/sudoers.d/iedeploy <<'EOF'
# Hardened least-privilege sudo rules for GitHub Actions InquiryExperts deploy user.
# Every wrapper enforces strict argument regex & path containment; no arbitrary root commands allowed.
Defaults:iedeploy env_reset, !setenv, use_pty, secure_path="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
iedeploy ALL=(root) NOPASSWD: /usr/local/sbin/ie-release staging [0-9a-f]*, /usr/local/sbin/ie-release production [0-9a-f]*
iedeploy ALL=(root) NOPASSWD: /usr/local/sbin/ie-verify staging, /usr/local/sbin/ie-verify staging [0-9a-f]*, /usr/local/sbin/ie-verify production, /usr/local/sbin/ie-verify production [0-9a-f]*
iedeploy ALL=(root) NOPASSWD: /usr/local/sbin/ie-rollback staging last-known-good, /usr/local/sbin/ie-rollback staging previous-release, /usr/local/sbin/ie-rollback staging [0-9a-f]*
iedeploy ALL=(root) NOPASSWD: /usr/local/sbin/ie-rollback production last-known-good, /usr/local/sbin/ie-rollback production previous-release, /usr/local/sbin/ie-rollback production [0-9a-f]*
iedeploy ALL=(root) NOPASSWD: /usr/local/sbin/ie-db-backup-restore backup production, /usr/local/sbin/ie-db-backup-restore verify-archive production
EOF
chmod 440 /etc/sudoers.d/iedeploy
visudo -cf /etc/sudoers.d/iedeploy

echo "Installed /usr/local/sbin/ie-* wrappers and hardened /etc/sudoers.d/iedeploy."
echo "Next: verify SSH connectivity (or private runner setup) and keep AUTO_PROD_DEPLOY_ENABLED=false until first ie-production cutover is approved."
