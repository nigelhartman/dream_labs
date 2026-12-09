# Probes report: run 3 (2026-12-10 ~00:20–02:00, LS 5.25.2, p0-captest, Preview = SPECS 27 + Sunlit Room)

Agent: Claude Code (Opus) + ls-clad + lens-studio MCP. LS stayed healthy all run (no new modal; the RSG token plugin is
logged as `Skipped module file at RemoteServiceGatewayToken because permissions were not granted`, and nothing re-triggered it).
The leftover `RemoteServiceGateway` scene object and the old `CapTests` root are **disabled** (not deleted).
Probe scripts: `projects/p0-captest/Assets/Scripts/Probes/*.ts`; objects under the scene root **`Probes`** (all probe
objects are **disabled** at the end of the run; re-enable one at a time). Exceptions: `Camera Object/P6_MarkerTracker` (disabled;
marker trackers belong under the camera) and the root objects `LeafIndex` + `LEAF Plugin Bridge` (LEAF needs them at the root).
The project is saved; nothing was committed. Log prefix `[PROBE <name>]`.
Question per probe: *feasible for a 1.5-day hack, and how?*

| # | Probe | Verdict | One-line answer |
|---|---|---|---|
| P1 | Bullet time | ✅ | `Physics.getRootWorldSettings().slowDownTime = 4` at runtime → smooth 4× slow-mo, instant return. Needs a real WorldSettingsAsset assigned first. |
| P2 | Pseudo-haptic weight | ✅ | Invisible SIK proxy + critically damped spring visual: mass 10 lags 4.2× more than mass 1 (13.7 vs 3.3 cm) + 4.5 cm sag. |
| P3 | Runtime fracture + slice | ✅ | MeshBuilder Voronoi (30 pieces in 3–4 ms) + line slices (2 cuts → 4 pieces in 2 ms), each piece a physics body. |
| P4 | Rewind | ✅ | Record 3 s of transforms (90 frames × 30 pieces), replay reversed: pieces fly back, 0.00 cm final error. |
| P5 | Gaussian splats | ✅ (Preview) / ⚠️ device perf | Native: `.ply` → `GaussianSplattingAsset` → `GaussianSplattingVisual`. Imported a 3000-splat .ply in 67 ms and it renders. |
| P6 | Marker / QR | ✅ marker (Preview) / ❌ QR | `MarkerTrackingComponent` + Image Marker found the marker at frame 4 in Preview (Multimedia input = the marker image). No QR decoder. |
| P7 | Preview video recording | ❌ | Fresh `LensPreview` has `device=null` → `pauseReason=RenderFailed`; `recordVideo` rejects. **`setTimeout` never fires inside ExecuteEditorCode.** Record demo video on device / OS screen recorder. |
| P8 | LEAF | ✅ | Scenario `p8_button_press` PASSED in Preview (1.3 s). LEAF drives the *visible* Preview 1 panel: resume/refresh it first or calls time out. |
| P9 | NDK ball tracking | ✅ Simulator / ⏳ device | `.so` + `.dylib` build first try; editor Preview can't load native libs, the **Live Preview Simulator** can: ping, native SpecsCamera stream (640×480@30), HSV blob detect 0.03 ms/frame, selfTest exact. Intrinsics/false positives need device work. |

**Device checklist added by run 3** (one session): bullet-time feel + `relativeSpeedLimit`; spring-lag weight feel (ω0 20–30);
fracture N=30 frame time (SPECS perf overlay); splat render + fps with 3k and ~150k splats; marker detection distance (print the marker,
set real height); NDK: push lens with `P9_BallTrack` enabled → CAMERA_RAW permission prompt?, `startCamera` ok?, intrinsics, an orange ball at 50 cm → depth ≈ 50?

---

## P1 Bullet time: ✅ (~25 min, mostly my own bug)
**How** (`Assets/Scripts/Probes/ProbeBulletTime.ts`, object `Probes/P1_BulletTime`):
1. The default root world settings are read-only. Assign a real one once (editor):
   `ExecuteEditorCode { path: "<ls-clad>/skills/physics/actions/set-root-world-settings.ts", args: { simulationRate: 60 } }`
   → created `Assets/Root World Settings` (asset 10025ddc…).
2. Runtime: `const ws = Physics.getRootWorldSettings(); ws.slowDownTime = 4;` … later `= 1`.

