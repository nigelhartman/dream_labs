#!/usr/bin/env bash
# Commit one project (+ shared knowledge) without touching other agents' work.
# Usage: scripts/checkpoint.sh <project-folder-name> "message"
set -euo pipefail
cd "$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
p="${1:?project name, e.g. p1-foo}"; msg="${2:?commit message}"
[ -d "projects/$p" ] || { echo "no such project: projects/$p" >&2; exit 1; }
paths=("projects/$p" knowledge)
# retry if another agent holds the index lock
for i in 1 2 3 4 5; do
  if git add -- "${paths[@]}" 2>/dev/null; then break; fi; sleep 1
done
if git diff --cached --quiet -- "${paths[@]}"; then echo "nothing to commit for $p"; exit 0; fi
git commit -m "$p: $msg" -- "${paths[@]}"
