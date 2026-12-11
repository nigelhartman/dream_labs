#!/bin/bash
# One-shot demo health check: tunnel + server models, splat-budget helper, OpenRouter key balance. Never prints keys.
cd "$(dirname "$0")/.."
URL=$(grep -o 'WORLDPATCH_URL *= *"[^"]*"' Assets/Scripts/Secrets.ts | sed 's/.*"\(.*\)"/\1/')
KEY=$(grep -o 'WORLDPATCH_KEY *= *"[^"]*"' Assets/Scripts/Secrets.ts | sed 's/.*"\(.*\)"/\1/')
echo "== tunnel (what the glasses use)"
curl -s -m 10 -o /dev/null -w "  HTTP %{http_code} in %{time_total}s\n" -H "X-API-Key: $KEY" "$URL/health" || echo "  UNREACHABLE"
echo "== gpu host containers + OpenRouter key"
ssh -o ConnectTimeout=8 gpu 'curl -s -m 5 localhost:8189/health | python3 -c "import sys,json;j=json.load(sys.stdin);ok=j.get(\"sharp_loaded\") and j.get(\"live_asr_loaded\");print(\"  dream server:\", \"READY\" if ok else \"NOT READY\", \"busy\" if j.get(\"busy\") else \"idle\")"; docker ps --format "  {{.Names}}: {{.Status}}" | grep -E "specs-worldpatch|wp-imp"; docker exec specs-worldpatch python3 -c "
import os,requests
k=os.environ.get(\"OPENROUTER_API_KEY\",\"\")
d=requests.get(\"https://openrouter.ai/api/v1/key\",headers={\"Authorization\":\"Bearer \"+k},timeout=15).json().get(\"data\",{})
c=requests.get(\"https://openrouter.ai/api/v1/credits\",headers={\"Authorization\":\"Bearer \"+k},timeout=15).json().get(\"data\",{})
left=min(d.get(\"limit_remaining\") or 1e9, c[\"total_credits\"]-c[\"total_usage\"])
print(\"  OpenRouter left: $%.2f (~%d dreams)\" % (left, left/0.045), \"LOW!\" if left < 2 else \"\")
"' 2>/dev/null || echo "  ssh gpu failed"