**Measured** (ball free-falling / thrown, log every 0.1 s, Preview ~30 fps):
| Setting | Read-back | Effect |
|---|---|---|
| `slowDownTime=4` | 4 | gravity accel. 980 → ~275 cm/s² (≈3.6× slower), smooth; back to normal instantly at `=1` |
| `slowDownTime=10` + `simulationRate=120` | 10 / 120 | decel. ~98 cm/s² = exactly 10× slower, smooth |
| `slowDownStep=4` | 4 | only ≈2× slower and choppy (Preview runs 2 sim steps per 30 fps frame) → don't use for visuals |
| Custom `WorldComponent` + `Physics.WorldSettingsAsset.create()` | 4 | identical slow-down → per-world bullet time works too (e.g. only projectiles slow) |

**Gotchas**
- **Speed cap:** the ball's fall velocity froze at exactly −304 cm/s. The CLAD action creates the asset with
  `relativeSpeedLimit = 0.5` (× body size per step: 0.5 × 10 cm × 60 Hz ≈ 300 cm/s). Fast throws/balls: set
  `relativeSpeedLimit = 0` (and/or `absoluteSpeedLimit`).
- `body.velocity` reports the **unscaled** sim velocity during slow-mo (−304 while the ball visibly moves ~77 cm/s).
  If you compute something from velocity (trails, sound pitch), divide by `slowDownTime`.
- `getTime()` is **0 at OnStartEvent** → a `if (t0 === 0) return` guard silently disables your Update. Use a boolean.
- Runtime-created bodies + colliders + RenderMeshVisuals from script: all fine.

**Recommendation:** use `slowDownTime` (smooth). Ramp it (e.g. lerp 1→6 over 0.3 s) for the "time freeze" beat. Also
slow your own animations/particles by the same factor (physics only slows physics). 0.5–1 h in a game.

## P2 Pseudo-haptic weight: ✅ (~10 min)
**How** (`Assets/Scripts/Probes/ProbeWeight.ts`, `Probes/P2_Weight`): the script sits on an **invisible proxy**
(box collider + SIK `Interactable` + `InteractableManipulation`, created at runtime, imports from `InteractionKit.lspkg/...`).
The visible mesh is a *separate* object that follows the proxy with a critically damped spring:
`ω = ω0/√mass` (ω0 = 25 rad/s), `a = ω²(target − x) − 2ωv`, 4 substeps/frame; target = proxy − `sagPerKg·(mass−1)` in y
while held; slight tilt against the motion. Release: the proxy stays where the hand let go and the visual settles into it.
**Measured** (`PreviewInteractTool Batch`: Drag 30 cm over 600 ms with hold → Wait 500 → Release; log every 0.05 s):
| | ω | peak lag | sag while held | settle after hand stops |
|---|---|---|---|---|
| mass 1 | 25 | 3.3 cm | 0 | ~0.4 s |
| mass 10 | 7.9 | **13.7 cm** | 4.5 cm | ~1.3 s (after release) |
**Recommendation:** works and is cheap (1 script). Tune on device: the lag must stay *readable but not sloppy*
(probably ω0 20–30, mass 1–6). Add audio/haptic-ish cues (creak sound, scale-squash) on grab. 1–2 h to polish.

## P3 Runtime mesh fracture + planar slice: ✅ (~25 min)
**How** (`Assets/Scripts/Probes/ProbeFracture.ts`, `Probes/P3_Fracture`). Everything is generated at runtime:
- `buildPrism(poly, thick)`: a convex 2D polygon extruded to a prism with `MeshBuilder([position(3), normal(3)])`,
  Triangles/UInt16, front fan + reversed back fan + side quads (CCW verified).
- **Voronoi fracture:** jittered-grid seeds; each cell = wall rectangle clipped by the perpendicular bisector half-planes
  to every other seed (Sutherland–Hodgman, O(N²)). Each cell → its own SceneObject + RenderMeshVisual +
  `BodyComponent` (box shape = 0.9 × cell bbox) + an outward/forward velocity + spin.
- **Slice:** `sliceAll(pieces, line p0→p1)` clips every convex piece by the line's half-planes → two new bodies pushed
  apart along the line normal. Repeated cuts work (2 cuts → 4 pieces). For a real "hand knife": record the index-tip
  positions while pinching, project start/end onto the wall plane (the wall comes from World Query), and call sliceAll.
