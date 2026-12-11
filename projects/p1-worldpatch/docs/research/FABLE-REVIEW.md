# WorldPatch: outside review (Fri 11 Dec, night)

Read-only review of the lens code, the server selection code and public sources. Nothing here was run on the
device or in Preview. Line numbers are from the files as they were around 04:00 and may be off by a few lines,
because another agent was editing them.

"Before 13:00?" means: can it be done and checked without a long device session.

## Top 5 actions

1. **Fix three demo-breaking recovery gaps in `WPController.ts`** (section 3, R1-R3): no listening watchdog,
   a failed re-dream deletes the portal's current dream, and raw error text is shown for 15 s. About 30 lines, Preview-testable.
2. **Fix two selection details on the server** (section 1, B1-B2): the cost is computed before the opacity boost,
   and the soft-mask edge splats are selected at full importance and then faded to 2 %. Both make the real frame
   slower than the predicted 65 ms. Also give the fallback a cheap proxy instead of the old slow method (B3).
3. **Never render two dreams at once** (P2): stagger the swipe and fade neighbours to 0 when you stand in a portal.
   Two dreams predict about 108 ms.
4. **Smooth the three remaining pops** (section 2, T1-T3): photo to dreamed-image texture swap, splat appearing
   at full opacity in one frame, countdown ring popping in and out.
5. **Pick the budget by eye from the bench, and film with object-like dreams** (P1, section 4): a dream that
   changes 20-30 % of the photo is cheaper and sharper than "turn the room into a jungle".

## 1. Performance

### What the cost model says about the budget split

`ms = 21.9 + 1.86 * overdraw + 78.7 * Msplats`. One splat's fixed cost equals a footprint of 0.0042 % of the
screen (about 32 px at 1008x756). So a splat smaller than that is count-dominated.

For the bench job `b3-budget65` (383k splats), the split is roughly 30 ms count + 13 ms overdraw (overdraw about 7).
The greedy selection has moved the cost from overdraw to count: 70 % of the spend is now the per-splat term.

- **Fewer, slightly larger splats can be cheaper.** Estimate from the model: 200k splats grown 1.25x linear gives
  overdraw about 5.7, so 21.9 + 10.6 + 15.7 = 48 ms instead of 65. The old method failed because it grew splats
  by the grid cell size (several times), not because growth is wrong. Worth one offline test in `exp_prune.py`
  (PSNR and holes) before any device time.
- **30 fps is out of reach for a full-frame dream.** 33 ms leaves 11 ms: about 90k splats at overdraw 2. That only
  works when the change mask covers a small part of the photo.
- **The 21.9 ms constant may be a frame cap, not a cost.** The empty scene measured 22.6 ms, which is two 90 Hz
  frames (22.2 ms). If so, a small dream is free up to that step, and the model is too pessimistic at low budgets.
  All six fit points are above 130 ms, so they can't tell. The bench step "NEW 50 ms" will show it: if it measures
  clearly under 50 ms, the intercept is lower.

### Options, ranked

| # | Option | Expected effect | Risk | Effort | Before 13:00? |
|---|---|---|---|---|---|
| P1 | Choose `PERF_BUDGET_MS` from the bench (50 / 65 / 80) | 50 ms = 20 fps, 80 ms = 12 fps | None | 1 line | Yes |
| P2 | One dream rendered at a time (swipe stagger, neighbours to 0) | Removes 108 ms spikes | Low | ~15 lines | Yes, Preview |
| P3 | Server fixes B1-B3 below | Real frame matches the prediction; no silent 4-7 fps fallback | Low | ~15 lines | Yes, offline check |
| P4 | Drop needle splats (max/min scale ratio above ~10) before selection | Less overdraw and fewer streaks at depth edges when you step sideways | Low-medium (holes) | ~5 lines | Only if the offline render looks fine |
| P5 | Scale shrink 0.85 + more splats, or growth 1.25 + fewer splats | Up to -15 ms by the model | Medium (look changes) | Param + bench job | As a bench job only, not as default |
| P6 | Distance-based budget / LOD | None here: the viewer stands at the capture pose inside a 2 m circle | - | - | No |
| P7 | Render only inside the circle | Already done (`splatObj.enabled = vis > 0.01`) | - | - | Done |
| P8 | `GSplat Point Size` override in the shader graph (fixed pixel size) | Could cut overdraw sharply | High: untested, changes the look | Unknown | No |
| P9 | NDK | None for rendering | - | Days | No |

