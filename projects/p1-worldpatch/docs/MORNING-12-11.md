# Morning briefing, Fri 11 Dec (written overnight by Claude)

Alarm: gongs at 08:30 and 08:45 (`~/Alarm/alarm.sh`). Rollback points: git tags `good-v3.11` (last evening's build),
`pre-polish-0330` (before the HUD polish). Server backups on the gpu host: `app/worldpatch_app.py.bak-prebudget`,
`.bak-premodel`.

## Decisions for you (each is one constant, default = safe)

| # | Decision | Where | Default now | Effect if you switch |
|---|---|---|---|---|
| 1 | **Splat budget** | `PERF_BUDGET_MS` in WPController.ts | 65 (new method, ~15 fps predicted) | 50 = smoother, a bit sparser; 80 = sharper, ~12 fps. 0 = old method (3-5 fps) |
| 2 | **Image model** | `EDIT_MODEL` in WPController.ts | "" = gemini-2.5-flash-image (yesterday's) | `"google/gemini-nano-banana-3"`: whole dream ready in **13 s instead of ~28 s**, more complete + realistic scene swaps, small edits keep the rest just as well. Same price range. Untested on the glasses. |
| 3 | Benchmark run | `BENCH_MODE` in WPController.ts | false | true = 60 s on-device measurement of old vs new method. Set back to false before filming. |
| 4 | Pitch story | `docs/pitch/` (v2 by Fable, see below) | – | pick the angle you like and go |

My recommendation: switch #2 to nano-banana-3 and keep #1 at 65. Test both in one push (section 3). If anything looks
wrong, set them back: both are single-line changes.

## What changed overnight (all committed + pushed)
1. **Splat performance (server, live).** Root cause of the low fps found with the 02:15 device benchmark: frame time
   ≈ 22 ms + 1.9 ms × overdraw + 79 ms per million splats. The old thinning *enlarged* splats to close gaps → 130-200x
   overdraw → 3-5 fps. Sorting had no effect. New `perf_budget_ms` mode picks the splats that contribute most to the
   picture per millisecond, up to the budget, then slightly raises their opacity to close see-through holes.
   Garden dream: predicted 286 ms → 65 ms with twice the splats; renders look sharper than before
   (`docs/perf/viz_garden.jpg`, rows: full / old / new). Helper service `wp-imp` on the gpu host; if it's down the
   server falls back to the old method automatically.
2. **Image models.** OpenRouter key works again (your $20 limit). A/B of 4 models cost $0.22:
   `knowledge/IMAGE-EDIT-MODELS.md`. Account balance ~$13.90 (≈ 300 dreams).
3. **Smoother HUD.** Captions fade in/out and follow your head softly instead of being welded to it; the listening panel
   closes with a short shrink instead of vanishing. Duplicate skip hint removed.
4. **Intro detail.** Windows and doors on all houses, street trees, park benches and lanterns. Same style.
5. **Marketing.** `docs/pitch/`: pitch script, trailer + shot list, Devpost draft, deck
   (https://claude.ai/artifact/F4LZ1q7iWARvuqYmTFS5ZN). A second pass with the "connection" story is in progress.

## Device test (one push, glasses on, ~5 min)
1. Speak 2 dreams. Smoother than yesterday? Holes or a ragged edge? Wait time with nano-banana-3?
2. Step in/out of a circle, swipe once. Caption fade looks calm?
3. Report: fps feeling (good / ok / laggy) → adjust `PERF_BUDGET_MS`.

## Then: film (docs/pitch/TRAILER.md) → cut → Devpost by 12:30.