**Perf (Preview, Mac M-series):** N=30: 3–4 ms; sweep N=60/120/200 → build 7/19/42 ms (0.12–0.21 ms/piece);
avg frame time unchanged (33 ms, Preview capped ~30 fps), but **max frame spike** 41/52/75 ms on the spawn frame.
Each piece = 1 draw call + 1 body. **On SPECS (90 Hz, 11 ms budget) keep ≤ ~30–40 pieces**, pre-fracture during idle
(build hidden, enable on impact), and/or spread creation over several frames. Static pieces could be merged into one
mesh (one MeshBuilder) to save draw calls.
**Gotchas:** reading `so.name` after `so.destroy()` → `Exception in HostFunction: Object is null` (cache it first).
JS runtime exceptions from Update/OnStart do **not** show in RunAndCollectLogs `errors`: wrap in try/catch + print.
Screenshot: orange fragments with gaps render in the Headless Preview. The Preview camera at runtime is lower than
y=0 (Sunlit Room head height), so content at y=0..80 shows up high in the frame: position content relative to the camera.

## P4 Rewind: ✅ (~5 min on top of P3)
**How** (same script): after the fracture, each frame push `[pos.xyz, rot.xyzw]` per piece into a frame array for 3 s
(90 frames × 30 pieces ≈ 19k numbers). Then `body.enabled = false` on all pieces and set transforms from the buffer
backwards, one frame per frame. At index 0: destroy the pieces, re-enable the intact wall mesh.
**Result:** `[PROBE rewind] done; max piece error vs original = 0.00 cm`. Smooth, cheap.
**Notes for the game:** the playback can run at 2× (skip frames) or eased. Disabling bodies during rewind avoids fighting
the solver. To rewind *into a fresh state* (re-break again), rebuild the pieces from the stored polygons.

## P5 Gaussian splats / World Labs: ✅ in Preview, ⚠️ device perf unknown (~10 min + research agent)
- **Native support in LS 5.25:** asset `GaussianSplattingAsset` (editor props `flipXY`, `pivot`, `recenter`, `scale`),
  component `GaussianSplattingVisual` (`asset`, `activeFrame`, `skipSorting`, `autoPlay`, `fps`, play/pause).
  Runtime API: `getSplatCount()`, `get/setSplat{Positions,Scales,Rotations,Colors}()`,
  **`GaussianSplattingAsset.createFromBuffers(pos, scales, rotWXYZ, colorsRGBA)`** (procedural splats),
  `RemoteMediaModule.loadResourceAsGaussianSplattingAsset(...)` (load from URL). Animated: `.gsaf` via
  `Editor.GaussianSplatting.createGsafFromPlyFiles` (compression profiles Tiny…Uncompressed). Shader Graph has a
  "Gaussian Splatting" shader mode (recolor/brighten).
- **Tested:** `assetManager.importExternalFileAsync("<abs>/probe_splat.ply", new Editor.Path("Probes"), Editor.Model.ResultType.Auto)`
  → `GaussianSplattingAsset` in **67 ms** (3000 splats, standard 3DGS binary .ply). `scale=100` (file in m),
  `GaussianSplattingVisual.asset = gs` → renders in Preview. Log: `[Gaussian Splatting] sort path: CPU (GsplatSorter)`,
  `draw path: direct`. Files: `knowledge/_scratch/make_splat.py`, `probe_splat.ply`; asset `Assets/Probes/probe_splat`; object `Probes/P5_Splat`.
- **Formats:** `.ply` ✅. `.spz/.splat/.ksplat/.sog`: not mentioned anywhere → convert to .ply (SuperSplat).
- **Limits/perf:** no documented splat limit or SPECS budget. CPU sorting per frame → expect cost to scale with the count.
  Guess ≤100–200k splats; decimate (SuperSplat / `minimumOpacity` at import). Additive display: dark splats vanish → brighten.
- **World Labs Marble (unverified, web tools were denied):** exports .spz (several sizes) and .ply splats, a collider .glb,
  a textured .glb and a 360° panorama. Use the **.ply** (decimated to 100–500k) directly, the **collider .glb** as an
  invisible collider, or the **panorama** on an inverted sphere as the cheapest "world behind the wall".

