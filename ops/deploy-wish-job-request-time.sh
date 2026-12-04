#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

project=/home/ubuntu/sens-work-app
root="$HOME/sworks-dispatch-backups"
route=back/src/routes/myworksHwaseongDispatchRoute.js
previous=200a028def2268693087b896e4b5d1b5f7c0ff2a
ui_previous=ade8f6e3afccb307765cc0f36bdaa0164e1658c3
release=25b5a9e582f417cbfde9dbe49bd595241aeeb1a0
service=back/src/services/myworksExecutionService.js
html=front/myworks-hwaseong-dispatch.html
script=front/js/myworks-hwaseong-dispatch.js
assets=("$route" "$script" "$html")
raw=https://raw.githubusercontent.com/sonsh94/sens-work-app
origin=http://127.0.0.1:3001

[[ $(id -un) == ubuntu ]]
cd "$project"
[[ -d "$root" && ! -L "$root" && -O "$root" && $(stat -c %a -- "$root") == 700 ]]
exec 9>"$root/deploy.lock"
flock -n 9
pid=$(pm2 pid index)
[[ "$pid" =~ ^[1-9][0-9]*$ && $(readlink -f "/proc/$pid/cwd") == "$project" ]]
for target in "${assets[@]}" "$service"; do
  [[ -f "$target" && ! -L "$target" && -O "$target" ]]
done

status() {
  curl -sS --max-time 3 -o /dev/null -w '%{http_code}' "$1" 2>/dev/null
}
healthy() {
  [[ $(status "$origin/healthz") == 200 &&
     $(status "$origin/api/myworks-hwaseong-dispatch/access") == 403 ]]
}
restart_and_check() {
  local attempt
  pm2 restart index >/dev/null || return
  for attempt in {1..12}; do
    if healthy; then return 0; fi
    sleep 1
  done
  return 1
}
replace() {
  local stage target=$2
  stage=$(mktemp "$(dirname "$target")/.wish-filter.XXXXXXXX") || return
  if ! cp -p -- "$1" "$stage" || ! mv -T -- "$stage" "$target"; then
    rm -f -- "$stage"
    return 1
  fi
}
restore() {
  local asset
  for asset in "${assets[@]}" "$service"; do
    replace "$backup/before/$asset" "$asset" || return
  done
  restart_and_check
}

case "${1:-}" in
  apply)
    healthy || { echo 'Preflight stopped: existing health check failed.' >&2; exit 1; }
    backup=$(mktemp -d "$root/request-time.XXXXXXXX")
    for asset in "${assets[@]}" "$service"; do
      mkdir -p "$backup/before/$(dirname "$asset")" "$backup/after/$(dirname "$asset")"
      cp -p -- "$asset" "$backup/before/$asset"
    done
    for asset in "${assets[@]}"; do
      expected=$ui_previous
      if [[ "$asset" == "$route" ]]; then expected=$previous; fi
      curl -fsS --max-time 15 "$raw/$expected/$asset" -o "$backup/expected"
      cmp -s -- "$asset" "$backup/expected" ||
        { echo "Preflight stopped: $asset differs from the expected release." >&2; exit 1; }
      curl -fsS --max-time 15 "$raw/$release/$asset" -o "$backup/after/$asset"
      chmod --reference="$asset" "$backup/after/$asset"
      if [[ "$asset" == *.js ]]; then node --check "$backup/after/$asset"; fi
    done
    cp -p -- "$service" "$backup/after/$service"
    python3 - "$backup/after/$service" <<'PYTHON'
from pathlib import Path
import re
import sys

path = Path(sys.argv[1])
source = path.read_bytes()
anchor = re.compile(rb"(?m)^([ \t]*)site_code: normalizeSite\(row\.branch\),([ \t]*\r?)$")
if len(list(anchor.finditer(source))) != 1 or re.search(rb"(?m)^\s*requested_at\s*:", source):
    sys.exit("Preflight stopped: expected one MyWorks detail projection without a request timestamp.")
path.write_bytes(anchor.sub(
    lambda m: m[0] + b"\n" + m[1] + b"requested_at: row.created_at ?? null," + m[2],
    source,
))
PYTHON
    node --check "$backup/after/$service"
    for asset in "${assets[@]}" "$service"; do
      cmp -s -- "$asset" "$backup/before/$asset"
    done
    trap 'echo "Deployment failed. Restoring original files." >&2; if restore; then echo "Rollback OK."; else echo "Rollback needs administrator attention." >&2; fi; exit 1' ERR
    for asset in "$service" "${assets[@]}"; do replace "$backup/after/$asset" "$asset"; done
    restart_and_check
    curl -fsS --max-time 8 "$origin/myworks-hwaseong-dispatch.html" -o "$backup/served.html"
    grep -q 'request-time-1' "$backup/served.html"
    trap - ERR
    printf 'REQUEST TIME DEPLOY OK. Rollback directory: %s\n' "$backup"
    ;;
  rollback)
    backup=${2:-}
    [[ "${backup%/*}" == "$root" && "${backup##*/}" =~ ^request-time\.[A-Za-z0-9]{8}$ && -O "$backup" && ! -L "$backup" ]]
    for asset in "${assets[@]}" "$service"; do cmp -s -- "$asset" "$backup/after/$asset"; done
    restore
    echo 'Rollback OK.'
    ;;
  *)
    echo 'Usage: deploy-wish-job-request-time.sh apply | rollback BACKUP_DIRECTORY' >&2
    exit 2
    ;;
esac
