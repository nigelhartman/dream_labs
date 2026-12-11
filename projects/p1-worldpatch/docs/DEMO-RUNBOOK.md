# Table demo runbook (People's Choice 13:45-16:45, judges at the tables 15:15)

## Before visitors arrive (5 min)
1. `projects/p1-worldpatch/tools/health.sh` → tunnel HTTP 200, dream server READY, `wp-imp` up, OpenRouter > $2.
2. Glasses charged, lens pushed (`BENCH_MODE = false`!), music on.
3. Pre-make **one circle** 3-4 m from the table (e.g. "I dream of a beach with palm trees and turquoise water")
   so every visitor can walk into someone else's dream.
4. Quiet-ish spot: the mic is suppressed while the lens plays loud audio; the music ducks automatically when you talk.

## Per visitor (~2 min)
1. Put the glasses on them. Intro plays (40 s). Short on time → they **pinch and hold 2 s** to skip.
2. Tell them: "Look at a spot and say: *I dream of …*". Tested indoor prompts (venue photo, `docs/pitch/prompt_test_indoor.jpg`):
   best **"an aquarium with colourful fish"** (tank appears on the real table) and **"this room as a Japanese tea house"**
   (whole room transforms); "a flower garden with a fountain" works; "a cozy forest cabin" replaces the room with an outdoor scene.
3. While it forms (~20 s): "touch the photo, it's like water".
4. After the reveal: "step out of the circle … and back in". Then "pinch and swipe" (if 2+ dreams in the circle).
5. "Now walk over to that circle: that's someone else's dream."
6. Take the glasses back, say **"restart"** (intro again, dreams stay) for the next visitor.

Between judge groups or when it gets crowded/slow: **"full restart"** (clears all circles; frees memory).

## Voice commands
| Say | Effect |
|---|---|
| "I dream of …" | new dream (inside a circle: another design for that spot) |
| "restart" | intro again, keeps dreams |
| "full restart" | intro again, removes all dreams and circles |
| "music off / on / louder / quieter" | background music |
| pinch + hold 2 s (during intro) | skip intro |

## If something goes wrong
| Symptom | Fix |
|---|---|
| Caption "I didn't catch that" | wait until the music is quiet, speak louder, start with "I dream of" |
| Caption "the connection dropped" | glasses Wi-Fi; run `tools/health.sh`; try again |
| Caption "the dream server is out of credits" | OpenRouter key limit / balance (openrouter.ai → Keys) |
| Stuck "listening" | auto-recovers after 10 s of silence |
| Laggy | "full restart" (too many dreams stored); fewer people in view doesn't matter, dream size does |
| Lens frozen | close and reopen the lens from the Lens Explorer / push again |

Cost: ~$0.045 per dream → $13 ≈ 290 dreams.