Notes:

- **NDK:** the `specs-ndk` skill scaffolds a C++ module called from TypeScript (CoreJs ABI: `ping()`, `getFrameRGBA()`).
  It is CPU code with no hook into the renderer. It could speed decode or CPU-side processing, not drawing.
- **`GaussianSplattingVisual` typings (LS 5.25):** `asset`, `skipSorting`, and animation playback only. No quality,
  LOD or culling switch. `GaussianSplattingAsset` has `setSplatScales`, so a device-side shrink test is possible,
  but a server parameter is simpler.
- **Snap docs:** no published splat count or performance guidance for SPECS. The guide says a shader graph in
  Gaussian Splatting mode can override Splat Center and GSplat Point Size. Our `Gaussian Splatting.graphShader`
  has that port at 0 (unused).
- **Other headsets:** Meta Spatial SDK says to stay under 150k splats on Quest 3; Vision Pro RealityKit is reported
  to cap at about 200k per component; PlayCanvas names fill rate as the main cost. Our 250-500k is above that range.
- **Literature:** our "importance per predicted ms" is close to RTGS's score (pixels dominated / tiles touched).
  Speedy-Splat uses the same opacity-aware extent as our cost formula (`2 ln(255 a)`). Mini-Splatting samples by
  importance instead of top-k, which avoids holes in low-importance regions; a hybrid (top 70 % + sample the rest)
  is a possible later step. LightGaussian reports quality dropping markedly at about 70 % pruning. Taming 3DGS,
  Compact 3DGS and PUP 3D-GS need training views or fine-tuning and don't apply to a single-image splat.

Sources: docs.lensstudio.com (Gaussian Splatting guide, `GaussianSplattingVisual`, `GaussianSplattingAsset`);
developers.meta.com/horizon/documentation/spatial-sdk/spatial-sdk-splats; developer.apple.com/forums/thread/831663;
developer.playcanvas.com/user-manual/gaussian-splatting/building/performance; arxiv 2412.00578 (Speedy-Splat),
2311.17245 (LightGaussian), 2403.14166 (Mini-Splatting), 2407.00435 (RTGS).

### `budget_select()` / `optimize()` findings (`server/worldpatch_app.py`)

- **B1. Cost is computed before the opacity boost.** `splat_cost_ms` uses the original opacity; the boost
  `a' = 1-(1-a)^2.2` then enlarges the `2 ln(255 a)` extent. For a = 0.1 the footprint grows 22 %, for a = 0.3
  about 4 %. Fix: compute the boosted opacity first and pass it to `splat_cost_ms`. This only matters if the
  renderer really cuts at alpha 1/255; if it draws fixed 3-sigma quads the boost is free and the model's
  opacity term is wrong in the other direction. The 3 % fit can't separate the two.
- **B2. Soft-mask edge splats are selected at full importance.** Importance is rendered with full opacity; after
  selection the soft mask multiplies opacity by 0.02-1. Edge splats then cost a full splat each and show at 2-50 %.
  Fix: multiply `imp` by `mask_weight(...)` before ranking, and drop splats with weight under about 0.05.
- **B3. The fallback is the old slow path.** If `wp-imp` is down, or the budget is under 21.9 ms (`n = 0`), the code
  falls to grid thinning with `max_splats = 600000`. With 600k allowed, almost nothing is thinned: predicted
  130-280 ms, silently. Fix: proxy importance `alpha * footprint_px` in the same greedy loop (SHARP output is close
  to one layer, so occlusion matters little). At minimum, have the lens log `prune_stats.budget_fallback`.
- **B4. In-view test is loose.** `abs(x/z*F) < W` accepts twice the half-width. It is harmless (it over-counts
  cost a little for splats outside the photo) and arguably right, since the viewer turns their head.
