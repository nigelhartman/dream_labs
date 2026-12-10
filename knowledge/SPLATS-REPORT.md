# SPLATS-REPORT: WorldPatch splat lab (run 4, p0-splatlab, LS 5.25.2, 2026-12-10 night)

**TL;DR**
- Gaussian splats can be **downloaded and rendered at runtime** in LS 5.25 with a single native call. Both `.ply` and `.spz` work (the d.ts doesn't mention .spz).
- A 150k-splat patch is **~2 MB as .spz** and decodes in **~10–60 ms** in Preview.
- Anchoring at the capture camera pose works with a fixed transform (rotate 180° about X, ×100). The patch is world-locked with correct parallax.
- Swipe/tap/pinch/auto-cycle with a **GPU dissolve shader** + particle burst + whoosh is built and running in Preview.
- **Not verified: device perf.** Everything here is Preview-only.

Files: `projects/p0-splatlab/Assets/Scripts/SplatLab/*.ts`, `Assets/SplatLab/*`, `scripts/splat_optimize.py`, `scripts/splat_batch.py`,
`recordings/splatlab/*` (plys, spz, sidecar JSON, screenshots).

---

## How to run the demo
1. Start the file server (only needed for the URL path; without it the demo falls back to bundled assets):
   `python3 -m http.server 8765 --bind 127.0.0.1 --directory recordings`
2. Open `projects/p0-splatlab` in LS. Preview = SPECS 27, Interactive, Sunlit Room. The Lens starts by itself:
   - Scene root **`SplatLab`** → `SplatPatch` (anchor + 2 splat visuals SplatA/SplatB created at runtime), `SplatBurst` (particle pool), `SplatDemo` (controller + whoosh AudioComponent).
   - **Demo mode** (`SplatDemo` → SplatSwipeDemo `demoMode` = true, `autoCycleSeconds` = 4) cycles room_jungle → room_cyberpunk → cafe.
   - Manual input: **tap/click** or **Space** = next, **Backspace** = previous, **pinch** right/left = next/prev, **hand swipe** (wrist moves ≥18 cm along camera-right within 0.3 s) = next/prev. Arrow keys do NOT reach the Lens in Interactive Preview (the camera controls swallow them). They are kept for device keyboards.
   - `urls` = paths relative to `baseUrl` (`http://localhost:8765/`). `localFallback` = bundled GaussianSplattingAssets at the same index, used if the download fails (verified with a dead port).

## G1: Optimizer (`scripts/splat_optimize.py`, numpy only, raw binary PLY parser)
```
python3 scripts/splat_optimize.py in.ply out.ply --max-splats 150000 --max-depth 20 --min-opacity 0.05 --spz [--mode merge|topk] [--rank screen|volume|area] [--to-ls]
python3 scripts/splat_batch.py --only cafe_splat --sizes 50,150,300     # all SHARP plys in recordings/gpu3d + recordings/worldpatch
```
- It parses SHARP's ply: vertex (x y z f_dc_0..2 opacity scale_0..2 rot_0..3) **plus the 7 trailing metadata elements**. Camera metadata goes to a sidecar `<out>.json` (intrinsic 3×3, extrinsic 4×4, image_size, disparity, frame, color_space, version, filter stats, bbox, median depth).
- **Filters:** non-finite values; z ∉ (min-depth, max-depth]; "sky" (top `--sky-rows` 35 % of the image and deeper than the 90th depth percentile); sigmoid(opacity) < min-opacity; degenerate scales (log < −9, axis > 0.5 m, anisotropy > 200).
- **Output:** a clean 3DGS ply (vertex only, x y z nx ny nz f_dc opacity scale rot, float32) and optionally **`.spz` v2** (gzip, verified against SHARP's own .spz encoding). `--to-ls` bakes LS axes in (y,z negated + quaternion conversion). The default keeps the OpenCV frame; LS does the conversion with a transform (see G2).
- **Decimation finding:** top-k by `sigmoid(op)·exp(Σs)` (volume, as specified) **throws away the whole foreground**. SHARP splats are pixel-aligned (2 layers × 768² = 1,179,648), so their size grows with depth and volume ranking keeps the far splats. Area or opacity ranking has the same problem. Two fixes, in order of quality:
  1. `--rank screen` = op·area/z² (screen-space footprint) plus an optional `--scale-boost` (auto √(cand/kept), capped at 2): OK.
  2. **`--mode merge` (default)**: cluster splats in camera-space cells (u px, v px, log z) and merge each cluster into one Gaussian (opacity×area-weighted mean, second-moment covariance → eigen → scale + quaternion, coverage-preserving opacity). The cell size is binary-searched to hit N. Clearly the best looking at 50k (see `recordings/splatlab/ls_preview_merge50k.png` vs `ls_preview_50k.png`).
- **Numbers** (1,179,648 → N on an M-series Mac): topk 0.11–0.16 s, merge 0.97 s (50k) / 1.18 s (150k) / 1.47 s (300k).

| N | .ply | .spz | Δ |
|---|---|---|---|
| 50k | 3.40 MB | 0.72 MB | ×4.7 |
| 150k | 10.2 MB | 2.13 MB | ×4.8 |
| 300k | 20.4 MB | 4.21 MB | ×4.8 |
| 1.18M raw | 66.1 MB | 14.8 MB (SHARP's) | ×4.5 |
- Colours: f_dc is SH-degree-0 of **sRGB** (the GPU agent confirms SHARP converts on export). Use it as-is; an sRGB re-conversion washes the image out.
- The GPU agent's pipeline (`recordings/worldpatch/*.json`) already writes 150k ply+spz in the same OpenCV frame. Its prune is top-k style; consider switching to `merge_lod()` from this script.

## G2: Import + render in the editor
- **Editor import** (`assetManager.importExternalFileAsync(Path(abs), Path('SplatLab/Splats'), ResultType.Auto)`) → `GaussianSplattingAsset`. Timings: 50k 81–254 ms, 150k 147–396 ms, 300k 247–278 ms. The **raw SHARP ply with its 8 elements imports fine in the editor** (1.18M in 1.1 s).
- Editor asset props: `flipXY` (**default TRUE**, i.e. rotates 180° about Z), `scale`, `pivot`, `recenter`. Set **`flipXY=false`** and do the axis change in the scene. Runtime-loaded assets never get flipXY, so this keeps both paths identical.
- **Transform (verified visually against the source photo):** the splat holder is a child of the capture-camera pose, with **local rotation (180°, 0, 0)** and **local scale 100** (m → cm). OpenCV (x right, y down, z fwd) → LS (y up, look −Z). Seen from the capture pose, the full 1.18M splat reproduces the photo almost exactly (`recordings/splatlab/ls_preview_full1180k.png`). Upright, metric, in front of the camera.
- **Per-size render in Preview:** see `recordings/splatlab/ls_preview_*.png`. Merge-LOD 50k is soft but readable. 150k is good. The far content through the windows (7–27 m) is cut by max-depth 20 / sky.
- **Stats:** there's no LS stats API for splats. Log lines show `[Gaussian Splatting] sort path: CPU (GsplatSorter)` and `draw path: direct (host-counted instance count)`. Frame time was measured with a script (avg getDeltaTime per 3 s):

| splats (headless Preview 1590², M-series Mac) | ms/frame |
|---|---|
| 50k / 150k / 300k | 33 (= the 30 fps Preview cap, no measurable cost) |
| 1.18M | 68–94 (11–15 fps); 125–178 with a second Preview panel running |
| 1.18M, `skipSorting=true` | 79–94: no gain (the log still says CPU sort active; probably fill-rate bound) |

## G3: Runtime loading: ✅ native, no custom renderer needed
```ts
const res = internetModule.makeResourceFromUrl(url)              // InternetModule asset
remoteMediaModule.loadResourceAsGaussianSplattingAsset(res, (asset) => visual.asset = asset, (err) => ...)
// bytes route (e.g. from fetch / websocket / RSG): DynamicResource.createWithBuffer(uint8) -> same call
// procedural route: GaussianSplattingAsset.createFromBuffers(pos, scalesLinear, rotXYZW!, rgba01)
```
| path (localhost, Preview) | 50k | 150k | 300k | 1.18M |
|---|---|---|---|---|
| URL → `loadResourceAsGaussianSplattingAsset` .ply | 9 ms | 6–61 ms | 11–42 ms | – |
| URL → … .spz | 4 ms | 10–31 ms | 36 ms | **70–91 ms** |
| `loadResourceAsBytes` → `createWithBuffer` → load (.ply) | – | 38–48 ms | – | – |
| bytes → **TS parser** (`SplatPly.ts`) → `createFromBuffers` | 29–36 ms | 86–90 ms | 174–193 ms | – |
- **Formats:** the d.ts lists `.ply, .gs, .gsaf, .gfrosting`. **`.spz` also works** (verified: SHARP's own 1.18M spz, and our spz writer). → **Ship .spz** (~4.8× smaller).
- ❌ **The raw SHARP ply fails at runtime:** `GsPlyReader: expected a single 'vertex' element, got 8 element(s)`. The editor accepts it, the runtime doesn't. Strip the extra elements first (optimizer / GPU pipeline do this). The `SplatPatch.load()` fallback (TS parser) also handles raw SHARP plys.
- ⚠️ `InternetModule.fetch()` on `http://` throws *"URL is not secure (Experimental API must be enabled to access insecure URLs)"*. `makeResourceFromUrl` + RemoteMediaModule accepted `http://localhost` in Preview. **On device, use HTTPS.**
- **Runtime buffer conventions** (getSplat*/createFromBuffers): positions raw file units (no flipXY); **scales linear** (exp applied); colors RGBA 0..1 (rgb = 0.5 + 0.2821·f_dc clamped, a = sigmoid); **rotations are XYZW**. The d.ts says `createFromBuffers(..., rotationsWXYZ, ...)`, but WXYZ gives visibly wrong anisotropic splats and XYZW matches the native loader (A/B: `ls_parse50k_wxyz.png` vs `ls_parse50k_xyzw.png`). `getSplatRotations()` on file assets also returns XYZW.
- Editor-imported assets are quantized/compressed (alpha 0.9922 vs 0.9961 for runtime-loaded). Splat order is not preserved.
- So no MeshBuilder/additive fallback renderer was needed. The native renderer + a custom GS material covers it.

## G4: Anchoring (`SplatPatch.ts`)
- `placeAtCapture(cameraWorld: mat4 | {position, rotation}, cameraIntrinsics?, splatIntrinsics?)` gives the patch object the capture camera's world pose. The holders get rot X 180° and scale `100·metricScale·(kx, ky, 1)`, with `k = (fx_s/W_s)/(fx_c/W_c)`. That rescales the lateral axes when SHARP assumed a different focal length than the real camera, so the splat reprojects onto the real image. The principal-point offset and crop are ignored; that's fine if the image was center-cropped/resized.
- `freezeCameraNow()` (demo) reads the camera world pose. **Wait ~10 frames first:** at frame 0 the visible panel reported a stale pose (70,180,304), then (0,0,0).
- Verified: after the freeze, moving the preview camera 1.5 m sideways keeps the patch world-locked with correct parallax (`recordings/splatlab/anchor_moved_camera.png`).

## G5: Swipe transition (`SplatSwipeDemo.ts`, `SplatBurst.ts`, `Assets/SplatLab/Gaussian Splatting.graphShader`)
- **Dissolve is fully GPU:** a Shader Graph in "Gaussian Splatting" mode (material `SplatDissolveMat`, params `dissolve` 0..1, `spread` cm, `brightness`).
  - Vertex code node: per-splat random (seeded by the object-space centre) → offset outward + upward + swirl around Y, staggered by the random value.
  - Pixel code node: fade + brightness + cyan glow mid-transition.
  - Blend is PremultipliedAlphaAuto, so rgb and alpha are both multiplied by fade.
  - Each visual gets `material.clone()`, so the cross-dissolve is independent per visual.
- Transition 1.6 s: outgoing dissolves over the first 60 %, incoming condenses from 30 %. Plus a 60-sphere pooled burst (additive unlit) biased in the swipe direction, plus `Assets/GeneratedSFX/splat_whoosh.wav` (build-sfx: whoosh + sparkle preset).
- Hand swipe = SIK `HandInputData.getInstance().getHand('left'|'right').wrist.position` projected on camera right/up. **Not tested** with simulated hands (PreviewInteractTool would install LEAF and open the trust modal). Tap/Space/auto-cycle were verified in Preview 1.
- Gotchas fixed along the way:
  - Shader-graph float parameters need vec4 `Default`/`Output` Variables even for scalars, otherwise the params aren't exposed.
  - A material created from `EmptyGSMaterialPreset` didn't pick up graph edits; rebuild with `material.addPass(pass)` on a new `createNativeAsset('Material')`. There's no `removePass` in the Editor API.

## G6: Perf guidance for SPECS (⚠️ Preview-only numbers; device unverified)
- **Recommended per patch: 100–150k splats, .spz ≈ 1.5–2.2 MB, LOD-merged on the server.** During a cross-dissolve two patches are visible (≤ 300k). Keep 50k as the "low" tier.
- In Preview, 300k costs nothing measurable and 1.18M is ~3× over budget (12–15 fps on a desktop GPU). SPECS has a mobile GPU at a 90 Hz target and a CPU sort. Expect the 1M class to be unusable on device and ~150k to be the realistic ceiling. **Measure on device first** (perf overlay / `specs-capture-perf-trace`).
- Download: a 2 MB spz is <1 s on decent Wi-Fi. Decode is native (Preview 10–60 ms; device maybe 3–10× slower, still well under a second).
- **Additive display:** dark patches mostly vanish. The cyberpunk edit (dark room + neon) shows only the neon lines. Use `brightness` (1.4 now), prompt for bright results, or tone-map server-side (lift shadows).
- **NDK:** not needed. Parsing (spz/ply decode) and sorting are already native inside LS. The NDK could only help with a custom GPU/radix sort, runtime LOD re-merge, or a custom codec. None of that can feed the built-in renderer except via `createFromBuffers`/`setSplat*` (JS copies). Effort 4–8 h, low payoff. Do LOD on the server (numpy 1–1.5 s per patch).

## Recommended WorldPatch architecture
1. **Glasses, capture:** take the camera frame (CameraModule) and **store the camera world pose at that frame**. Use the tracking camera pose (`deviceInfoSystem` / camera extrinsics), not the head pose; they differ by a few cm and some degrees. Also store camera intrinsics. Speech → prompt (ASR).
2. **Server (GPU box):** edit (Qwen-Image-Edit) → SHARP with **the real focal length in px** (else 30 mm-equiv is assumed and the scale is off) → `merge_lod` to 150k (+50k tier) → **.spz** → HTTPS URL. Manifest JSON: `{id, author, prompt, spz_url, splat_intrinsics, capture_pose(world or anchor-relative), created}`.
3. **Glasses, display:** poll/websocket for the manifest → `SplatPatch.load(spz_url)` → `placeAtCapture(pose, camIntrinsics, splatIntrinsics)` → swipe between patches at that spot (`SplatSwipeDemo`).
4. **Multi-user at the same location** needs a shared frame: Custom Locations / location anchors (see `specs-custom-locations`), or a printed image marker as the world origin (MarkerTracking works on SPECS, see P6). In the single-device hackathon demo, device world coordinates are enough.

## Risks / open questions
- **Device perf** for 150k splats at 90 Hz, CPU sort cost (unknown), thermal.
- Capture pose accuracy: camera-vs-display offset and latency between frame timestamp and pose.
- SHARP metric scale is approximate (single image); `metricScale` knob exists.
- Dark edits are invisible on the additive display; content guidance needed.
- HTTPS required on device; Internet + camera in one Lens may need Extended Permissions (see LEARNINGS).
- Bundled fallback assets add ~3 × (150k compressed) to Lens size: remove `localFallback` for publishing.

## Device checklist (one session)
1. Push p0-splatlab with `baseUrl` = an HTTPS host (or rely on the bundled fallbacks). Check fps in the perf overlay with 1 patch idle and during a transition.
2. Try `skipSorting` on/off and 50k vs 150k (swap URLs). Note fps.
3. Check that the jungle patch is visible/bright enough on the real display; try brightness 1.4 vs 2.0.
4. Swipe with a real hand (both directions) and pinch. Check for false positives while walking around.
5. Walk around the patch: is it world-locked? Does it drift?