## P6 Marker / image / QR tracking: ✅ marker (Preview), ❌ QR (~10 min)
- **Marker tracking exists and SPECS is supported** (SPECS FAQ: *"Marker Tracking is supported on Spectacles."*).
  `MarkerTrackingComponent` (`marker`, `autoEnableWhenTracking`, `onMarkerFound/Lost`, `isTracking()`) + `ImageMarker` asset
  (`texture`, `height` in cm; default 21). Editor: `assetManager.createNativeAsset('ImageMarker', name, SourcePath)` + `.texture = <FileTexture>`.
- **Tested in Preview:** marker image = `Generated Textures/CapTestTexture2.png`. Tracker object `Camera Object/P6_MarkerTracker`
  (with a magenta cube child). Logger `Probes/P6_MarkerLogger` (`ProbeMarker.ts`). Headless Preview `setConfig inputType=Multimedia sourcePath=<that png>`
  → `[PROBE marker] onMarkerFound` at frame 4, `isTracking=true` steady, pose ~9 cm in front of the camera.
  Interactive room (no marker) → no Update logs at all: **the tracker object is auto-disabled while lost**
  (`autoEnableWhenTracking`), so put logic/Update on a *different* always-on object. (Preview config restored to Sunlit Room.)
- **QR/barcode: no native decoder.** `ScanModule` = cloud object/label recognition, not QR. Fallbacks: jsQR on CameraModule
  frames (2–4 h), NDK zxing/quirc (4–8 h), or **use an image marker instead of QR** (0.5 h, recommended).
- **Device check:** marker detection range/FOV with the real camera; use bold, high-contrast markers (docs warn detailed
  images track badly from far away / wide FOV on Spectacles).

## P7 Preview video recording: ❌ (~20 min)
Exact calls and errors (Editor API, `LensStudio:LensPreview`):
1. `new LP.LensPreview(pluginSystem, opts)` → OK (139 ms). `setViewport(new Editor.Size(640,640))` → OK.
2. `await lp.recordVideo(3000)` → ExecuteEditorCode **"Execution timed out."** (25 s). Same for `tryScreenshot`.
3. **`setTimeout` never fires inside ExecuteEditorCode** (`await new Promise(r => setTimeout(() => r('fired'), 300))` →
   timeout; a timer set before returning also never fired). So await-with-timeout/race patterns hang.
4. Fire-and-forget (`lp.recordVideo(3000).then(save, err => store)` on `globalThis`, poll in a second EEC call) gives the real errors:
   - first instance: `Error: Cannot record video: Preview rendering is paused or a recording is already in progress`
   - fresh instance with `config.input = {type:'Interactive', sourcePath: Sunlit Room}`: `lp.pauseReason = RenderFailed`,
     `tryScreenshot` → `Error: Preview screenshot produced no frame (rendering paused or timed out)`,
     `recordVideo` → `Error: Preview video recording was cancelled because Preview state changed`.
   - Cause: `lp.config.device` is `null` on a fresh LensPreview and there is no device enumeration in editor.d.ts.
**Recommendation:** don't rely on it. Demo video = **record on SPECS** (device capture via the Spectacles app) as planned.
For a Preview b-roll, use macOS screen recording (Cmd+Shift+5) of the visible Preview panel (needs a human or screen-recording permission;
`screencapture -V` from the agent shell needed approval). `CaptureRuntimeViewTool` gives single orthographic frames only.

## P8 LEAF: ✅ (~15 min incl. one false start)
- **Scenario `p8_button_press` PASSED in Preview** (~1.3 s run). Files in `Assets/Scripts/Probes/`:
  `ProbeButton.ts` (box collider + SIK `Interactable` added in onAwake; `onTriggerEnd` bound in OnStartEvent → static
  `pressCount++`, prints `[PROBE leaf] PRESSED count=N`), `P8ButtonPressScenario.ts` (finds `P8_Button`, presses it with
  `DefaultLeafInteractor`, asserts `pressCount` increased by 1), `LeafIndex.ts` (registers the id). Scene: `Probes/P8_Button`
  (0,0,-60, scale 6) + a **root object `LeafIndex`** (the LEAF docs require the index at the root).
- **Exact steps:** write the 3 files → `RecompileTypeScriptTool` → one `VirtualScene apply` → recompile →
  `RunAndCollectLogsTool` (log shows `Register scenario: p8_button_press`) → **`PreviewPanelTool resume` + `refresh waitForReady` on `index:0`**
  → `list_leaf_scenarios {onDevice:false}` → `run_leaf_scenario {scenarioId:"p8_button_press", onDevice:false, parameters:{__leaf__timeout_secs:"60"}}`
  → `{"status":"succeeded","target":"preview"}` → `project.save()`.
