#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

project=/home/ubuntu/sens-work-app
root="$HOME/sworks-dispatch-backups"
url=https://raw.githubusercontent.com/sonsh94/sens-work-app/ee713315fcc6ee77d8137712c640b524779083ea
assets=(
  back/src/routes/myworksHwaseongDispatchRoute.js
  front/myworks-hwaseong-dispatch.html
  front/css/myworks-hwaseong-dispatch.css
  front/js/myworks-hwaseong-dispatch.js
)
config=back/config/express.js
[[ $(id -un) == ubuntu ]]
cd "$project"
mkdir -p -m 700 -- "$root"
[[ -O "$root" && ! -L "$root" && $(stat -c %a -- "$root") == 700 ]]
exec 9>"$root/deploy.lock"
flock -n 9

origin=http://127.0.0.1:3001
report="$origin/api/myworks-execution/report?include_today=1&month=$(TZ=Asia/Seoul date +%Y-%m)"
status() {
  curl -sS --max-time 3 -o /dev/null -w '%{http_code}' "$1" 2>/dev/null
}
healthy() {
  [[ $(status "$origin/healthz") == 200 && $(status "$report") =~ ^40[13]$ ]]
}
wait_for_health() {
  local i
  for i in {1..12}; do
    if healthy; then return 0; fi
    sleep 1
  done
  return 1
}
replace() {
  local source=$1 target=$2 stage
  stage=$(mktemp "$(dirname "$target")/.sworks-dispatch.XXXXXXXX")
  if ! cp -p -- "$source" "$stage" || ! mv -T -- "$stage" "$target"; then
    rm -f -- "$stage"
    return 1
  fi
}
restore() {
  replace "$backup/express.original" "$config" || return
  if [[ -e "$backup/env.original" ]]; then
    replace "$backup/env.original" .env || return
  else
    rm -f -- .env || return
  fi
  rm -f -- "${assets[@]}" || return
  pm2 restart index >/dev/null && wait_for_health
}

pid=$(pm2 pid index)
[[ "$pid" =~ ^[1-9][0-9]*$ && $(readlink -f "/proc/$pid/cwd") == "$project" ]] ||
  { echo 'Preflight stopped: existing PM2 index and project directory could not be confirmed.' >&2; exit 1; }
healthy || { echo 'Preflight stopped: existing health check or MyWorks API was unexpected.' >&2; exit 1; }

case "${1:-}" in
  apply)
    owner=${2:-}
    [[ "$owner" =~ ^[a-zA-Z0-9_.@-]+$ ]] || { echo 'Provide the active S-WORKS login ID.' >&2; exit 2; }
    [[ -f "$config" && ! -L "$config" && ! -L .env ]]
    grep -Eq "require\(['\"]dotenv['\"]\)\.config\(" back/index.js ||
      { echo 'Preflight stopped: runtime .env loading could not be confirmed.' >&2; exit 1; }
    for asset in "${assets[@]}"; do
      [[ ! -e "$asset" && ! -L "$asset" ]] ||
        { echo "Preflight stopped: $asset already exists." >&2; exit 1; }
    done
    backup=$(mktemp -d "$root/deploy.XXXXXXXX")
    printf 'Backup directory: %s\n' "$backup"
    cp -p -- "$config" "$backup/express.original"
    cp -p -- "$config" "$backup/express.next"
    if [[ -e .env ]]; then
      [[ -f .env ]]
      cp -p -- .env "$backup/env.original"
      cp -p -- .env "$backup/env.next"
    else
      touch "$backup/env.next"
    fi
    if grep -Eq '^[[:space:]]*(export[[:space:]]+)?SWORKS_HWASEONG_OWNER_USER_ID[[:space:]]*=' "$backup/env.next"; then
      echo 'Preflight stopped: owner setting already exists.' >&2
      exit 1
    fi
    printf '\nSWORKS_HWASEONG_OWNER_USER_ID=%s\n' "$owner" >> "$backup/env.next"
    SWORKS_VERIFY_OWNER="$owner" timeout 10 node >"$backup/db-check.log" 2>&1 <<'JS' || {
const { createRequire } = require('node:module');
const { resolve } = require('node:path');
const requireBackend = createRequire(resolve('back/index.js'));
requireBackend('dotenv').config();
const { pool } = requireBackend('./config/database');
(async () => {
  try {
    const [rows] = await pool.query("SELECT userIdx FROM Users WHERE BINARY userID = ? AND status = 'A'", [process.env.SWORKS_VERIFY_OWNER]);
    if (rows.length !== 1) throw new Error('Owner not found');
    await pool.query('SELECT planned_date, myworks_id, worker_user_idx FROM myworks_hwaseong_assignment LIMIT 0');
  } finally {
    await pool.end();
  }
})().catch(error => {
  console.error(error.code || error.message);
  process.exitCode = 1;
});
JS
      echo 'Preflight stopped: app database verification failed.' >&2
      grep -oE 'ER_[A-Z0-9_]+|ECONNREFUSED|ETIMEDOUT|MODULE_NOT_FOUND|Owner not found' "$backup/db-check.log" | sort -u >&2 || true
      exit 1
    }
    python3 - "$backup/express.next" <<'PY'
