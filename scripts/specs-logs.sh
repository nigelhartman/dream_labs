#!/usr/bin/env bash
# Live lens logs from the SPECS over adb. The Mac must be on the hotspot (scripts/wifi.sh hotspot).
# Usage: scripts/specs-logs.sh [ip:port] [extra specs-logs args...]   e.g. scripts/specs-logs.sh <glasses-ip>:7777 --follow
export ADB_SERVER_SOCKET=${ADB_SERVER_SOCKET:-tcp:localhost:5038}   # port 5037 is held by a stale adb from another macOS user
ADB=${ADB:-$HOME/Library/Android/sdk/platform-tools/adb}
T=${1:-<glasses-ip>:7777}; shift || true
$ADB connect "$T" >/dev/null
$ADB -s "$T" shell specs --no-pager logs --source app --lines 100 "$@"