- Verbatim log (`[Preview 1]`): `[DefaultLeafScenarioManager] [  0.000s]RUNS: p8_button_press` → `[PROBE leaf] PRESSED count=1`
  → `[DefaultLeafScenarioManager] [  1.344s]PASSED: p8_button_press`.
- **Gotcha (why `list_leaf_scenarios` timed out):** LEAF talks to the **visible "Preview 1" panel**, not the hidden Headless Preview
  the other MCP tools use. Preview 1 was **paused** ("Preview is Paused" in `listPreviews`), so the call hung. Resume + refresh panel 0 first.
  Also: the first LEAF tool call opens the panel (slow) and adds `leaf_plugin_settings.json` to the project `.gitignore`.
- `DefaultLeafInteractor` triggers the Interactable directly. Use `createIKInteractor()` to test real hand reachability.
  Each run resets the lens, so assert deltas, not absolute counters.
- Leaf source is readable at `Cache/TypeScript/Src/Packages/Leaf.lspkg` (the package itself is packed).
- **Hack use:** worth 1–2 regression scenarios for the core loop (e.g. "slice → pieces > 1", "rewind → error < 1 cm") so the
  agents can verify after each change. Not worth more than ~30 min.

## P9 NDK ball tracking: ✅ in the Simulator (build + native camera + detection), ⏳ device (~75 min, mostly a background agent)
Details: `knowledge/_draft_P9_ndk.md` (full camera API call sequence, exports table, build logs).
**a) Scaffold + device `.so`** (SDK `~/Dev/SpecsNDK` v1.3.0 was present):
```bash
SK=~/.codex/plugins/cache/ls-extensions/ls-clad/1.2.0/skills/specs-ndk
python3 $SK/tools/scaffold.py --name BallTrackModule --out <abs>/projects/p0-captest
cd projects/p0-captest/BallTrackModule && bash ./build.sh     # first build 44 s, rebuilds 2–5 s; SKIP_SIM=1 = device only
```
→ `Assets/NativeModules/libBallTrackModule.so` (66 KB aarch64). The CAMERA_RAW permission is embedded **automatically** because the
code links/calls `SpecsCameraStream_add` (ELF section `SNAP_PERMS_V1\0CAMERA_RAW\0`). No errors.
**b) Simulator `.dylib`:** `cmake -S . -B build-simulator -DCMAKE_TOOLCHAIN_FILE=$HOME/Dev/SpecsNDK/SpecsNDK-Toolchain-Simulator-macOS.cmake -DCMAKE_BUILD_TYPE=Release && cmake --build build-simulator`
→ `libBallTrackModule.dylib` (94 KB arm64), **stock CMakeLists works unchanged**. `build.sh` was extended to build + copy both.
- **The editor Preview (Headless / Preview panel) does NOT load native libs:** log `FullNativeLibraryAssetConverter: native library runtime load is simulator-only, leaving asset unloaded`
  → `BallTrackNativeModule: failed to load libBallTrackModule.so: Error: [NativeLibraryAsset] Cannot load: library is empty`.
- **Use the Live Preview Simulator:** `RunAndCollectLogsTool { previewName: "Simulator", quietWindowMs: -1, maxWindowMs: 20000, timeoutMs: 90000 }`
  (launches `Lens Studio Preview Simulator`, ~6 s to first reset; close with `mode:"close"`). There: `[PROBE ndk] ping -> 1`.
**c) Color-ball tracking** (`BallTrackModule/{BallTrackModule.cpp,detector.cpp,detector.hpp}`, TS `Assets/Scripts/Probes/BallTrackController.ts`,
types `Assets/Scripts/BallTrackNativeModule.ts`, object `Probes/P9_BallTrack` (disabled) + `P9_DebugSphere`):
- Exports: `ping, version, setColor(hMin,hMax,sMin,vMin[,minArea]), selfTest, startCamera(opts), stopCamera, cameraStatus, detect, detectRGBA(buf,w,h[,pw,ph]), getIntrinsics`.
- Pipeline: SpecsCamera YUV_420_888 stream → in the frame callback copy + downscale to 160×120 → HSV threshold (hue wraps for red)
  → largest blob centroid + radius (`sqrt(area/π)` and bbox) → `{cx,cy,r,found,ms,…}` to TS → TS: depth = f·D/(2r) (D = 6.5 cm),
  `DeviceCamera.unproject` → world → move the debug sphere.