from pathlib import Path
import re
import sys

p = Path(sys.argv[1])
source = p.read_bytes()
anchor = re.compile(rb"(?m)^([ \t]*)require\(['\"]\.\./src/routes/indexRoute['\"]\)\(app\);[ \t]*$")
if len(list(anchor.finditer(source))) != 1 or b'myworksHwaseongDispatchRoute' in source:
    sys.exit("Preflight stopped: could not identify one Express route insertion point.")
p.write_bytes(anchor.sub(
    lambda match: match[0] + b'\n' + match[1] +
    b'require("../src/routes/myworksHwaseongDispatchRoute")(app, { pool, verify: jwtMiddleware });',
    source,
))
PY
    grep -q 'jwtMiddleware' "$backup/express.original"
    grep -Eq '\{[[:space:]]*pool[[:space:]]*\}' "$backup/express.original"
    cp -p -- "$backup/express.next" "$backup/express.next.js"
    node --check "$backup/express.next.js"
    for asset in "${assets[@]}"; do
      mkdir -p "$backup/staged/$(dirname "$asset")"
      curl -fsS --max-time 15 "$url/$asset" -o "$backup/staged/$asset"
      [[ -s "$backup/staged/$asset" ]]
      if [[ "$asset" == *.js ]]; then node --check "$backup/staged/$asset"; fi
      chmod 644 -- "$backup/staged/$asset"
    done
    trap 'echo "Deployment failed. Restoring original files." >&2; if restore; then echo "Rollback OK."; else echo "Rollback needs administrator attention." >&2; fi; exit 1' ERR
    for asset in "${assets[@]}"; do replace "$backup/staged/$asset" "$asset"; done
    replace "$backup/env.next" .env
    replace "$backup/express.next" "$config"
    sha256sum -- "$config" .env "${assets[@]}" > "$backup/deployed.sha256"
    pm2 restart index >/dev/null
    wait_for_health
    [[ $(status "$origin/myworks-hwaseong-dispatch.html") == 200 ]]
    [[ $(status "$origin/api/myworks-hwaseong-dispatch") == 403 ]]
    trap - ERR
    printf 'DEPLOY OK. Rollback directory: %s\n' "$backup"
    ;;
  rollback)
    backup=${2:-}
    [[ "${backup%/*}" == "$root" && -O "$backup" && ! -L "$backup" && -f "$backup/deployed.sha256" ]]
    [[ "${backup##*/}" =~ ^deploy\.[a-zA-Z0-9]{8}$ ]]
    sha256sum -c --status "$backup/deployed.sha256" ||
      { echo 'Rollback stopped: deployed files have changed.' >&2; exit 1; }
    restore
    echo 'Rollback OK.'
    ;;
  *)
    echo 'Usage: deploy-myworks-hwaseong-dispatch.sh apply LOGIN_ID | rollback BACKUP_DIRECTORY' >&2
    exit 2
    ;;
esac
