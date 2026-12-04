#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

project=/home/ubuntu/sens-work-app
root="$HOME/sworks-dispatch-backups"
route=back/src/routes/myworksHwaseongDispatchRoute.js
previous=ade8f6e3afccb307765cc0f36bdaa0164e1658c3
release=200a028def2268693087b896e4b5d1b5f7c0ff2a
integer_release=0fcb5ee94a12a070264a05fef3cb84afdc5b1adc
service=back/src/services/myworksExecutionService.js
raw=https://raw.githubusercontent.com/sonsh94/sens-work-app
origin=http://127.0.0.1:3001

[[ $(id -un) == ubuntu ]]
cd "$project"
[[ -d "$root" && ! -L "$root" && -O "$root" && $(stat -c %a -- "$root") == 700 ]]
exec 9>"$root/deploy.lock"
flock -n 9
pid=$(pm2 pid index)
[[ "$pid" =~ ^[1-9][0-9]*$ && $(readlink -f "/proc/$pid/cwd") == "$project" ]]
for target in "$route" "$service"; do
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
  replace "$backup/before.js" "$route" &&
    replace "$backup/service.before.js" "$service" && restart_and_check
}

case "${1:-}" in
  apply)
    healthy || { echo 'Preflight stopped: existing health check failed.' >&2; exit 1; }
    backup=$(mktemp -d "$root/ds-filter.XXXXXXXX")
    curl -fsS --max-time 15 "$raw/$previous/$route" -o "$backup/expected.js"
    if ! cmp -s -- "$route" "$backup/expected.js"; then
      curl -fsS --max-time 15 "$raw/$integer_release/$route" -o "$backup/expected.js"
      cmp -s -- "$route" "$backup/expected.js" ||
        { echo 'Preflight stopped: production route differs from both verified releases.' >&2; exit 1; }
    fi
    cp -p -- "$route" "$backup/before.js"
    curl -fsS --max-time 15 "$raw/$release/$route" -o "$backup/after.js"
    chmod --reference="$route" "$backup/after.js"
    node --check "$backup/after.js"
    cp -p -- "$service" "$backup/service.before.js"
    cp -p -- "$service" "$backup/service.after.js"
    python3 - "$backup/service.after.js" <<'PYTHON'
from pathlib import Path
import re
import sys

path = Path(sys.argv[1])
source = path.read_bytes()
anchor = re.compile(rb"(?m)^([ \t]*)site_code: normalizeSite\(row\.branch\),([ \t]*\r?)$")
if len(list(anchor.finditer(source))) != 1 or re.search(rb"(?m)^\s*division\s*:", source):
    sys.exit("Preflight stopped: expected one MyWorks detail projection without a division field.")
path.write_bytes(anchor.sub(
    lambda m: m[0] + b"\n" + m[1] + b"division: String(row.division || '').trim().toUpperCase()," + m[2],
    source,
))
PYTHON
    node --check "$backup/service.after.js"
    cmp -s -- "$route" "$backup/before.js"
    cmp -s -- "$service" "$backup/service.before.js"
    if ! replace "$backup/service.after.js" "$service" ||
       ! replace "$backup/after.js" "$route" || ! restart_and_check; then
      echo 'Deployment failed. Restoring original files.' >&2
      if restore; then echo 'Rollback OK.'; else echo 'Rollback needs administrator attention.' >&2; fi
      exit 1
    fi
    printf 'DS FILTER DEPLOY OK. Rollback directory: %s\n' "$backup"
    ;;
  rollback)
    backup=${2:-}
    [[ "${backup%/*}" == "$root" && "${backup##*/}" =~ ^ds-filter\.[A-Za-z0-9]{8}$ && -O "$backup" && ! -L "$backup" ]]
    cmp -s -- "$route" "$backup/after.js"
    cmp -s -- "$service" "$backup/service.after.js"
    restore
    echo 'Rollback OK.'
    ;;
  *)
    echo 'Usage: deploy-wish-job-ds-filter.sh apply | rollback BACKUP_DIRECTORY' >&2
    exit 2
    ;;
esac
