#!/usr/bin/env bash
# Switch the Mac's Wi-Fi for device pushes. Usage: scripts/wifi.sh hotspot | event | status
# The SPECS glasses live on the team hotspot. Join it only to push/test, then go back to the event Wi-Fi.
set -euo pipefail
cd "$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
[ -f .secrets/hotspot.env ] && . .secrets/hotspot.env
HOTSPOT_SSID="${HOTSPOT_SSID:-Waffle Vision}"; EVENT_SSID="${EVENT_SSID:-Specs Event}"
IF=$(networksetup -listallhardwareports | awk '/Wi-Fi/{getline; print $2}')
wait_net() { for i in $(seq 1 20); do ipconfig getifaddr "$IF" >/dev/null 2>&1 && curl -s -m 3 -o /dev/null https://www.apple.com && { echo "online: $(ipconfig getifaddr "$IF")"; return 0; }; sleep 1; done; echo "WARNING: no internet yet"; }
case "${1:-status}" in
  hotspot) networksetup -setairportnetwork "$IF" "$HOTSPOT_SSID" ${HOTSPOT_PASSWORD:+"$HOTSPOT_PASSWORD"}; wait_net ;;
  event)   # forget the hotspot so macOS doesn't auto-rejoin it, then power-cycle Wi-Fi so it auto-joins the event network
           networksetup -removepreferredwirelessnetwork "$IF" "$HOTSPOT_SSID" >/dev/null 2>&1 || true
           networksetup -setairportpower "$IF" off; sleep 2; networksetup -setairportpower "$IF" on; sleep 4
           case "$(ipconfig getifaddr "$IF")" in 10.251.*) ;; *) networksetup -setairportnetwork "$IF" "$EVENT_SSID" >/dev/null 2>&1 || true ;; esac
           wait_net ;;
  status)  echo "IP: $(ipconfig getifaddr "$IF" || echo none)"; networksetup -getairportnetwork "$IF" || true ;;
  *) echo "usage: $0 hotspot|event|status"; exit 1 ;;
esac
