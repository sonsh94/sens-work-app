#!/usr/bin/env bash
set -euo pipefail
umask 077

project=/home/ubuntu/sens-work-app
if [[ $# != 1 ]]; then
  echo "Usage: $0 PRIVATE_BACKUP_DIRECTORY" >&2
  exit 2
fi
backup_root=$(realpath -e -- "$1")
case "$backup_root" in
  "$project"|"$project"/*) echo "Backup directory must be outside the app" >&2; exit 2 ;;
esac
if [[ ! -d "$backup_root" || ! -O "$backup_root" || $(stat -c '%a' "$backup_root") != 700 ]]; then
  echo "Use an existing directory owned by this account with mode 0700" >&2
  exit 2
fi
if [[ ! -d "$project/.git" || -L "$project" || -L "$project/.git" ]]; then
  echo "Expected a regular checkout with its own .git directory" >&2
  exit 2
fi

export GIT_OPTIONAL_LOCKS=0
snapshot=$(mktemp -d "$backup_root/sens-work-app.XXXXXXXX")
printf 'Private snapshot directory: %s\n' "$snapshot"
git -C "$project" rev-parse HEAD > "$snapshot/production-head"
git -C "$project" status --porcelain=v1 -z --untracked-files=all --ignored=matching > "$snapshot/worktree-status.z"
git -C "$project" diff --numstat -z HEAD -- > "$snapshot/worktree-diff.z"
tar -C "$(dirname "$project")" -czf "$snapshot/app.tar.gz" -- "$(basename "$project")"
tar -tzf "$snapshot/app.tar.gz" > "$snapshot/archive-members"
(cd "$snapshot" && sha256sum app.tar.gz > app.tar.gz.sha256 && sha256sum -c app.tar.gz.sha256)
touch "$snapshot/archive-verified"

git init --bare -q "$snapshot/compare.git"
git --git-dir="$snapshot/compare.git" fetch -q --no-tags "$project" "$(cat "$snapshot/production-head"):refs/heads/production"
git --git-dir="$snapshot/compare.git" fetch -q --no-tags https://github.com/sonsh94/sens-work-app.git refs/heads/main:refs/heads/github-main
git --git-dir="$snapshot/compare.git" rev-parse refs/heads/github-main > "$snapshot/github-main"
git --git-dir="$snapshot/compare.git" diff --name-status -z refs/heads/github-main refs/heads/production > "$snapshot/committed-diff.z"
git --git-dir="$snapshot/compare.git" rev-list --left-right --count refs/heads/github-main...refs/heads/production > "$snapshot/commit-counts"
touch "$snapshot/comparison-complete"
