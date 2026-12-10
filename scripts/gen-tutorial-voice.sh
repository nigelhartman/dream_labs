#!/bin/bash
# Generates the Dream Labs tutorial voice -> projects/p1-worldpatch/Assets/GeneratedSFX/tutorial_intro.wav
# Uses ElevenLabs if .secrets/elevenlabs.env has ELEVENLABS_API_KEY, otherwise the macOS voice (placeholder).
set -e
cd "$(dirname "$0")/.."
OUT=projects/p1-worldpatch/Assets/GeneratedSFX/tutorial_intro.wav
TEXT="Welcome to Dream Labs. Look at any place around you and say: I dream of, and then your dream. For example: I dream of a summer garden. When you stop talking, hold still for five seconds while I take a photo. Then your dream appears around you. Step out of the glowing circle to leave it, and step back in to return. Pinch and drag to flip through your dreams."
TMP=$(mktemp -d)
[ -f .secrets/elevenlabs.env ] && . .secrets/elevenlabs.env
if [ -n "$ELEVENLABS_API_KEY" ]; then
  VOICE=${ELEVENLABS_VOICE_ID:-21m00Tcm4TlvDq8ikWAM}
  BODY=$(python3 -c 'import json,sys; print(json.dumps({"text": sys.argv[1], "model_id": "eleven_multilingual_v2", "voice_settings": {"stability": 0.45, "similarity_boost": 0.8, "style": 0.3}}))' "$TEXT")
  code=$(curl -sS -o "$TMP/v.mp3" -w "%{http_code}" -X POST "https://api.elevenlabs.io/v1/text-to-speech/$VOICE?output_format=mp3_44100_128" \
    -H "xi-api-key: $ELEVENLABS_API_KEY" -H "Content-Type: application/json" -d "$BODY")
  [ "$code" = "200" ] || { echo "ElevenLabs HTTP $code: $(head -c 300 "$TMP/v.mp3")"; exit 1; }
  afconvert -f WAVE -d LEI16@44100 -c 1 "$TMP/v.mp3" "$OUT"
  echo "ElevenLabs voice -> $OUT"
else
  say -v Samantha -r 175 -o "$TMP/v.aiff" "$TEXT"
  afconvert -f WAVE -d LEI16@44100 -c 1 "$TMP/v.aiff" "$OUT"
  echo "placeholder macOS voice -> $OUT (put ELEVENLABS_API_KEY in .secrets/elevenlabs.env and re-run)"
fi
rm -rf "$TMP"
