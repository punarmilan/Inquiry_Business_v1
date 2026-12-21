#!/usr/bin/env bash
# Root operator only. Install CI policy without starting or modifying services.
set -euo pipefail
umask 077
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

[[ "$(id -u)" -eq 0 && -z "${SUDO_USER:-}" ]] || { echo 'Run from a root login shell.' >&2; exit 1; }
script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
cd /
mode=${1:---check}
lib=/usr/local/lib/inquiry-ci
policy=/etc/sudoers.d/iedeploy
deploy_user=iedeploy
wrappers=(ie-release ie-verify ie-rollback ie-db-backup-restore ie-backup)
sources=(release.sh ie-verify.sh ie-rollback.sh db-backup-restore.sh backup.sh)
source "$script_dir/ci-common.sh"

usage() {
  echo "Usage: $0 install | --check | --restore <snapshot> | --approve <stage> <git-sha> <archive> <sha256>" >&2
  exit 64
}

trusted_path "$script_dir" || { echo 'Installer must be in a root-controlled directory.' >&2; exit 1; }
for file in ci-common.sh approve-ci-bundle.py "${sources[@]}"; do
  trusted_path "$script_dir/$file" && [[ -f "$script_dir/$file" ]] || exit 1
done
if [[ "$mode" == --approve ]]; then
  [[ $# -eq 5 && "$2" =~ ^(staging|production)$ ]] || usage
  trusted_path "$CI_ROOT/releases/$2" || exit 1
  exec 9>"$CI_LOCK"
  flock -w 90 9
  exec python3 -B "$lib/approve-ci-bundle.py" "$2" "$3" "$4" "$5"
fi

[[ "$mode" == --restore && $# -eq 2 || "$mode" =~ ^(install|--check)$ && $# -le 1 ]] || usage
for bin in docker curl openssl sha256sum gzip python3 visudo sudo flock realpath stat free df awk grep runuser; do
  command -v "$bin" >/dev/null || { echo "Missing dependency: $bin" >&2; exit 1; }
done
docker compose version >/dev/null
id "$deploy_user" >/dev/null
sudo_version=$(sudo -V | awk 'NR == 1 {print $3}')
[[ "$(printf '%s\n' 1.9.10 "$sudo_version" | sort -V | head -n 1)" == 1.9.10 ]] || {
  echo 'sudo 1.9.10 or later is required for exact argument regular expressions.' >&2
  exit 1
}
if id -nG "$deploy_user" | grep -Eq '(^| )(root|sudo|wheel|docker|lxd|incus|disk)( |$)'; then
  echo 'Deploy account is in a privileged group. Resolve its access before installation.' >&2
  exit 1
fi
if [[ -S /var/run/docker.sock ]] && runuser -u "$deploy_user" -- test -w /var/run/docker.sock; then
  echo 'Deploy account has direct Docker socket write access.' >&2
  exit 1
fi
visudo -c >/dev/null
for dir in /usr/local/sbin /usr/local/lib /etc/sudoers.d /var/lib; do
  trusted_path "$dir" || { echo "Untrusted system directory: $dir" >&2; exit 1; }
done
if [[ ! -e "$CI_ROOT" && ! -L "$CI_ROOT" ]]; then mkdir -m 700 "$CI_ROOT"; fi
trusted_path "$CI_ROOT" || exit 1
exec 9>"$CI_LOCK"
flock -w 90 9

targets=()
for name in "${wrappers[@]}"; do targets+=("/usr/local/sbin/$name"); done
targets+=("$lib/ci-common.sh" "$lib/approve-ci-bundle.py" "$policy")

replace_file() {
  local source=$1 target=$2 mode=$3 tmp
  tmp=$(mktemp "$(dirname -- "$target")/.ie-install.XXXXXX")
  if ! install -m "$mode" -o root -g root -- "$source" "$tmp" || ! mv -fT -- "$tmp" "$target"; then
    rm -f -- "$tmp"
    return 1
  fi
}

snapshot_files() {
  local snapshot=$1 i
  for i in "${!targets[@]}"; do
    if [[ -e "${targets[i]}" || -L "${targets[i]}" ]]; then
      trusted_path "${targets[i]}" && [[ -f "${targets[i]}" ]] || return 1
      cp -p -- "${targets[i]}" "$snapshot/$i" || return 1
    else
      touch "$snapshot/$i.absent" || return 1
    fi
  done
}

restore_files() {
  local snapshot=$1 i
  for i in "${!targets[@]}"; do
    if [[ -f "$snapshot/$i.absent" ]]; then
      rm -f -- "${targets[i]}" || return 1
    else
      replace_file "$snapshot/$i" "${targets[i]}" "$(stat -c %a "$snapshot/$i")" || return 1
    fi
  done
  visudo -c >/dev/null
}

check_installation() {
  local i sha digest
  for i in "${!targets[@]}"; do
    trusted_path "${targets[i]}" && [[ -f "${targets[i]}" ]] || return 1
  done
  for i in "${!wrappers[@]}"; do
    cmp -s "$script_dir/${sources[i]}" "${targets[i]}" && bash -n "${targets[i]}" || return 1
    printf 'Wrapper verified: %s\n' "${targets[i]}"
  done
  cmp -s "$script_dir/ci-common.sh" "$lib/ci-common.sh" || return 1
  cmp -s "$script_dir/approve-ci-bundle.py" "$lib/approve-ci-bundle.py" || return 1
  [[ "$(stat -c %a "$policy")" == 440 ]] && visudo -c >/dev/null || return 1
  printf -v sha '%040d' 0
  printf -v digest '%064d' 0
  sudo -n -l -U "$deploy_user" /usr/local/sbin/ie-release staging "$sha" "$digest" >/dev/null || return 1
  sudo -n -l -U "$deploy_user" /usr/local/sbin/ie-verify staging "$sha" >/dev/null || return 1
  sudo -n -l -U "$deploy_user" /usr/local/sbin/ie-rollback staging previous-release >/dev/null || return 1
  if sudo -n -l -U "$deploy_user" /usr/local/sbin/ie-release staging "$sha" "$digest" --allow-stale >/dev/null 2>&1 ||
     sudo -n -l -U "$deploy_user" /usr/local/sbin/ie-release staging traversal "$digest" >/dev/null 2>&1 ||
     sudo -n -l -U "$deploy_user" /usr/local/sbin/ie-release production "$sha" "$digest" >/dev/null 2>&1 ||
     sudo -n -l -U "$deploy_user" /usr/local/sbin/ie-rollback production previous-release >/dev/null 2>&1 ||
     sudo -n -l -U "$deploy_user" /usr/local/sbin/ie-db-backup-restore backup production >/dev/null 2>&1 ||
     sudo -n -l -U "$deploy_user" /usr/local/sbin/ie-backup production >/dev/null 2>&1 ||
     sudo -n -l -U "$deploy_user" /bin/sh >/dev/null 2>&1 ||
     sudo -n -l -U "$deploy_user" "$(command -v docker)" ps >/dev/null 2>&1; then
    echo 'Effective sudo policy includes a forbidden permission. Check other sudoers entries.' >&2
    return 1
  fi
  echo 'CI_ACCESS_CHECK_OK'
}

if [[ "$mode" == --check ]]; then check_installation; exit; fi
if [[ "$mode" == --restore ]]; then
  snapshot=$2
  [[ "${snapshot%/*}" == "$CI_ROOT/backups" && "${snapshot##*/}" =~ ^install\.[A-Za-z0-9]+$ ]] || usage
  trusted_path "$snapshot" && [[ -f "$snapshot/complete" ]] || exit 1
  restore_files "$snapshot"
  echo "CI_INSTALL_BACKUP_RESTORED $snapshot"
  exit
fi

for dir in "$lib" "$CI_ROOT/backups" "$CI_ROOT/releases" "$CI_ROOT/releases/staging" "$CI_ROOT/releases/production"; do
  if [[ ! -e "$dir" && ! -L "$dir" ]]; then mkdir -m 700 "$dir"; fi
  trusted_path "$dir" && [[ -d "$dir" ]] || exit 1
done
trusted_path /srv/inquiry/staging && trusted_path /etc/inquiry/staging/runtime.env || {
  echo 'Existing staging state and runtime file must be root-controlled.' >&2
  exit 1
}

snapshot=$(mktemp -d "$CI_ROOT/backups/install.XXXXXXXX")
snapshot_files "$snapshot"
touch "$snapshot/complete"
new_policy="$snapshot/new-sudoers"
cat > "$new_policy" <<'EOF'
Defaults:iedeploy env_reset, !setenv, use_pty, secure_path="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
iedeploy ALL=(root) NOPASSWD: /usr/local/sbin/ie-release ^staging [0-9a-f]{40} [0-9a-f]{64}$
iedeploy ALL=(root) NOPASSWD: /usr/local/sbin/ie-verify staging, /usr/local/sbin/ie-verify production
iedeploy ALL=(root) NOPASSWD: /usr/local/sbin/ie-verify ^(staging|production) [0-9a-f]{40}$
iedeploy ALL=(root) NOPASSWD: /usr/local/sbin/ie-rollback ^staging (last-known-good|previous-release|[0-9a-f]{40})$
EOF
visudo -cf "$new_policy"
for file in "${sources[@]}" ci-common.sh; do bash -n "$script_dir/$file"; done
python3 -B -c 'import pathlib, sys; p=pathlib.Path(sys.argv[1]); compile(p.read_bytes(), str(p), "exec")' "$script_dir/approve-ci-bundle.py"

rollback_on_error() {
  local rc=$?
  if (( rc != 0 )); then
    restore_files "$snapshot" || echo "Automatic restore failed. Snapshot: $snapshot" >&2
  fi
  exit "$rc"
}
trap rollback_on_error EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
# Revoke legacy privileges before replacing programs. Activate the new policy last.
empty="$snapshot/empty-sudoers"
printf '# CI setup in progress\n' > "$empty"
replace_file "$empty" "$policy" 440
for i in "${!wrappers[@]}"; do replace_file "$script_dir/${sources[i]}" "${targets[i]}" 750; done
replace_file "$script_dir/ci-common.sh" "$lib/ci-common.sh" 600
replace_file "$script_dir/approve-ci-bundle.py" "$lib/approve-ci-bundle.py" 600
replace_file "$new_policy" "$policy" 440
check_installation
trap - EXIT INT TERM
printf 'CI_INSTALL_BACKUP %s\n' "$snapshot"