- **B5. Greedy by ratio ignores occlusion changes.** Dropping a front splat exposes the ones behind it, whose
  importance was computed as hidden. That is the likely source of the 1-2.6 % holes. A second importance pass on
  the selected set would show it; not needed today.
- **Checked and fine:** splats behind the camera are removed (`z > 0.05`) before selection; the crop shift
  (`x += z*ox/f`) and `intrinsics(ed, f)` agree; the five view matrices in `imp_service.py` are world-to-camera
  with the right sign; the cost is a screen fraction, so the edit's resolution doesn't matter.
- **Two dreams visible:** the budget is per dream. Two in view predict 21.9 + 2 x 43 = 108 ms. It happens during a
  swipe (two splats for about 0.5 s, `WPSplatPatches.ts:204-226`) and when a second portal is opened less than
  2.4 m from the first (at 100 cm from a centre the old dream still has vis 0.58).

### P2 concretely

- `WPPortals.ts:325`: after computing `target`, add `if (!dreaming && active && p !== active) target = 0`.
- `WPSplatPatches.ts:145-152` (slide-in): start the incoming patch with `splatObj.enabled = false` and `t0 = now + 0.3`;
  enable it when its time starts. The outgoing one is nearly gone by then.

## 2. Smoothness and transitions

Already smooth: caption fade, listening panel scale in/out, soft head follow for both, portal open, portal
enter/exit fade, splat removal fade, music fades.

| # | Where | What pops | Minimal fix |
|---|---|---|---|
| T1 | `WPDreamFx.ts:682` `setTexture` | The photo cuts to the dreamed image in one frame. The tint fade is disabled (`k = 0 * fade`, line 696). This is the key moment of the trailer. | Keep the new texture pending; dip `baseColor` to 0.35 over 0.15 s, swap, rise back over 0.35 s. Also start a ripple at the centre (`dropX/Y/T`). ~15 lines. |
| T2 | `WPSplatPatches.ts:138-144` (`instant`) | The splat appears at opacity 1 in one frame when the tiles land; the first frame also uploads 380k splats. | Add `fadeT0`; in the settled branch multiply opacity by `min(1, (now - fadeT0) / 0.4)` until done. |
| T3 | `WPDreamFx.ts:394-411`, `562` countdown | `cd.enabled = true/false` with no fade; rigidly head-locked while caption and listening panel trail softly. | Reuse `follow(t, cam, 55, 0, false)`; scale in 0.25 s and out 0.2 s like the listening panel. |
| T4 | `WPPortals.ts:330-331` | Other portals' rings switch off and on in one frame when you enter or leave a circle or start a dream. | Per-portal `shown` value lerped with `dt * 5`, multiplied into the alphas in `animate()`; disable the root only under 0.01. |
| T5 | `WPPortals.ts:282` `remove`, `WPDreamFx.ts:776` `clear` | On a failed dream the new circle and the waiting photo vanish instantly. | Shrink both over 0.3 s, then destroy. Low priority. |
| T6 | `WPController.ts:564` | Music ducks with a 2 s time constant when listening starts, so it is still near full level during the first words (the echo canceller garbles speech over music). | Use rate 6 while `phase === Listening`. One line. |
| T7 | `WPController.ts:654` `endTutorial` | After the intro nothing is on screen. | Not a pop. A 4 s caption "Say 'I dream of ...'" would help, if the lead counts that as existing text. |

Swipe: the cross-slide itself is smooth in code, but both splats render together (see P2). At 9 fps the slide will
look like a stutter on the device.

### Per-frame allocations

None of these is close to the splat cost (65 ms per frame). Fix only if touching the code anyway.

- `WPDreamFx.ts:194-207` `follow`: 6-7 temporary `vec3`/`quat` per HUD element per frame.
- `WPDreamFx.ts:562` `placeCountdown`: 2 per frame.
- `WPPortals.ts:150-155`: two `quat.fromEulerAngles` and two `setAlpha` per portal per frame for arc sprites that
  are disabled. Wrap in `if (this.arcs1.so.enabled)`.
