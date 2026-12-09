#!/usr/bin/env bash
# Create projects/<name> from projects/_template. Usage: scripts/new-project.sh p2-portal
set -euo pipefail
cd "$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
n="${1:?name like p2-portal}"
[ -d projects/_template ] || { echo "No projects/_template yet. Create a SPECS Base Template in Lens Studio and Save As projects/$n" >&2; exit 1; }
[ -e "projects/$n" ] && { echo "projects/$n exists" >&2; exit 1; }
rsync -a --exclude Cache --exclude .mcp.json --exclude .codex --exclude .cursor --exclude .vscode --exclude .claude/settings.local.json --exclude ls-live-instance.json --exclude "*.lock" --exclude PluginsUserPreferences --exclude Workspaces --exclude Support projects/_template/ "projects/$n/"
for f in "projects/$n"/*.esproj; do [ -e "$f" ] && mv "$f" "projects/$n/$n.esproj"; done
echo "Created projects/$n. Open projects/$n/$n.esproj in Lens Studio, start the MCP server, then run codex/claude inside projects/$n."
git add "projects/$n" && git commit -qm "$n: create from template" && echo committed
