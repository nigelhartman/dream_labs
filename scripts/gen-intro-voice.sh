#!/bin/bash
# Generates the 3D intro voice -> projects/p1-worldpatch/Assets/Intro/intro_voice.wav
# and prints beat times (seconds) for WPIntro.ts. Needs ELEVENLABS_API_KEY in .secrets/elevenlabs.env.
set -e
cd "$(dirname "$0")/.."
. .secrets/elevenlabs.env
[ -n "$ELEVENLABS_API_KEY" ] || { echo "no ELEVENLABS_API_KEY in .secrets/elevenlabs.env"; exit 1; }
export ELEVENLABS_API_KEY ELEVENLABS_VOICE_ID
OUT=projects/p1-worldpatch/Assets/Intro/intro_voice.wav
TMP=$(mktemp -d)
python3 - "$TMP" <<'PY'
import base64, json, os, sys, urllib.request
tmp = sys.argv[1]
text = ("Welcome to Dream Labs. ... Here, you can remix the reality around you. "
        "Look at any place, and simply say: I dream of... "
        "For example: I dream of a flower park in front of this building. "
        "And your dream appears, right where you are. "
        "Pinch and swipe, to flip through different versions. "
        "Step out of your circle to leave your dream, "
        "and walk into other circles, to visit other people's dreams. ... "
        "Now, it's your turn. Say: I dream of, and tell me how you would change this place. "
        "Then look up for the photo, and watch reality change.")
voice = os.environ.get("ELEVENLABS_VOICE_ID") or "21m00Tcm4TlvDq8ikWAM"
req = urllib.request.Request(
    f"https://api.elevenlabs.io/v1/text-to-speech/{voice}/with-timestamps?output_format=mp3_44100_128",
    data=json.dumps({"text": text, "model_id": "eleven_multilingual_v2",
                     "voice_settings": {"stability": 0.45, "similarity_boost": 0.8, "style": 0.3}}).encode(),
    headers={"xi-api-key": os.environ["ELEVENLABS_API_KEY"], "Content-Type": "application/json"})
j = json.load(urllib.request.urlopen(req, timeout=120))
open(os.path.join(tmp, "v.mp3"), "wb").write(base64.b64decode(j["audio_base64"]))
al = j["alignment"]; chars = "".join(al["characters"]); st = al["character_start_times_seconds"]
marks = {"title": "Welcome", "reveal": "Here, you", "walk": "Look at any", "example": "For example",
         "portal": "flower park", "park": "And your dream", "swipe": "Pinch and swipe", "leave": "Step out",
         "visit": "and walk into", "turn": "Now, it", "say": "Say: I dream", "end": None}
beats = {}
for k, m in marks.items():
    beats[k] = round(al["character_end_times_seconds"][-1], 2) if m is None else round(st[chars.index(m)], 2)
print(json.dumps(beats))
PY
afconvert -f WAVE -d LEI16@44100 -c 1 "$TMP/v.mp3" "$OUT"
rm -rf "$TMP"
afinfo "$OUT" | grep -i duration
