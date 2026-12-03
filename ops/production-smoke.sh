#!/usr/bin/env bash
set -euo pipefail
umask 077

file=/home/ubuntu/sens-work-app/front/index.html
baseline=aea990f0802a2a820b7592e5290aa05053e3d9b1281b89fdbf5b7c2e55764eea
test -f "$file" && test ! -L "$file"
stage=$(mktemp "$(dirname "$file")/.sworks-smoke.XXXXXXXX")
trap 'rm -f -- "$stage"' EXIT

check_hash() {
  printf '%s  %s\n' "$1" "$2" | sha256sum -c -
}
fetch_home() {
  curl -fsS --max-time 10 -H 'Host: 13.125.122.202' -H 'Accept-Encoding: identity' http://127.0.0.1/ -o "$1"
}

case "${1:-}" in
  apply)
    check_hash "$baseline" "$file"
    backup=$(mktemp -d /var/backups/sworks-smoke.XXXXXXXX)
    cp -a -- "$file" "$backup/index.html"
    check_hash "$baseline" "$backup/index.html"
    cp -a -- "$backup/index.html" "$stage"
    python3 - "$stage" <<'PY'
from pathlib import Path
import sys

path = Path(sys.argv[1])
html = path.read_bytes()
title = b"<title>S-WORKS</title>"
marker = b'<meta name="sworks-deploy-smoke" content="minho-handover-v1">'
if html.count(title) != 1 or b"sworks-deploy-smoke" in html:
    sys.exit("Unexpected HTML. No change applied.")
path.write_bytes(html.replace(title, title + b"\n  " + marker, 1))
PY
    sha256sum < "$stage" | awk '{print $1}' > "$backup/applied.sha256"
    check_hash "$baseline" "$file"
    mv -T -- "$stage" "$file"
    if ! fetch_home "$backup/served.html" || ! cmp -s -- "$file" "$backup/served.html"; then
      cp -a -- "$backup/index.html" "$stage"
      mv -T -- "$stage" "$file"
      echo 'Local HTTP check failed. Original restored.'
      exit 1
    fi
    printf 'Smoke check OK. Rollback directory: %s\n' "$backup"
    ;;
  rollback)
    backup=${2:-}
    [[ "$backup" =~ ^/var/backups/sworks-smoke\.[A-Za-z0-9]{8}$ && -d "$backup" && ! -L "$backup" ]]
    check_hash "$baseline" "$backup/index.html"
    check_hash "$(cat "$backup/applied.sha256")" "$file"
    cp -a -- "$backup/index.html" "$stage"
    mv -T -- "$stage" "$file"
    check_hash "$baseline" "$file"
    fetch_home "$backup/restored.html"
    check_hash "$baseline" "$backup/restored.html"
    echo 'Rollback OK.'
    ;;
  *)
    echo 'Usage: production-smoke.sh apply | rollback BACKUP_DIRECTORY' >&2
    exit 2
    ;;
esac