- **Simulator results (verbatim):**
  - `selfTest pass=true rgb(320x240)={cx:100.00,cy:60.00,r:20.06,ms:0.193} yuv160={cx:50.03,cy:30.02,r:10.17,ms:0.051} expected={cx:100,cy:60,r:20}`
  - `startCamera -> {"ok":true,"camera":"Left RGB 640x480 fmt=0", streams: 1280x960@30 streaming, 640x480@30 streaming, 2560x1920 snapshot; cameras: Left RGB, Right RGB, Left Grayscale, Right Grayscale}`
    → **the native SpecsCamera API runs in the Simulator** (real frames from the simulated room).
  - `detect avgMs=0.026 found 10/10 … cam{frames:541 (30 fps), src:640x480, convMs:0.038}` → **≈0.07 ms/frame total** at 160×120. CPU is a non-issue.
  - It "found" a small blob at the image's bottom edge (r=4 px, the room's wood/orange tones) → world y ≈ −166 (floor). Real use needs
    a stricter colour + minArea + circularity check (area vs. π·r²) + temporal smoothing.
- **Intrinsics:** the NDK has none. The TS side uses `global.deviceInfoSystem.getTrackingCameraForId(CameraModule.CameraId.Default_Color)`:
  in the Simulator it reports `res=1392x1590 f=4997 pp=695.5,794.5`, which looks implausible (≈16° FOV) and has a different aspect than the
  640×480 stream; the controller scales it to fx 574 / fy 377 (anisotropic = wrong). Also: native picks **Left RGB**, while `Default_Color`
  is the **Right** camera on SPECS. **On device: verify intrinsics** (e.g. hold the ball at a measured 50 cm and fit f), pick the same
  camera on both sides (`locationMask: 8` = RIGHT).
- Host C++ unit test (`BallTrackModule/test/`) wasn't executed (sandbox blocks running built binaries); the in-Simulator selfTest covers it.
**d) OpenCV:** not needed (threshold + centroid is ~100 lines of C++). Cross-compiling OpenCV for aarch64 SPECS ≈ 1–2 h + 10–20 MB; skip.
**Device risks still open:** CAMERA_RAW + Transparent Permission prompt behaviour on device, whether `channel_data` is mapped (else only an fd),
latency (camera 30 fps + motion blur at throw speeds), and the lens being "demo only" (publishing native modules is undocumented).

---

## Recommendation: "Ceci n'est pas un mur" vs. "real-ball tracking"

**Build "Ceci n'est pas un mur".** Every core mechanic was verified in Preview tonight with small, self-contained scripts:
slice (P3) + fracture (P3) + physics fall + bullet time (P1) + rewind (P4) + the revealed alternate world as Gaussian splats (P5)
+ "heavy" pieces that resist the hand (P2). Risk is concentrated in two device-only things: (1) **perf** (keep ≤30–40 fragments, pre-build
them, splats ≤~150k and bright), and (2) the **wall anchor** (World Query hit on the real wall, verified in Preview in run 1). Suggested plan:
1. Wall = World Query hit → plane pose; a MeshBuilder slab on it (invisible/occluder-ish with glowing seams).
2. Hand knife: pinch-and-swipe (or index tip path) → line on the wall plane → `sliceAll` → halves fall (bullet-time ramp on the first cut).
3. Behind the wall: a Marble/World-Labs `.ply` (decimated, brightened) or a 360° panorama sphere as the fallback.
4. Rewind gesture (palm/twist): `slowDownTime` ramp → reversed transform playback → wall heals.
5. LEAF: 1–2 regression scenarios (slice → pieces>1, rewind → error<1 cm).

**Real-ball tracking** is *technically* feasible: the whole native camera → detection → 3D chain runs in the Simulator at <0.1 ms/frame. But
it carries the device-only unknowns listed above (permission, intrinsics, latency/motion blur, lighting false positives) and an NDK beta,
with nothing demo-able in Preview except a synthetic test. Keep it as a stretch/layer (e.g. "throw a real ball at the wall to break it")
only if a device session early on day 1 shows stable detection within ~1 h.
