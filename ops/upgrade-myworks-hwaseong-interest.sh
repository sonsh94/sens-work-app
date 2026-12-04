#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

project=/home/ubuntu/sens-work-app
root="$HOME/sworks-dispatch-backups"
previous=ee713315fcc6ee77d8137712c640b524779083ea
release=5d5f7c05c36746fca979580c27ed8676e3526a21
raw=https://raw.githubusercontent.com/sonsh94/sens-work-app
origin=http://127.0.0.1:3001
page="$origin/myworks-hwaseong-dispatch.html"
api="$origin/api/myworks-hwaseong-dispatch"
assets=(
  back/src/routes/myworksHwaseongDispatchRoute.js
  front/js/myworks-hwaseong-dispatch.js
  front/css/myworks-hwaseong-dispatch.css
  front/myworks-hwaseong-dispatch.html
)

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
  stage=$(mktemp "$(dirname "$target")/.sworks-interest.XXXXXXXX") || return
  if ! cp -p -- "$source" "$stage" || ! mv -T -- "$stage" "$target"; then
    rm -f -- "$stage"
    return 1
  fi
}
restore() {
  local asset
  for asset in "${assets[@]}"; do
    replace "$backup/before/$asset" "$asset" || return
  done
  pm2 restart index >/dev/null && wait_for_health
}

case "${1:-}" in
  apply)
    wait_for_health
    backup=$(mktemp -d "$root/interest.XXXXXXXX")
    printf 'Backup directory: %s\n' "$backup"
    for asset in "${assets[@]}"; do
      [[ -f "$asset" && ! -L "$asset" && -O "$asset" ]]
      mkdir -p "$backup/before/$(dirname "$asset")" "$backup/after/$(dirname "$asset")"
      curl -fsS --max-time 15 "$raw/$previous/$asset" -o "$backup/expected"
      if ! cmp -s -- "$asset" "$backup/expected"; then
        echo "Preflight stopped: $asset differs from the previous release." >&2
        exit 1
      fi
      cp -p -- "$asset" "$backup/before/$asset"
      curl -fsS --max-time 15 "$raw/$release/$asset" -o "$backup/after/$asset"
      [[ -s "$backup/after/$asset" ]]
      chmod --reference="$asset" "$backup/after/$asset"
      if [[ "$asset" == *.js ]]; then node --check "$backup/after/$asset"; fi
    done
    curl -fsS --max-time 15 "$raw/$release/back/migrations/20261204_myworks_hwaseong_interest.sql" -o "$backup/interest.sql"
    sudo -n /usr/bin/mysql --protocol=SOCKET --connect-timeout=5 work_log_db < "$backup/interest.sql"
    timeout 10 node >"$backup/db-check.log" 2>&1 <<'JS' || {
const { createRequire } = require('node:module');
const { resolve } = require('node:path');
const requireBackend = createRequire(resolve('back/index.js'));
requireBackend('dotenv').config();
const { pool } = requireBackend('./config/database');
(async () => {
  try {
    await pool.query('SELECT planned_date, myworks_id, user_idx FROM myworks_hwaseong_interest LIMIT 0');
    await pool.query('EXPLAIN INSERT INTO myworks_hwaseong_interest (planned_date, myworks_id, user_idx) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE user_idx = user_idx', ['2000-01-01', 'privilege-check', 1]);
    await pool.query('EXPLAIN DELETE FROM myworks_hwaseong_interest WHERE planned_date = ? AND myworks_id = ? AND user_idx = ?', ['2000-01-01', 'privilege-check', 1]);
  } finally {
    await pool.end();
  }
})().catch(error => {
  console.error(error.code || error.message);
  process.exitCode = 1;
});
JS
      echo 'Preflight stopped: application DB access failed.' >&2
      grep -oE 'ER_[A-Z0-9_]+|ECONNREFUSED|ETIMEDOUT|MODULE_NOT_FOUND' "$backup/db-check.log" | sort -u >&2 || true
      exit 1
    }
    for asset in "${assets[@]}"; do cmp -- "$asset" "$backup/before/$asset"; done
    trap 'echo "Upgrade failed. Restoring previous files."; if restore; then echo "Rollback OK."; else echo "Rollback needs administrator attention." >&2; fi; exit 1' ERR
    for asset in "${assets[@]}"; do replace "$backup/after/$asset" "$asset"; done
    sha256sum -- "${assets[@]}" > "$backup/installed.sha256"
    pm2 restart index >/dev/null
    wait_for_health
    curl -fsS --max-time 8 "$page" -o "$backup/served.html"
    grep -q 'interest-1' "$backup/served.html"
    trap - ERR
    printf 'INTEREST DEPLOY OK. Rollback directory: %s\n' "$backup"
    ;;
  rollback)
    backup=${2:-}
    [[ "${backup%/*}" == "$root" && "${backup##*/}" =~ ^interest\.[A-Za-z0-9]{8}$ && -O "$backup" && ! -L "$backup" ]]
    sha256sum -c --status "$backup/installed.sha256"
    restore
    echo 'Rollback OK.'
    ;;
  *)
    echo 'Usage: upgrade-myworks-hwaseong-interest.sh apply | rollback BACKUP_DIRECTORY' >&2
    exit 2
    ;;
esac
