#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

project=/home/ubuntu/sens-work-app
root="$HOME/sworks-dispatch-backups"
previous=5d5f7c05c36746fca979580c27ed8676e3526a21
release=ade8f6e3afccb307765cc0f36bdaa0164e1658c3
raw=https://raw.githubusercontent.com/sonsh94/sens-work-app
origin=http://127.0.0.1:3001
page="$origin/myworks-hwaseong-dispatch.html"
api="$origin/api/myworks-hwaseong-dispatch"
existing=(
  back/src/routes/myworksHwaseongDispatchRoute.js
  front/myworks-hwaseong-dispatch.html
)
menu=front/js/wish-job-hwaseong-menu.js
home=front/index.html
assets=("${existing[@]}" "$menu" "$home")

[[ $(id -un) == ubuntu ]]
cd "$project"
[[ -d "$root" && ! -L "$root" && -O "$root" && $(stat -c %a -- "$root") == 700 ]]
exec 9>"$root/deploy.lock"
flock -n 9
pid=$(pm2 pid index)
[[ "$pid" =~ ^[1-9][0-9]*$ && $(readlink -f "/proc/$pid/cwd") == "$project" ]]

status() {
  curl -sS --max-time 3 -o /dev/null -w '%{http_code}' "$1" 2>/dev/null
}
wait_for_health() {
  local i
  for i in {1..12}; do
    if [[ $(status "$origin/healthz") == 200 && $(status "$page") == 200 && $(status "$api") == 403 ]]; then
      return 0
    fi
    sleep 1
  done
  return 1
}
replace() {
  local source=$1 target=$2 stage
  stage=$(mktemp "$(dirname "$target")/.sworks-wish-menu.XXXXXXXX") || return
  if ! cp -p -- "$source" "$stage" || ! mv -T -- "$stage" "$target"; then
    rm -f -- "$stage"
    return 1
  fi
}
restore() {
  local asset
  for asset in "$home" "${existing[@]}"; do
    replace "$backup/before/$asset" "$asset" || return
  done
  rm -f -- "$menu" || return
  pm2 restart index >/dev/null && wait_for_health
}

case "${1:-}" in
  apply)
    wait_for_health
    backup=$(mktemp -d "$root/wish-menu.XXXXXXXX")
    printf 'Backup directory: %s\n' "$backup"
    [[ ! -e "$menu" && ! -L "$menu" && -f "$home" && ! -L "$home" && -O "$home" ]] ||
      { echo 'Preflight stopped: expected an owned home file and a new menu asset.' >&2; exit 1; }
    for asset in "${assets[@]}"; do
      mkdir -p "$backup/before/$(dirname "$asset")" "$backup/after/$(dirname "$asset")"
    done
    for asset in "${existing[@]}"; do
      [[ -f "$asset" && ! -L "$asset" && -O "$asset" ]]
      curl -fsS --max-time 15 "$raw/$previous/$asset" -o "$backup/expected"
      if ! cmp -s -- "$asset" "$backup/expected"; then
        echo "Preflight stopped: $asset differs from the previous release." >&2
        exit 1
      fi
      cp -p -- "$asset" "$backup/before/$asset"
      curl -fsS --max-time 15 "$raw/$release/$asset" -o "$backup/after/$asset"
      [[ -s "$backup/after/$asset" ]]
      chmod --reference="$asset" "$backup/after/$asset"
    done
    cp -p -- "$home" "$backup/before/$home"
    cp -p -- "$home" "$backup/after/$home"
    python3 - "$backup/after/$home" <<'PYTHON'
from pathlib import Path
import re
import sys

path = Path(sys.argv[1])
original = path.read_bytes()
anchor = re.compile(rb'(?m)^([ \t]*)(<script defer src="\./js/home-portal\.js[^"]*"></script>)(\r?)$')
if len(list(anchor.finditer(original))) != 1 or b'wish-job-hwaseong-menu.js' in original:
    sys.exit('Preflight stopped: the home portal script anchor was not unique.')
path.write_bytes(anchor.sub(
    lambda match: match[0] + b'\n' + match[1] +
    b'<script defer src="./js/wish-job-hwaseong-menu.js"></script>' + match[3],
    original,
))
PYTHON
    curl -fsS --max-time 15 "$raw/$release/$menu" -o "$backup/after/$menu"
    chmod 644 -- "$backup/after/$menu"
    node --check "$backup/after/$menu"
    node --check "$backup/after/${existing[0]}"
    for asset in "$home" "${existing[@]}"; do cmp -- "$asset" "$backup/before/$asset"; done
    trap 'echo "Upgrade failed. Restoring previous files."; if restore; then echo "Rollback OK."; else echo "Rollback needs administrator attention." >&2; fi; exit 1' ERR
    for asset in "${assets[@]}"; do replace "$backup/after/$asset" "$asset"; done
    sha256sum -- "${assets[@]}" > "$backup/installed.sha256"
    pm2 restart index >/dev/null
    wait_for_health
    [[ $(status "$api/access") == 403 ]]
    curl -fsS --max-time 8 "$origin/index.html" -o "$backup/served.html"
    grep -q 'wish-job-hwaseong-menu.js' "$backup/served.html"
    trap - ERR
    printf 'WISH JOB DEPLOY OK. Rollback directory: %s\n' "$backup"
    ;;
  rollback)
    backup=${2:-}
    [[ "${backup%/*}" == "$root" && "${backup##*/}" =~ ^wish-menu\.[A-Za-z0-9]{8}$ && -O "$backup" && ! -L "$backup" ]]
    sha256sum -c --status "$backup/installed.sha256"
    restore
    echo 'Rollback OK.'
    ;;
  *)
    echo 'Usage: deploy-wish-job-menu.sh apply | rollback BACKUP_DIRECTORY' >&2
    exit 2
    ;;
esac
