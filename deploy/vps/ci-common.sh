# Installed under /usr/local/lib/inquiry-ci. Source only from that trusted path.
CI_ROOT=/var/lib/inquiry-ci
CI_LOCK=$CI_ROOT/operations.lock

trusted_path() {
  local path=$1 mode owner
  [[ "$path" == /* && "$(realpath -e -- "$path")" == "$path" ]] || return 1
  while :; do
    read -r owner mode < <(stat -c '%u %a' -- "$path") || return 1
    [[ "$owner" == 0 ]] && (( (8#$mode & 022) == 0 )) || return 1
    [[ "$path" == / ]] && return 0
    path=$(dirname -- "$path")
  done
}

approved_release() {
  local stage=$1 sha=$2 path
  [[ "$stage" =~ ^(staging|production)$ && "$sha" =~ ^[0-9a-f]{40}$ ]] || return 1
  path="$CI_ROOT/releases/$stage/$sha"
  trusted_path "$path" && [[ -d "$path" && -f "$path/.approved-sha256" ]] || return 1
  printf '%s\n' "$path"
}

approved_pointer() {
  local stage=$1 link=$2 target path
  [[ -L "$link" ]] || return 1
  target=$(readlink -f -- "$link") || return 1
  path=$(approved_release "$stage" "${target##*/}") || return 1
  [[ "$path" == "$target" ]] || return 1
  printf '%s\n' "$path"
}
