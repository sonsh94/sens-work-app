#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

project=/home/ubuntu/sens-work-app
root="$HOME/sworks-dispatch-backups"
route=back/src/routes/myworksHwaseongDispatchRoute.js
previous=25b5a9e582f417cbfde9dbe49bd595241aeeb1a0
release=5ccfb65c783c95a499c3a7c898093bb898ba9a79
settings=.env
raw=https://raw.githubusercontent.com/sonsh94/sens-work-app
origin=http://127.0.0.1:3001

[[ $(id -un) == ubuntu ]]
cd "$project"
[[ -d "$root" && ! -L "$root" && -O "$root" && $(stat -c %a -- "$root") == 700 ]]
exec 9>"$root/deploy.lock"
flock -n 9
pid=$(pm2 pid index)
[[ "$pid" =~ ^[1-9][0-9]*$ && $(readlink -f "/proc/$pid/cwd") == "$project" ]]
for target in "$route" "$settings"; do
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
    replace "$backup/env.before" "$settings" && restart_and_check
}

case "${1:-}" in
  apply)
    healthy || { echo 'Preflight stopped: existing health check failed.' >&2; exit 1; }
    shift
    [[ $# == 4 ]]
    backup=$(mktemp -d "$root/applicant-viewers.XXXXXXXX")
    curl -fsS --max-time 15 "$raw/$previous/$route" -o "$backup/expected.js"
    cmp -s -- "$route" "$backup/expected.js" ||
      { echo 'Preflight stopped: production route differs from the expected release.' >&2; exit 1; }
    cp -p -- "$route" "$backup/before.js"
    curl -fsS --max-time 15 "$raw/$release/$route" -o "$backup/after.js"
    chmod --reference="$route" "$backup/after.js"
    node --check "$backup/after.js"
    cp -p -- "$settings" "$backup/env.before"
    cp -p -- "$settings" "$backup/env.after"
    if grep -Eq '^[[:space:]]*(export[[:space:]]+)?SWORKS_HWASEONG_APPLICANT_VIEWER_IDS[[:space:]]*=' "$settings"; then
      echo 'Preflight stopped: applicant viewers have already been configured.' >&2
      exit 1
    fi
    if ! timeout 15 node - "$backup/viewer.ids" "$@" > "$backup/account-check.log" 2>&1 <<'JS'
const { createRequire } = require('node:module');
const { resolve } = require('node:path');
const { writeFileSync } = require('node:fs');
const requireBackend = createRequire(resolve('back/index.js'));
requireBackend('dotenv').config();
const { pool } = requireBackend('./config/database');
const [output, ...names] = process.argv.slice(2);
(async () => {
  try {
    const [rows] = await pool.query(
      "SELECT CAST(userIdx AS CHAR) AS id, TRIM(nickname) AS name, \`group\` AS team, site FROM Users WHERE status = 'A' AND TRIM(nickname) IN (?)",
      [names],
    );
    const ids = [];
    for (const name of names) {
      const matches = rows.filter(row => row.name === name);
      if (matches.length !== 1) throw new Error(`ACCOUNT_MATCH_COUNT: ${name} (${matches.length})`);
      const { id, team, site } = matches[0];
      if (String(team).trim().toUpperCase() !== 'PEE1' || String(site).trim().toUpperCase() !== 'HS') {
        throw new Error(`ACCOUNT_NOT_PEE1_HS: ${name}`);
      }
      if (!/^[1-9][0-9]{0,19}$/.test(id) || ids.includes(id)) throw new Error('INVALID_ACCOUNT_IDS');
      ids.push(id);
    }
    writeFileSync(output, ids.join(','), { mode: 0o600, flag: 'wx' });
  } finally {
    await pool.end();
  }
})().catch(error => {
  console.error(error.code || error.message);
  process.exitCode = 1;
});
JS
    then
      echo 'Preflight stopped: could not confirm all four accounts.' >&2
      grep -E '^(ACCOUNT_MATCH_COUNT|ACCOUNT_NOT_PEE1_HS):|^ER_[A-Z0-9_]+$' "$backup/account-check.log" >&2 || true
      exit 1
    fi
    printf '\nSWORKS_HWASEONG_APPLICANT_VIEWER_IDS=%s\n' "$(cat "$backup/viewer.ids")" >> "$backup/env.after"
    cmp -s -- "$route" "$backup/before.js"
    cmp -s -- "$settings" "$backup/env.before"
    if ! replace "$backup/env.after" "$settings" ||
       ! replace "$backup/after.js" "$route" || ! restart_and_check; then
      echo 'Deployment failed. Restoring original files.' >&2
      if restore; then echo 'Rollback OK.'; else echo 'Rollback needs administrator attention.' >&2; fi
      exit 1
    fi
    printf 'APPLICANT VIEWERS DEPLOY OK. Rollback directory: %s\n' "$backup"
    ;;
  rollback)
    backup=${2:-}
    [[ "${backup%/*}" == "$root" && "${backup##*/}" =~ ^applicant-viewers\.[A-Za-z0-9]{8}$ && -O "$backup" && ! -L "$backup" ]]
    cmp -s -- "$route" "$backup/after.js"
    cmp -s -- "$settings" "$backup/env.after"
    restore
    echo 'Rollback OK.'
    ;;
  *)
    echo 'Usage: deploy-wish-job-applicant-viewers.sh apply | rollback BACKUP_DIRECTORY' >&2
    exit 2
    ;;
esac
