#!/usr/bin/env bash
# Live lens logs from the SPECS over adb. The Mac must be on the hotspot (scripts/wifi.sh hotspot).
# Usage: scripts/specs-logs.sh [ip:port] [extra specs-logs args...]   e.g. scripts/specs-logs.sh <glasses-ip>:7777 --follow  (default: SPECS_ADDR in .secrets/specs.env)
export ADB_SERVER_SOCKET=${ADB_SERVER_SOCKET:-tcp:localhost:5038}   # port 5037 is held by a stale adb from another macOS user
ADB=${ADB:-$HOME/Library/Android/sdk/platform-tools/adb}
[ -f "$(dirname "$0")/../.secrets/specs.env" ] && . "$(dirname "$0")/../.secrets/specs.env"
T=${1:-${SPECS_ADDR:?set SPECS_ADDR in .secrets/specs.env or pass ip:port}}; shift || true
$ADB connect "$T" >/dev/null
$ADB -s "$T" shell specs --no-pager logs --source app --lines 100 "$@"
