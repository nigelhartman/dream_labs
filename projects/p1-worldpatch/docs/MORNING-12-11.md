# Morning briefing, Fri 11 Dec (Claude, overnight)

Gong alarm 08:30 + 08:45 (`~/Alarm/alarm.sh`; it unmutes the Mac only then). Mac stays awake until 09:00.
Rollback points: git tags `good-v3.11` (last evening's build), `pre-polish-0330`. Server backups on gpu host
`app/worldpatch_app.py.bak-*` (prebudget, premodel, prefable).

## 1. Decisions for you (all one-line constants in `Assets/Scripts/WPController.ts`; defaults are safe)

| # | Decision | Default now | Options and effect | My pick |
|---|---|---|---|---|
| 1 | `EDIT_MODEL` (image model) | `""` = gemini-2.5-flash-image (yesterday's) | `"google/gemini-nano-banana-3"`: edit 5-6 s instead of 8-9 s, great for full indoor scene swaps, BUT outdoors it tends to replace the whole place (beach test: unrelated daytime beach), while 2.5 keeps the street recognisable (see `docs/pitch/prompt_test_grid.jpg`). | **keep 2.5** for filming (place-aware = our story) |
| 2 | `PERF_BUDGET_MS` (splat budget) | 65 (~15 fps predicted) | 50 = smoother, ~245k splats, a bit softer · 80 = sharper, ~520k splats, ~12 fps · 0 = old method (3-5 fps) | 65, adjust after the device test |
| 3 | `BENCH_MODE` | false | true = 60 s on-device measurement (old vs 50/65/80 ms). Confirms the model. Set back to false before filming. | optional, only if time |
| 4 | Pitch story | v2 "Look up. Dream out loud." | `docs/pitch/ANGLES.md` has 10 angles; v2 picks people↔place + people↔people + eyes/voice/body (no phone) + ethics | go with v2 |
| 5 | Claims to confirm before submitting | – | "SPECS have their own mobile data / no phone needed" (ask a Snap mentor, then strengthen the text); "passing the glasses is half the fun" (slide 3) and the bystander line in DEVPOST (keep only if true); Responsible-design section (photos stored on server, no deletion policy) | – |

Prompt tips from the test: flower park and cherry blossoms look great; say "fresh white snow" (plain "snow" came out sand-like).

## 2. What I found
- **Why dreams lagged and had holes.** On-device benchmark (02:15): frame time ≈ 22 ms + 1.9 ms × overdraw + 79 ms per million splats
  (6 points, ~3 % fit). The old server thinning *enlarged* splats to close gaps → 130-200× overdraw → 3-5 fps. Fewer splats were
  slower than more. Sorting (`skipSorting`) has no effect. NDK can't help: it is CPU-only, no hook into splat rendering.
  1M splats can't run smoothly with the built-in renderer (79 ms for the count alone).
- **Fix (live on the server):** pick the splats that add the most to the picture per device-millisecond, up to the budget, then
  raise opacity slightly to close see-through holes. Garden: 286 ms → 65 ms with twice the splats, sharper
  (`docs/perf/viz_garden.jpg`: rows full / old / new). Predicted cost now equals the written file exactly. If the helper
  container `wp-imp` is down, a fallback gives old-method quality at 1/4 of the frame time.
- **Tested, no gain:** pruning "needle" splats (SHARP makes none), growing splats (worse on all 3 scenes).
- **Image models:** A/B of 4 Gemini models ($0.22): `knowledge/IMAGE-EDIT-MODELS.md`. OpenRouter: ~$13.80 left (~300 dreams).

## 3. What changed in the lens (all committed + pushed, checked in Preview incl. a full auto-test dream)
- Captions fade in/out and follow your head softly; listening panel closes with a short shrink; countdown pops in.
- Photo → dream image: soft dip-and-rise instead of a one-frame cut. Splat fades in under the shrinking tiles.
- Other portals' outlines fade instead of popping; only one dream is ever visible (2 at once doubles frame cost).
- Music ducks fast when you start speaking (cleaner mic).
- Robustness: listening watchdog (network drop no longer leaves you stuck), a failed re-dream brings the old dream back,
  friendly error captions (no raw errors, no "hold the watch").
- Swipe: the new dream starts 0.25 s after the old one leaves (two dreams at once doubles frame time).
- Splat selection now also considers viewpoints up to 50 cm away: fewer holes when walking inside the circle.
- Memory: max 8 stored dreams across all circles (dreams are 2× bigger now). Use "full restart" between judge groups.
- Intro: windows/doors on all houses, street trees, benches + lanterns; duplicate skip hint removed.

## 4. Device test (one push, glasses on, ~5 min)
1. (If you switched #1) Say 2 dreams: a full swap ("I dream of a beach with palm trees") and a small one ("…a red bicycle here").
2. Smooth enough? Holes or a cut-out edge? Wait time? → adjust `PERF_BUDGET_MS`.
3. Step in/out of a circle, walk around inside it (holes?), swipe once (smooth?), make a 2nd circle 3 m away and walk between them.
4. Watch the captions and the photo → dream moment: calm, no flashes?

## 5. Table demo (judges 15:15, People's Choice 13:45)
- `docs/DEMO-RUNBOOK.md`: per-visitor flow, voice commands, tested prompts, what to do when something fails.
- `tools/health.sh`: one command checks tunnel, dream server, splat helper and OpenRouter balance.

## 6. Film + submit (details `docs/pitch/TRAILER.md`)
- Shot list in 4 blocks (phone-only cold open "same place, different screens" → device POV → passing the glasses → heads-up ending).
- Fallback: `docs/pitch/footage/dream_labs_preview_trailer.mp4` (58 s cut from Lens Studio Preview captures, title + end card,
  lens music) plus raw `preview_intro.mp4` / `preview_dream.mp4` for CapCut. Rebuild with `build_preview_trailer.sh`.
- Devpost cover image: `docs/pitch/footage/devpost_cover.jpg` (Preview frames; swap in a device frame if you get one).
- Deck: https://claude.ai/artifact/F4LZ1q7iWARvuqYmTFS5ZN (checked visually, no overflow; fill MaryAnn art, footage still, ask).
- Devpost text: `docs/pitch/DEVPOST.md`. Upload video by ~12:15, submit by 12:30.