- `WPPortals.ts:357`: `sub()` per pinching hand per frame.
- `WPDreamFx.ts:1048` `senseTouch`: a `tips` array per hand plus an inverted matrix per frame while waiting.
- `WPIntro.ts:792-826`: about 12 `quat.fromEulerAngles` per frame during the intro.
- Each portal has 16 spark sprites with their own material: 19 draw calls per visible portal, 57 with three
  portals in view. Halving `SPARKS` for portals you aren't standing in is cheap.
- Known and larger: the tile fly rewrites 10k vertices per frame (about 26 ms on device by the earlier 9x rule)
  on top of the new splat during the 0.9 s shrink.

## 3. Robustness for the judges

| # | Failure | What happens now | Fix |
|---|---|---|---|
| R1 | Network drops after the wake phrase | `phase` stays `Listening` forever: panel stays, all dreams stay hidden (`hideAllSplats`). `liveWakeT` is only logged. | In the update loop: `if (LIVE_MODE && phase === Listening && getTime() - liveWakeT > 12) liveTryAgain()`. |
| R2 | A re-dream inside a portal fails (402, timeout, 422) | `beginDream` (line 981) removes the portal's current dream; `fail()` doesn't bring it back. With one design, swipe does nothing: the dream is gone. | In `fail()` (both branches), before clearing `flowPortal`: if it has designs, a photo and no patch, re-add `designs[current]` with a fade (`slideFrom = 1`). |
| R3 | Any script exception | `showErr` shows "⚠ fx: TypeError ..." head-locked for 15 s (line 1409). | Print only, or show for 3 s behind a debug flag. |
| R4 | OpenRouter 402 (key limit) | Falls back to Qwen, which isn't loaded, then shows "Dream failed: Server error 5xx: ..." with raw text. | Map 402/502/503 to one calm line ("The dream machine is resting. Try again in a moment."). Raise the key limit first (MORNING checklist step 0). |
| R5 | Server or tunnel down | Live chunks fail silently; saying "I dream of" does nothing. | When `liveErrors` reaches 5, show "No connection to the dream server" once every 20 s. |
| R6 | Wrong help text in live mode | Lines 957 and 1682 say "hold the watch and try again"; there is no watch in live mode. | Use the `liveTryAgain` wording when `LIVE_MODE`. |
| R7 | Long sessions | `MAX_DESIGNS = 5` decoded assets per portal, portals unlimited. At 380k splats each that is a lot of memory. | Set 3 for the demo; say "full restart" between judges. |
| R8 | User walks during the 5 s countdown | The circle is placed where the dream was spoken (line 978), the splat where the photo was taken. | When the first photo is stored, move the portal centre to the capture position. Low priority: the hint says hold still. |
| R9 | ASR mishears | Handled: Whisper re-decode, "I didn't catch that", cancel after 7 s. | - |

Operational, no code: one client at a time (a Preview with live ASR open while filming caused 502s before);
don't restart the server while someone is on the device; check `GET /health` and the OpenRouter key's
`limit_remaining` before the judges arrive; keep `BENCH_MODE = false`.

## 4. Polish ideas for the trailer (no new features)

- **Dream choice:** object-like prompts ("a fountain", "a cherry tree in bloom") change a small part of the photo.
  The server crops to it, so the object gets all of SHARP's splats and the budget goes further.
- **Camera moves:** at 15 fps, slow pans and a slow step out of and into the circle read best. Fast head turns
  will show judder.
- **Texture swap (T1) and splat fade-in (T2)** are the two moments every viewer will see.
- **Needle-splat prune (P4):** the stretched streaks at depth edges are the most visible single-image artefact
  when stepping sideways.
- **Dark, plain background** behind the dream: additive display, so the dream looks more solid.
- **One portal in shot** for the hero take: fewer draw calls and no second dream nearby.

## What still needs the device

- Bench v3 numbers (does NEW 65 measure about 65 ms; is the intercept a 45 fps step).
- Whether the opacity boost shows a harder "cut-out" edge.
- Swipe and tile-landing frame times after P2 and T2.
