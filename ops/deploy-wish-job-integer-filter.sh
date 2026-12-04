#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

project=/home/ubuntu/sens-work-app
root="$HOME/sworks-dispatch-backups"
route=back/src/routes/myworksHwaseongDispatchRoute.js
previous=ade8f6e3afccb307765cc0f36bdaa0164e1658c3
release=0fcb5ee94a12a070264a05fef3cb84afdc5b1adc
raw=https://raw.githubusercontent.com/sonsh94/sens-work-app
origin=http://127.0.0.1:3001

[[ $(id -un) == ubuntu ]]
cd "$project"
[[ -d "$root" && ! -L "$root" && -O "$root" && $(stat -c %a -- "$root") == 700 ]]
exec 9>"$root/deploy.lock"
flock -n 9
pid=$(pm2 pid index)
[[ "$pid" =~ ^[1-9][0-9]*$ && $(readlink -f "/proc/$pid/cwd") == "$project" ]]
[[ -f "$route" && ! -L "$route" && -O "$route" ]]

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
  local stage
  stage=$(mktemp "$(dirname "$route")/.wish-filter.XXXXXXXX") || return
  if ! cp -p -- "$1" "$stage" || ! mv -T -- "$stage" "$route"; then
    rm -f -- "$stage"
    return 1
  fi
}
restore() {
  cmp -s -- "$route" "$backup/after.js" || return
  replace "$backup/before.js" && restart_and_check
}

case "${1:-}" in
  apply)
    healthy || { echo 'Preflight stopped: existing health check failed.' >&2; exit 1; }
    backup=$(mktemp -d "$root/integer-filter.XXXXXXXX")
    curl -fsS --max-time 15 "$raw/$previous/$route" -o "$backup/expected.js"
    cmp -s -- "$route" "$backup/expected.js" ||
      { echo 'Preflight stopped: production route differs from the expected release.' >&2; exit 1; }
    cp -p -- "$route" "$backup/before.js"
    curl -fsS --max-time 15 "$raw/$release/$route" -o "$backup/after.js"
    chmod --reference="$route" "$backup/after.js"
    node --check "$backup/after.js"
    cmp -s -- "$route" "$backup/before.js"
    replace "$backup/after.js"
    if ! restart_and_check; then
      echo 'Service check failed. Restoring original route.' >&2
      if restore; then echo 'Rollback OK.'; else echo 'Rollback needs administrator attention.' >&2; fi
      exit 1
    fi
    printf 'INTEGER FILTER DEPLOY OK. Rollback directory: %s\n' "$backup"
    ;;
  rollback)
    backup=${2:-}
    [[ "${backup%/*}" == "$root" && "${backup##*/}" =~ ^integer-filter\.[A-Za-z0-9]{8}$ && -O "$backup" && ! -L "$backup" ]]
    restore
    echo 'Rollback OK.'
    ;;
  *)
    echo 'Usage: deploy-wish-job-integer-filter.sh apply | rollback BACKUP_DIRECTORY' >&2
    exit 2
    ;;
esac
