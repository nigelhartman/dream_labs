#!/bin/bash
# curl against 127.0.0.1:8188 with the API key read from the running container env (never stored/printed).
T=$(docker inspect specs-3dgen --format "{{range .Config.Env}}{{println .}}{{end}}" | sed -n "s/^API_TOKEN=//p" | head -n 1)
exec curl -s -H "X-API-Key: $T" "$@"
