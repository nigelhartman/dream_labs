# Learnings: problem → cause → fix

Shared memory for all agents. **Search here before debugging. Append after every fix.**
Newest entries at the bottom. Tag each one so it's easy to grep: `[setup] [mcp] [clad] [preview]
[device] [sik] [uikit] [camera] [depth] [asr] [ai] [perf] [git] [send] [video]`.

Template:

```
### YYYY-MM-DD HH:MM [tags] Short title
- **Symptom:** exact error text / what you saw
- **Cause:**
- **Fix:** exact steps / code
- **Source:** project pN / docs URL / mentor
```

---

### 2026-12-09 [setup][mcp] Agent doesn't see the lens-studio MCP server
- **Symptom:** `/mcp` doesn't list lens-studio, or `ECONNREFUSED http://localhost:5004x`.
- **Cause:** The agent started before Lens Studio, or outside the project folder, or Lens Studio restarted and the port changed.
- **Fix:** Open the project in Lens Studio first. Then AI Assistant > AI Model Context Protocol (MCP) > Configure Server: check "Server running". After that, start the agent from the *project* folder (File > Show Project in Terminal). In Codex, trust the folder: it reads `.codex/config.toml` only in trusted folders. If it still fails, use Copy MCP Config and reconnect. Enable Core ChatTools + Agents Docs in Preferences > Plugins if you see only a few tools.
- **Source:** docs.lensstudio.com/build-with-ai/clad/troubleshooting/troubleshoot-lens-studio-mcp

### 2026-12-09 [preview][sik] Interaction Kit stops the Lens / fetch returns 404 in Preview
- **Cause:** The Preview device isn't set to SPECS.
- **Fix:** Preview device menu (glasses icon) > **SPECS 27**, or Device Override > SPECS. Pick an Interactive Preview room (Sunlit Room / Plane).
- **Source:** docs.lensstudio.com/get-started/connect-and-test/preview-lenses-for-specs

### 2026-12-09 [preview] Dark/black content invisible in Preview
- **Cause:** The display simulation makes black transparent, the way the additive waveguide display shows it. This is real on the device too.
- **Fix:** Design with bright, saturated colors; black = invisible on SPECS. To check the content as authored, turn off "Simulate Device Display" for a moment.

### 2026-12-09 [sik] SIK event listeners never fire
- **Cause:** The listener subscribes in `onAwake` before SIK is initialized.
- **Fix:** Bind SIK / HandInputData / GestureModule subscriptions inside `OnStartEvent`. (CLAD skill `specs-interaction-recipes`.)

### 2026-12-09 [send][device] Logs/messages missing on venue Wi-Fi
- **Cause:** If the network blocks device-to-device traffic, Lens Studio falls back to a **Cloud** connection, which carries no device settings or Lens messages.
- **Fix:** Check the connection type in the Preview menu ("Connected via WiFi" = direct). If it's Cloud, ask the organizers/mentors which network allows direct connections. Don't use a phone hotspot: the organizers asked not to.

### 2026-12-09 23:05 [setup][mcp][clad] Lens Studio auto-writes agent files; MCP tools need an agent *started in the project folder*
- **Symptom:** A Claude/Codex session started earlier (or in the repo root) has no `lens-studio` tools.
- **Cause:** MCP is configured per project: LS writes `.mcp.json`, `.codex/config.toml`, `.cursor/mcp.json`, `.vscode/mcp.json` and `.claude/settings.local.json` (all gitignored, they hold the token), plus AGENTS.md/CLAUDE.md, when the project opens and the server runs.
- **Fix:** Start the agent inside `projects/<p>/` after Lens Studio has opened that project. Headless option that works: `cd projects/<p> && claude -p "..." --mcp-config .mcp.json --allowedTools "mcp__lens-studio__*" ToolSearch Skill Read Write Edit`. That gives 40 LS tools: scene-graphql, VirtualScene, ExecuteEditorCode, PreviewInteractTool, InjectPreviewGesture, CapturePanelScreenshotTool, RunAndCollectLogsTool, GenerateFast3DAssets, GenerateTexture, LEAF tools, …
- **Note:** The project's auto-generated AGENTS.md forbids raw curl/HTTP calls to the MCP server. Always use the MCP tools.
- **Source:** p0-captest

### 2026-12-09 23:05 [setup] Opening another project replaced the current one in the same Lens Studio window
- **Symptom:** `open -a "Lens Studio" other.esproj` switched the existing window to the other project. The MCP server stayed on the same port (50040).
- **Fix/Implication:** One Lens Studio window = one active project = one MCP endpoint. To run several projects in parallel, find out how to open a second LS instance (untested). Until then: one agent per active project, or several agents on *different files* of the same project.
- **Source:** p0-captest

### 2026-12-09 23:05 [setup] Save As dialog navigation
- Lens Studio "Save As" saves the project as a folder named after the project (`projects/_template/_template.esproj`). Use `scripts/new-project.sh pN-slug` instead of Save As for new projects. It copies the template without caches/tokens and commits.

### 2026-12-09 23:32 [clad][sik][uikit] TS2307: CLAD snippets import `SpectaclesInteractionKit.lspkg` but LS 5.25 template has `InteractionKit.lspkg`
- **Symptom:** `TS2307: Cannot find module 'SpectaclesInteractionKit.lspkg/...'` (or `SpectaclesUIKit.lspkg/...`) when you copy code from CLAD skills.
- **Cause:** In LS 5.25 the packages are `InteractionKit.lspkg` (IK 4.0.0) and `UIKit.lspkg` (4.0.0). Root scene object is `InteractionKit`.
- **Fix:** Rewrite the prefix: `import {Interactable} from "InteractionKit.lspkg/Components/Interaction/Interactable/Interactable"`, `import {RectangleButton} from "UIKit.lspkg/Scripts/Components/Button/RectangleButton"`, `WorldCameraFinderProvider` from `InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider`. Event names are unchanged (UIKit: `onTriggerUp/Down`; SIK: `onTriggerStart/End`, `onManipulationStart/End`).
- **Source:** p0-captest

### 2026-12-09 23:32 [preview][camera][depth] Camera AND depth frames DO arrive in LS 5.25 Interactive Preview
- **Symptom:** Docs/CLAD say depth "never fires in Preview" and camera `getCameras()` returns [].
- **Cause:** Outdated. With Preview = SPECS 27 + an Interactive room, `CameraModule.requestCamera` gives 1392×1590 frames at ~30 fps, and `DepthModule.createDepthFrameSession().start()` fires `onNewFrame` (91 frames/3 s), even without EXPERIMENTAL_API in `.esproj`. World Query hit tests also hit the room geometry, and location returns a fixed London stub.
- **Fix/Implication:** You can prototype camera/depth/world-query pipelines in Preview. On device you still need Experimental API *saved* for depth, and the Internet + camera/location/mic combination needs Extended Permissions (Preview doesn't enforce this; all of them ran together in one lens).
- **Source:** p0-captest (knowledge/CAPTEST-REPORT.md)

### 2026-12-09 23:32 [mcp][preview][clad] First PreviewInteractTool call auto-installs AiPreviewAgent + Leaf and can wedge Lens Studio
- **Symptom:** `PreviewInteractTool` → "The operation timed out." on every call. Afterwards `RecompileTypeScriptTool` times out too, `project.save()` → "Cannot save project while an asset operation is in progress", the Logger shows "Synchronization is already in progress", and GenerateTexture fails with `Invalid transition from Immutable to Mutable. You cannot change model in Observers. Use Validators instead.` New files in Assets are no longer imported.
- **Cause:** The first call installs `AiPreviewAgentInspect.lspkg`, `AiPreviewAgentInteract.lspkg`, `Leaf.lspkg` (AgentInteractScript imports `Leaf.lspkg`) and "Bitmoji 3D" (~20 s texture compression). The asset sync never finished (>15 min).
- **Fix:** Unconfirmed. Restart Lens Studio (needs a human) and then retry. To avoid it: trigger the helper install (one PreviewInteractTool call) at the *start* of a session, wait until `leaf_status` / recompile respond, and only then do other work.
- **Source:** p0-captest

### 2026-12-09 23:32 [mcp] CapturePanelScreenshotTool `outputPath` into a missing folder reports success but writes nothing
- **Fix:** Use the default inline capture, or create the folder first.
- **Source:** p0-captest

### 2026-12-09 23:32 [preview][mcp] MCP preview tools use the hidden "Headless Preview", which has its own config
- **Symptom:** You set the Preview panel to SPECS 27 but RunAndCollectLogs/Interact still behave like another device.
- **Fix:** `PreviewPanelTool setConfig` without `index` (= headless) AND with `index:0` (visible panel): `deviceCategory:"stereo", inputType:"Interactive", sourcePath:<from listSources.scenes>`.
- **Source:** p0-captest

### 2026-12-09 23:35 [mcp][clad][leaf] "Lens Studio wedged": it was a hidden modal trust dialog
- **Symptom:** After the first `PreviewInteractTool` call, every MCP tool times out ("The operation timed out", "Synchronization is already in progress", can't save). Quitting LS is "User canceled (-128)".
- **Cause:** That call auto-installs AiPreviewAgent + Leaf packages, and LS opens a **modal "Loading LEAF Plugin, Requesting permission(s): filesystem, asset_library, push_to_device [Block] [Trust and Load]"** dialog. It blocks the editor until a human answers it.
- **Fix:** Whenever MCP calls time out, **look at the Lens Studio window first** (screenshot) for modal dialogs (trust prompts, save prompts, login). A human decides Trust/Block. After that, the queued work continues.
- **Source:** p0-captest run 1

### 2026-12-10 00:10 [mcp][ai][setup] Installing Remote Service Gateway opens a SECOND modal trust prompt that silently blocks LS
- **Symptom:** `InstallLensStudioPackage` (RSG) → "The operation timed out." (but the package *is* installed). Then `RecompileTypeScriptTool` times out, new `.ts` files never get an asset id, `project.save()` → "Cannot save project while an asset operation is in progress", and `list_leaf_scenarios` → "Panel can not be null". ExecuteEditorCode / scene-graphql / leaf_status still answer, so LS *looks* alive.
- **Cause:** RSG ships a project plugin (`Plugins/<uuid>/RemoteServiceGatewayToken`). Loading it shows a modal "Editor JS plugin permission prompt", the same as the LEAF one. Any package with an editor plugin can do this.
- **Fix:** Grep the LS log for `GuiPermission` → `Editor JS plugin permission prompt module: <name>`. That tells you exactly which dialog is waiting. A human clicks Trust and Load, then Cmd+S. **Install all plugin-bearing packages (LEAF/AiPreviewAgent via the first PreviewInteractTool call, RSG, …) at the very start of a session while a human is watching.**
- **Source:** p0-captest run 2

### 2026-12-10 00:10 [ai] RSG tokens can be generated from ExecuteEditorCode even before the token plugin is trusted
- `const Network = await import('LensStudio:Network')`; `HttpRequest` POST `https://gcp.api.snapchat.com/smart-gate/v2/token/{SNAP|OPENAI|GOOGLE}` via `Network.performAuthorizedHttpRequest` → 200 + `{token}` in ~1.2 s for all three. It uses the LS login; no API keys needed.
- Tokens live in `RemoteServiceGatewayCredentials` @inputs (`openAIToken/googleToken/snapToken`) → they get saved into the git-tracked `.scene`. **Blank them before committing**, or set them at runtime via `RemoteServiceGatewayCredentials.setApiToken()` after the component's onAwake.
- Package docs ship inside: `Cache/<id>/<id>/Data/README.md` + `Docs/` (cheat-sheet, setup). Import prefix `RemoteServiceGateway.lspkg/HostedExternal/OpenAI`.
- **Source:** p0-captest run 2

### 2026-12-10 00:10 [sik][preview] PreviewInteractTool Drag lands ~90% of the way to the target
- **Symptom:** Drag to (20,10,-80) ends at (17.9, 9.0, -80).
- **Cause:** InteractableManipulation smooths with a OneEuro filter (`useFilter=true`, `minCutoff=2`, `beta=0.015`), so a short 800 ms drag lags behind.
- **Fix:** Assert positions with a tolerance, or use a longer `durationMs`. The same filter is a cheap "weight" knob: lower `minCutoff` = laggier = heavier. It is read in onAwake, so set it as an authored input, not after a runtime `createComponent`.
- **Source:** p0-captest run 2

### 2026-12-10 00:10 [ai] GenerateFast3DAssets / GenerateTexture work fine once no modal is open
- Both ran in parallel in ≈48 s wall time and imported cleanly (texture → FileTexture; GLB 4.3 MB → ObjectPrefab + mesh + material + texture). The run-1 "Invalid transition from Immutable to Mutable" and the 61 s timeout were side effects of the blocking modal. The run-1 apple even arrived late.
- **Source:** p0-captest run 2

### 2026-12-10 00:10 [mcp] ExecuteEditorCode gotchas
- `new Promise(r => setTimeout(r, ms))` fails to compile (TS2345). Use `new Promise<void>((r) => { setTimeout(() => r(), ms); })`.
- Object literals need `const o: any = {...}` if you add fields later (TS2339).
- `RunAndCollectLogsTool mode:"tail"` returns ~40 KB of adb noise. Grep the logFile for `Headless Preview\].*CAPTEST` instead.
- `LensPreview.recordVideo(ms)` exists in the Editor API (`LensStudio:LensPreview`), but a freshly constructed `LensPreview` + 3 s recording timed out at 25 s (with the modal open). Not confirmed yet.
- **Source:** p0-captest run 2

### 2026-12-10 01:00 [physics] Bullet time works live; watch the speed limit of the CLAD-created WorldSettingsAsset
- **Symptom:** a falling 10 cm ball never got faster than −304 cm/s; also `body.velocity` reads −304 while the ball visibly moves ~77 cm/s in slow-mo.
- **Cause:** the physics skill action `set-root-world-settings.ts` creates the asset with `relativeSpeedLimit = 0.5` (× body size per step ≈ 300 cm/s at 60 Hz). And `velocity` is the unscaled sim velocity under `slowDownTime`.
- **Fix:** `ws.relativeSpeedLimit = 0` (or set `absoluteSpeedLimit`) for fast throws. Runtime `Physics.getRootWorldSettings().slowDownTime = 4` applies immediately and smoothly; `slowDownStep` is choppy. Custom `WorldComponent` + `Physics.WorldSettingsAsset.create()` slows the same way.
- **Source:** p0-captest run 3 P1 (knowledge/PROBES-REPORT.md)

### 2026-12-10 01:00 [preview][debug] `getTime()` is 0 in OnStartEvent; JS exceptions don't reach RunAndCollectLogs `errors`
- **Symptom:** an UpdateEvent that guards with `if (this.t0 === 0) return` never runs. Separately, scripts "die silently" after an exception.
- **Fix:** use a `started` boolean. Wrap OnStart/Update bodies in `try { } catch (e) { print("... ERROR " + e) }` while probing. Also: reading `so.name` after `so.destroy()` → `Exception in HostFunction: Object is null`.
- **Source:** p0-captest run 3

### 2026-12-10 01:00 [mcp] `setTimeout` never fires inside ExecuteEditorCode
- **Symptom:** `await new Promise(r => setTimeout(() => r('x'), 300))` → "Execution timed out." Every await-with-timeout/race pattern hangs.
- **Fix:** don't use timers in EEC. For long async editor ops, fire-and-forget: store the promise result on `globalThis.__x` in `.then(ok, err)`, return, then poll it in a second EEC call. That surfaced the real errors for `LensPreview.recordVideo`.
- **Source:** p0-captest run 3 P7

### 2026-12-10 01:00 [video][mcp] Agent-side Preview recording (`LensPreview.recordVideo`) doesn't work in 5.25.2
- **Symptom:** a fresh `new LensPreview(pluginSystem, opts)` has `config.device = null` → `pauseReason = RenderFailed`; `tryScreenshot` → "Preview screenshot produced no frame"; `recordVideo(3000)` → "Preview video recording was cancelled because Preview state changed" / "Cannot record video: Preview rendering is paused or a recording is already in progress".
- **Cause:** no Editor API to pick a device for a standalone LensPreview.
- **Fix:** record demo video on the device, or the macOS screen recorder on the visible Preview panel.
- **Source:** p0-captest run 3 P7

### 2026-12-10 01:00 [leaf][preview] LEAF runs in the VISIBLE Preview 1 panel; a paused panel makes list/run time out
- **Symptom:** `list_leaf_scenarios` → "The operation timed out." (leaf_status says ready).
- **Cause:** LEAF talks to Preview panel 0, not the Headless Preview that other MCP tools use. It was "Preview is Paused".
- **Fix:** `PreviewPanelTool resume` + `refresh waitForReady` with `index:0`, then list/run. Scenario + `LeafIndex` root object needed (see PROBES-REPORT P8). The first LEAF call adds `leaf_plugin_settings.json` to `.gitignore` and a `LEAF Plugin Bridge` root object.
- **Source:** p0-captest run 3 P8

### 2026-12-10 01:00 [ndk][preview] Native modules: editor Preview can't load them, the Live Preview Simulator can (incl. SpecsCamera)
- **Symptom:** `[NativeLibraryAsset] Cannot load: library is empty` (log before it: `native library runtime load is simulator-only`).
- **Fix:** build the `.dylib` (stock CMakeLists works with `SpecsNDK-Toolchain-Simulator-macOS.cmake`) next to the `.so`, then `RunAndCollectLogsTool previewName:"Simulator"`. In the Simulator the native SpecsCamera API streams real frames (Left/Right RGB + Grayscale, 640×480/1280×960 @30). CAMERA_RAW gets embedded in the `.so` automatically when you call `SpecsCameraStream_add`. The NDK has no camera intrinsics: use `deviceInfoSystem.getTrackingCameraForId(...)` in TS and verify on device (Simulator value looks wrong: f=4997 px @1392×1590).
- **Source:** p0-captest run 3 P9

### 2026-12-10 01:00 [preview] Marker tracking object auto-disables while the marker is lost
- **Symptom:** no UpdateEvent logs from a script on the MarkerTrackingComponent object.
- **Cause:** `autoEnableWhenTracking` (default true) disables the object until found.
- **Fix:** put logic on a separate always-on object with `@input tracker: SceneObject`. Preview test: Headless `setConfig inputType=Multimedia sourcePath=<marker png>` → found at frame 4. Restore Interactive afterwards.
- **Source:** p0-captest run 3 P6

### 2026-12-10 01:00 [preview] Gaussian splats: `.ply` imports natively and renders in Preview
- `assetManager.importExternalFileAsync(absPly, new Editor.Path('Probes'), Editor.Model.ResultType.Auto)` → `GaussianSplattingAsset` (67 ms for 3000 splats); `scene obj.addComponent('GaussianSplattingVisual').asset = gs`; set `gs.scale = 100` if the file is in metres. Log: `sort path: CPU (GsplatSorter)`. .spz/.splat: convert to .ply first. No SPECS budget documented: test on device.
- **Source:** p0-captest run 3 P5

### 2026-12-10 02:05 [backend][security] Verify tunnel auth BEFORE exposing it
- **Symptom:** After starting the cloudflared quick tunnel, unauthenticated requests got 200.
- **Cause:** `docker run ... --env-file .tunnel.env ... -e API_TOKEN=${API_TOKEN:-}`: the later `-e` with an empty shell var overrode the env file.
- **Fix:** Source the env file in start.sh (`set -a; . .tunnel.env; set +a`). Always test `curl 127.0.0.1:8188/jobs` → 401 locally before starting the tunnel.

### 2026-12-10 05:30 [splats][runtime] Runtime splat download works natively; `.spz` is supported too (correction to the entry above)
- `InternetModule.makeResourceFromUrl(url)` → `RemoteMediaModule.loadResourceAsGaussianSplattingAsset(res, ok, fail)` → `GaussianSplattingVisual.asset`. 150k .spz (2.1 MB) loads in 10–60 ms in Preview. **.spz works at runtime** (undocumented; the d.ts only lists ply/gs/gsaf/gfrosting) and is ~4.8× smaller than ply.
- ❌ The **raw SHARP ply fails at runtime**: `GsPlyReader: expected a single 'vertex' element, got 8 element(s)`. The editor importer accepts it. Strip the extra elements (`scripts/splat_optimize.py`).
- `makeResourceFromUrl` accepted `http://localhost` in Preview; `InternetModule.fetch()` on http:// throws "URL is not secure (Experimental API must be enabled…)". Use HTTPS on device.
- **Source:** p0-splatlab run 4 (knowledge/SPLATS-REPORT.md)

### 2026-12-10 05:30 [splats][api] `GaussianSplattingAsset.createFromBuffers` wants rotations XYZW (the d.ts says WXYZ)
- **Symptom:** procedurally built splats look streaky/wrong-oriented.
- **Fix:** pass quaternions as x,y,z,w; scales linear (exp of the log), colours RGBA 0..1 (0.5+0.2821·f_dc, sigmoid alpha). `getSplatRotations()` on loaded assets also returns XYZW.
- **Source:** p0-splatlab run 4 (A/B screenshots in recordings/splatlab/ls_parse50k_*.png)

### 2026-12-10 05:30 [splats][editor] Splat importer defaults `flipXY=true`; SHARP/OpenCV frame = child rot X 180° × scale 100
- Set `flipXY=false` on imported GaussianSplattingAssets so editor and runtime-loaded assets behave the same (runtime never flips). Put SHARP output (OpenCV x right, y down, z fwd, metres) under the capture camera pose in a holder with local rotation (180,0,0) and scale 100: it reprojects onto the photo.
- Top-k by volume decimation throws away the foreground in pixel-aligned SHARP splats; use screen-space ranking or cluster-merge (`splat_optimize.py --mode merge`).
- **Source:** p0-splatlab run 4

### 2026-12-10 05:30 [shader-graph] Gaussian Splatting shader graph: scalar params need vec4 Default/Output; rebuild the material with addPass
- **Symptom:** float parameters (`dissolve`) don't show on the material / `mainPass.dissolve` undefined; graph edits not reflected.
- **Fix:** in `nodes_inputs_parameters_float` YAML write `Default`/`Output` `Variable` as 4-element arrays. A material from `EmptyGSMaterialPreset` keeps a stale pass: create a new Material (`createNativeAsset('Material', …)`) and `material.addPass(graphShader)` (there is no removePass). GS mode main graph inputs: FinalColor + WorldPosition (vertex offset works for per-splat dissolve).
- **Source:** p0-splatlab run 4 (Assets/SplatLab/Gaussian Splatting.graphShader)

### 2026-12-10 05:30 [preview][input] Arrow keys never reach the Lens in Interactive Preview; `@input` without `@allowUndefined` crashes the Lens silently
- Arrow keys move the preview camera; `KeyPressEvent` gets Space (32), Backspace, letters. TapEvent (click) also works. Bind demo controls to Space/tap/pinch.
- A TS `@input` left unassigned → "Input X was not provided" and the script never runs (easy to miss in logs). Add `@allowUndefined` for optional inputs.
- Camera world pose read at frame 0 of the visible Preview is stale (70,180,304 then 0,0,0); wait ~10 frames before freezing a capture pose.
- **Source:** p0-splatlab run 4

### Recording a Preview demo video
- **Problem:** MCP `recordVideo` fails, and macOS `screencapture -R` uses logical points (screenshot coordinates are scaled), so regions came out offset.
- **Fix:** Use the **record button in the Preview panel** (bottom right, red circle; click again to stop). It saves a full-resolution clip (1392×3184 at 15 s) to `$TMPDIR/LensStudio_*/video.mp4`. Copy it out immediately, because the temp folder is wiped.

### SPECS won't connect at the venue (Thu 10 Dec)
- **Problem:** Lens Studio sits at "SPECS Still Connecting…".
- **Fix:** turn on **Developer Mode on the glasses**. After that, Lens Studio showed "Connected via WiFi" on the venue Wi-Fi.
- **ADB over Wi-Fi:**
  - The SPECS dev options show `ip:7777`.
  - It did NOT connect from the Mac on the venue Wi-Fi: no ping or TCP. Use a phone hotspot if you need adb logs.
  - A stale adb server from another macOS user ("agent") held port 5037. Use `ADB_SERVER_SOCKET=tcp:localhost:5038`.
- **Logger:** Preview logs flood the Logger and it lags minutes behind. Pause Preview or filter when you read device logs.

### First device run OK (Thu 10 Dec ~11:50)
- `projects/p0-hello` runs on the glasses: Preview Lens over venue Wi-Fi.
- **Wear the glasses (awake) before you click Preview Lens**, or the push seems to do nothing.
- Device logs need **Send to SPECS for Debugging**.

### Hotspot push test (Thu 10 Dec 12:08)
- `scripts/wifi.sh hotspot`, then **Connect SPECS again** (switching networks drops the connection), then Send to SPECS. Result: "The Lens was sent in 3.00 sec".
- Lens Studio warned: "Device settings and lens messages aren't available over this wireless connection… connect SPECS to the same Wi-Fi as Lens Studio", so **no device logs** in this mode. For logs, the glasses must be on the same Wi-Fi as the Mac (or use a USB data cable with Preferences → Send to Device → Wired Only).
- `scripts/wifi.sh event` printed "Failed to join network Specs Event (-3900)", but the Mac rejoined anyway (IP 10.251.x). Check with `scripts/wifi.sh status`.

### 2026-12-10 12:15 [camera][preview] Freeze the camera frame at an exact moment; don't wait for the "next" frame
- **Symptom:** a DelayedCallbackEvent(1.0 s) that arms "capture the next onNewFrame" fired the shutter 1166 ms after the press.
- **Cause:** the camera texture updates in place; waiting for the next frame adds up to a frame + callback scheduling.
- **Fix:** at the exact moment, `ProceduralTextureProvider.createFromTexture(camTex)` (copy took ~0 ms for 1024×1170 in Preview) → then `Base64.encodeTextureAsync(copy, …, HighQuality, Jpg)` (70–80 ms, ~104 KB) → `Base64.decode` → Uint8Array. Shutter now 1033 ms after press. Only fall back to "next frame" if no frame has arrived yet. `req.imageSmallerDimension = 1024` gave 1024×1170 in Preview.
- **Source:** p1-worldpatch

### 2026-12-10 12:15 [camera][preview][splats] Preview camera intrinsics are usable → WorldPatch splat lines up with the Sunlit Room
- `deviceInfoSystem.getTrackingCameraForId(Default_Color)` in the editor Preview: f=2404.75 px, c=(695.5,794.5) @ 1392×1590 (hfov ≈ 32°; the camera frame shows MORE than the display view). Scaled to the encoded width (fx·W/res.x) and sent as `focal_px` → server intrinsics match (k≈1.00/1.01) and the patch placed at the render-camera world pose (+ child rot X 180°, ×100) reprojects onto the room geometry (frames, turntable, shelf edge). The Simulator value (f=4997, see above) does not apply to the editor Preview.
- **Source:** p1-worldpatch

### 2026-12-10 12:15 [internet][send] Multipart upload + key-protected downloads from a Lens
- `InternetModule.fetch(url, {method:"POST", body: Uint8Array, headers:{…}})` accepts a raw byte body, so a hand-built `multipart/form-data` (boundary + UTF-8 encoded headers + JPEG bytes) works; no FormData/TextEncoder in the runtime (write a tiny UTF-8 encoder).
- `makeResourceFromUrl` can't send headers. For files behind `X-API-Key`, use `fetch` → `resp.bytes()` → `DynamicResource.createWithBuffer(bytes)` → `RemoteMediaModule.loadResourceAsGaussianSplattingAsset`. That keeps the key out of URLs and splits download vs decode timing (1.8 MB .spz: download 2.9 s over the tunnel, decode 51 ms in Preview).
- **Source:** p1-worldpatch

### 2026-12-10 12:15 [mcp][preview] Saving a .ts hot-reloads the Headless Preview and restarts the Lens
- **Symptom:** a long async test (server call ~35 s) silently restarted from scratch.
- **Cause:** editing any project script while the preview runs triggers recompile + Lens reset.
- **Fix:** don't edit project files while waiting on an in-flight Preview test; batch the edits. Unattended alternative to `PreviewInteractTool` (whose first call installs LEAF + opens a modal trust prompt): an editor-only `@input autoTest…` that calls the same press handler on a DelayedCallbackEvent. Turn it off before saving for device.
- **Source:** p1-worldpatch

### 2026-12-10 12:15 [ui][preview] Icon texture first bound mid-session rendered as a grey semi-transparent square
- **Symptom:** a mic icon swapped in via `material.mainPass.baseTex = ICON` on state change (and also a sprite created `enabled=false` and enabled later) showed a grey square (looks like the lowest mip = average alpha) while the icon shown from frame 1 rendered fine.
- **Fix (root cause unconfirmed):** keep every icon sprite enabled from the first frame and switch by alpha (`baseColor.w`), and re-imported the glyph (`graphic_eq`). Also: `Text.worldSpaceRect` logs a deprecation warning in 5.25 → use `layoutRect`.
- **Source:** p1-worldpatch

### ADB to SPECS works on the hotspot (Thu 10 Dec 12:25)
- **Setup:** the glasses and the Mac are both on "Waffle Vision". Glasses `<glasses-ip>:7777` (local copy in `.secrets/specs.env`). `adb connect` works; the device shows as `Snap_stinson`.
- **The shell is restricted:** only `adb shell specs <cmd>` (no pipes or quotes). Useful commands:
  - `specs --no-pager logs --source app --lines 50 [--follow]`: lens print() logs. **Works.**
  - `specs app list` / `app info <id>` / `app start|stop <id>` / `app install <spk>`
  - `specs crash list|show`
  - `specs status` (Developer Mode)
  - `specs device reboot`
- **Script:** `scripts/specs-logs.sh [ip:port] [--follow]`
- On the event Wi-Fi, port 7777 is unreachable (client isolation). Use the hotspot.

### 2026-12-10 12:20 [splats][perf][preview] WorldPatch v1 end-to-end timings (Preview → tunnel → GPU server)
- Per dream (150k splats, 104 KB JPEG): capture 1.01–1.14 s after press #2 (target 1.0 s) | POST roundtrip 24–34 s = server 23–33 s (edit ~12 s, SHARP ~4.7 s, the rest queue/optimise) + upload ~0.5–0.8 s | .spz download 0.6–2.9 s (1.8 MB) | decode 41–286 ms | total 26–38 s.
- JPEG encode (80 → 513 ms) and splat decode (41 → 286 ms) got slower with each live patch (1 → 3 × 150k, CPU sort): watch frame time on device with 3 patches.
- Server timeouts: interrupted Lens runs (hot-reload) leave jobs queued on the server, and the next request then waited >90 s. Client timeout is now 120 s; don't spam requests while testing.
- **Source:** p1-worldpatch

## 2026-12-10 — p1-worldpatch: "click does nothing" was really a Lens reset (read the log before rewiring SIK)
- A human clicking the UIKit "Dream" pill in Preview 1 DID reach the handler: the log showed `press from dock in phase Idle`, then `ASR started`. About 3.7 s later both previews logged `Lens has been reset` at the same moment. No file or compile change caused it. The reset brought back the hint card, which fades after 8 s, so it looked like "click ignored, card fades".
- Check first: `RunAndCollectLogsTool mode:tail` and grep for `press` / `Lens has been reset`. When every preview resets at the same moment, the editor triggered it (scene/asset/save activity), not your input wiring.
- SIK wiring that works for both mouse and hands: create the Collider and the Interactable in onAwake, and subscribe to events in OnStartEvent. For UIKit Buttons use `onTriggerUp`. For a small wrist Interactable, accept both `onTriggerEnd` and `onTriggerEndOutside` as a press, because the pinch or mouse release often drifts off the target.
- Log the input source on every press (`InteractorInputType[e.interactor.inputType]`, e.g. `[WP] press via dock/Mouse`). An auto-test that calls the handler directly does not prove that clicks are wired.

### "No camera frames arrived" on device (WorldPatch v1, Thu 10 Dec 12:27)
- **Problem:** in Preview, camera frames arrive (Default_Color, 91 frames/3 s). On the glasses: 0 frames.
- **Suspected causes:**
  1. Internet + camera + mic in one lens without **Extended Permissions** (SPECS app). The camera is then silently blocked.
  2. Device code requested `Right_Color` and only at the first tap.
- **Fix (v1.2):**
  - Request the camera at lens start.
  - Use `Default_Color`; if 0 frames after 3 s, switch to the other camera id.
  - The error text tells the user to turn on Extended Permissions.
- **REAL CAUSE (device log via adb):** `requestCamera` threw *"Requested dimension (1024) is larger than max supported (756)"*. It wasn't permissions.
- **Fix:** `imageSmallerDimension ≤ 756` on SPECS. Granting camera permission at lens start was enough; Extended Permissions wasn't needed.
- On the device, ASR works ("Can you change this to a jungle?") and right-hand taps reach the button.
- **Lesson:** read the device logs first: `scripts/wifi.sh hotspot` + `scripts/specs-logs.sh`.

### Camera diagnostics + fallbacks on the card (WorldPatch v1.4, Thu 10 Dec ~12:45)
- **On-card debug line** above the status card (`showDebug` @input, default on): camera id, total frames, frames in the last second, ASR state (on/stopping/off), capture path, last camera error. Use this when there's no adb/log access.
- **Capture chain after press #2:** `await stopTranscribing()` (max 2 s) **and** 1 s → (1) a fresh streaming frame (wait up to 1 s more) → (2) device only: a `CaptureSession` still → (3) the "preCapture" frame frozen at press #1, **before** ASR starts, shown on the card as "(photo from start)" → (4) an error that lists the paths tried and the frame counts (total / at press 1 / after press 2).
- **CaptureSession API (verified in StudioLib.d.ts, LS 5.25):**
  - `getCameras()` → `CameraInfo{type: CameraType.Rgb, facing, getStreams()}` → `StreamInfo{operation: Operation.Capture, imageFormat: ImageFormat.Jpeg|Yuv420|Y8}`.
  - Then `new CameraModule.StreamConfig()` (`stream`, even `outputWidth`/`outputHeight`) → `createCaptureSession().start(cfg)`, which returns `Result.Success` → `await capture()` → `Frame{texture, imageData (= the JPEG file when the format is Jpeg)}`.
  - `encodeTextureAsync` is OK right after `capture()` resolves. `createFromTexture` throws there.
  - Limit: one streaming session plus one capture session per lens. `getCameras()` returns `[]` in Preview.
- **Editor test switch:** `testPreCaptureInEditor` ignores fresh frames so fallback (3) runs in Preview. Verified end-to-end (patch placed).
- **Caveat:** two Previews plus the glasses posting at the same time → Cloudflare 502 and splat download timeouts. Run one client at a time.

### WorldPatch device quality (Thu 10 Dec ~13:10)
- **Reported on glasses:** lag, holes, blurry, doesn't match reality.
- **Measured:**
  - The edit (Qwen) is geometrically faithful: ORB homography between input and edit shifts only 2–11 px of 1184. The edit isn't the mismatch cause.
  - Holes came from importance top-k after the change mask.
  - Blur: the SPECS colour camera is max 756 px and very wide (fx≈570 px @1008 ≈ 83° hfov).
- **Server fixes:**
  - Change mask: thr 0.15, blur 4, open 7 / close 35/21, plus `binary_fill_holes`.
  - Even pixel-grid subsampling, keeping the highest-opacity splat per cell, with kept splats scaled up by ~cell px to close gaps.
  - Device photo test: 27% changed → 58k splats, total ~19 s.
- **Open suspect for the mismatch:** the lens uses head rotation + camera position only, not the colour camera's extrinsic rotation. Next idea: a "projected image" mode (edited image projected from the capture pose) for sharpness.

### Lens FX: 2500-tile photo grid animated in one mesh (Thu 10 Dec 14:30)
- **Approach:** one MeshBuilder with 2500 quads (10k verts, layout pos3+normal3+uv2, UInt16 indices) and the `WP_Sprite.mat` clone.
  - Per frame: `eraseVertices(0, n)` + `appendVerticesInterleaved(reusedArray)` + `updateMesh()`. This works in Preview and keeps the indices; one native call instead of 10k `setVertexInterleaved`.
- **Tile targets:** the server returns a 50×50 median-depth grid of the kept splats (opencv metres, server intrinsics).
  - Tile target in the splat-holder frame = (100·kx·x, −100·ky·y, −100·z), the same transform as the splat object (rotated 180° about X, scaled 100·kx/ky).
- **Downloads behind the API key:** `fetch` bytes, then `Base64.decodeTextureAsync(Base64.encode(bytes))` (`makeResourceFromUrl` can't send headers).
- **Preview gotcha:** mouse clicks on the Preview didn't reach our UI. Use the controller's "Auto Test In Editor" input (editor-only) to drive press #1/#2.
- **Restarting the GPU server while someone tests on device gives them 503s:** announce restarts.

### MeshBuilder per-frame rewrite is ~9x slower on SPECS than on the Mac (p1-worldpatch, 2026-12-10)
- **Problem:** A 100x100 tile animation (10k quads, 40k verts, eraseVertices + appendVerticesInterleaved + updateMesh every frame) ran at 11.9 ms/frame in Preview but **105 ms/frame on SPECS** (~10 fps).
- **Fix:** Use a 50x50 grid for the flying tiles (3 ms in Preview), and a continuous (M+1)^2 surface (M=40) for the waiting waves. Budget roughly 9x the Preview cost on the device. For more pieces, move the animation into a vertex shader.
- **Tip:** Copy device logs by selecting lines in the Logger, then cmd+A and cmd+C, then run `pbpaste` in Bash. The Logger truncates long lines on screen.

### Layered sprites: set render order, or the base disc covers the icons (p1-worldpatch, 2026-12-10)
- **Problem:** On the new watch face, the sparkle sprite and the title Text were invisible, while other sprites on the same face (pill, mic) showed. Transparent quads with depthWrite=false are sorted by distance, so the dial was sometimes drawn last, on top of them.
- **Fix:** Set the draw order explicitly with `visual.setRenderOrder(n)`: dial, then decorations, then Text (`text.setRenderOrder`).
- **Also:** `@input` defaults in TS don't change an existing scene. The scene keeps its saved value (diameter 4.2), so change it in the Inspector.

### CaptureSession still photo crashes the lens on SPECS; device ASR returns empty (2026-12-10, p1)
- **Problem:** v2.8 crashed natively right after the prompt caption, before the 2D photo. No JS exception, and the glasses then hang in the main menu.
  - Separately, the on-device ASR returned "" every time, so the new "nothing understood → try again" check blocked every dream.
- **Cause:** the CaptureSession still path (still-first capture) is untested on device. Disabling it (`USE_STILL_FIRST=false`, back to the stream frame) fixed the crash.
  - The ASR transcript is empty on device (here on the hotspot); the server Whisper had been doing the work all along.
- **Fix:**
  - Capture with the stream frame.
  - With an empty device transcript, still upload the recording. The server returns 422 only if Whisper is empty too, and the app then shows "try again".
- **Debug tip:**
  - Live logs: `adb connect <ip>:7777`, then `adb shell specs --no-pager logs --source all --follow`. No pipes/quotes inside `adb shell`.
  - Logs are cleared on reboot.
  - Lens Studio's logger only shows the first line when Mac and glasses aren't on the same Wi-Fi.

### Splat fade, depth cut-off and portal wipes (2026-12-10, p1)
- **Fade:** scaling the splat pivot to "fade" looks wrong in AR, because it breaks the real-world scale. Instead, `Gaussian Splatting.graphShader` now has an `opacity` float param (GSplat Color × opacity, premultiplied blend), and each patch uses `SPLAT_MAT.clone()`.
  - The material needs the property, otherwise it defaults to 0 and the splats are invisible: add `opacity: {typeIdx: 1, value: 1}` under Properties in `WP_Splat.mat`.
- **Holes in dreams far away:** the lens sent `max_depth_m=10`, so in a big hall the back half of a playground (7–15 m) was cut away.
  - Diagnose with the job's `depth_grid` vs `_mask.png`: empty cells inside the mask = depth-cut. Now 30 m.
- **Lost portals:** a quick tap (<0.35 s) on the watch called `clearAll()`, which also removed the portals. Accidental wrist taps did this, so the next dream took a new photo. The quick tap now only cancels.

### Live wake-phrase ASR with Parakeet on the GPU server (2026-12-10, p1)
- **Route:** `POST /transcribe` with `live_session=<id>` (+ `busy=1`, `reset=1`) and `audio` = raw s16le 16 kHz mono chunk (~0.5 s).
  - Returns `{state, partial, event: wake|dream|cancel|null, text, rms, ms}`.
  - It reuses the route the 8188 proxy already forwards, so no proxy restart is needed.
- **Model:** `nvidia/parakeet-ctc-1.1b` via `transformers` 4.57 `ParakeetForCTC`, fp16, no NeMo.
  - Loads in ~7 s once cached.
  - Lower-case output without punctuation; the wake regex expects that.
- **Wake and end:** energy VAD; idle = only when there was speech in the last 4 s. Ends after ≥2 words + 1.3 s of silence; cancels after 7 s without words.
- **Latency:**
  - Warm: ~30–70 ms per chunk on the server, but ~600–900 ms during the first minute after a restart, while the other models load.
  - Mac → cloudflared tunnel round trip ~650 ms median. The lens should pipeline: send the next chunk (with everything collected meanwhile) when the response arrives.
- **Locking:** its own lock. `/patch` holds `_lock` for ~30 s, so live ASR must not share it.

### Type-check Lens TS without Lens Studio + one-material low-poly dioramas (p1, intro)
- **Problem:** needed to compile-check a new script while Lens Studio MCP was off-limits; and wanted many pastel colours without many materials/draw calls.
- **Fix:** temp tsconfig with `files:[Assets/Scripts/X.ts]`, `include: Cache/TypeScript/lib/LensifyTS/Declarations/**/*.d.ts`, `types:[]`, `lib:[es2021]`, then `npx -y -p typescript@5 tsc -p <cfg>` → real type errors, no LS needed.
  Colours: one procedural palette texture (column = colour*4 + shade) on a clone of `WP_Sprite.mat`; MeshBuilder uv.x picks colour+fake light shade per face → whole diorama shares 1 material (see `WPIntro.ts` `Geo`).
- **ElevenLabs beats:** `/v1/text-to-speech/<voice>/with-timestamps` returns per-character start times → exact animation beat constants (`scripts/gen-intro-voice.sh`).

### Live ASR: more wake phrases, tutorial skip mode, background ambient (2026-12-10, p1, server)
- **Wake phrases** (Parakeet gives lowercase text with no punctuation):
  - Added: i have/had/i'm having a dream (of|about|that), my dream is, i dreamed/dreamt, i'm imagining, i would love / i'd love to see, imagine if, what if, dream of/about, and the mishearing "dream off".
  - Gotcha: in the trailing-preposition alternation, `off` must come before `of` and end with `\b`, otherwise "dream off a park" → "f a park".
- **`mode=tutorial`** on live `/transcribe`:
  - Never wakes or dreams. Event `skip` fires when the last 3 s contain skip / skip it / skip tutorial / skip intro / let's go / I'm ready / get started.
  - The tutorial voice ("…say i dream of… now it is your turn") gives no false skip. `busy=1` still wins.
- **Ambient:**
  - TangoFlux `/ambient`: 10 s loop in 5–6 s warm (first load +9 s, kept on CPU and moved to the GPU per request); GPU ~14.7/24 GB.
  - `/patch` + `ambient_bg=1`: the response includes `ambient_wav_url` (`/files/{job}_ambient.wav`, 16-bit PCM mono 44.1 kHz) and `ambient_pending:true`. The file returns 404 until ready, 7–12 s after the response; poll it. Loop length = min(12, `ambient_seconds`).
  - It takes `_lock` for ~5 s, so a /patch right after can be delayed that much.
- **Gotcha:** a `str.replace(..., 1)` patch on `(OUT / f"{job}.json").write_text` hit `/image-to-splat` first (it would have thrown a NameError). Anchor patches on route-unique lines.

### requireAsset needs a literal path; SPECS FOV is short vertically (2026-12-10, p1)
- **Problem:** the intro's textures showed as a pink checkerboard ("missing texture"), and the "Dream Labs" title never appeared.
- **Cause:**
  - `requireAsset(path)` was called with a *variable* inside a helper. Lens Studio bundles assets only from literal `requireAsset("...")` strings at compile time.
  - The title sat ~42 cm above the diorama, outside the SPECS display. The Preview shows the display bounds as a grey border, and the title was cut above it.
- **Fix:**
  - Top-level `const T_X = requireAsset("../Intro/x.png") as Texture`.
  - Keep head-height UI within about ±25 cm vertically at 1.6 m.
  - A big `Text` (size ≥110) is unreliable: render titles as a PNG sprite (PIL + Futura).
- **Also:** a full-strength colour tint (`baseColor`) on the photo makes everything pink; keep k ≤ 0.5 and fade it out when the real image arrives.

### Live ASR: music voice commands (2026-12-10, p1, server)
- `/transcribe` (live) can now return event `music_off` / `music_on` / `music_up` / `music_down`, in idle (normal) mode and tutorial mode. Never after a wake: dream text stays dream text.
- Order: down → up → on → off, so "turn the music down" isn't read as off. A wake phrase has priority over a music command.
- Dedupe: after firing, the window is cleared (`keep_from(end)`), so the same words never fire twice.
- Variants: "music off / turn (the music) off / stop|mute|kill|pause|no music / silence / quiet please", "music on / turn on / play some / start / unmute / resume / bring back / music please", "louder / quieter / softer / turn down". Mishearings covered: "turn of the music", musik/muzic.
- Tunnel test: each phrase fired exactly once. Backup: `worldpatch_app.py.bak-music`.

### Live ASR: Parakeet CTC mishears dream words; skip never fired in tutorial (p1-worldpatch, 12-11)
- **Problem:** "a clean bath" came out as "the clean bag" / "a clean bed"; "skip" during the intro never produced a server event.
- **Cause:** parakeet-ctc-1.1b is fast but weak on short content words. Tutorial skip cause still unknown (no tutorial transcripts were logged).
- **Fix:** on the `dream` event the server re-decodes the whole utterance with faster-whisper large-v3-turbo (en, beam 5), ~0.3-0.6 s, falls back to Parakeet if /patch holds the lock. Log lines `DREAM parakeet ... -> whisper ...`. Tutorial now logs `TUT heard '...'` once per second, and SKIP_RE accepts skipped/skit/kip/"stop the intro". New voice events `restart` / `full_restart`. Backup: `worldpatch_app.py.bak-restart`.

### MicrophoneAudioProvider: read ALL frames each update, or audio gets chopped when fps drops (p1-worldpatch, 12-11)
- **Problem:** voice "skip" never recognised during the heavy 3D intro; server heard "epepepep", "yup yup yup" at rms 0.0. Outside the intro ASR was fine.
- **Cause:** one `getAudioFrame()` call per UpdateEvent. When the frame rate drops, buffered audio between calls is lost -> choppy PCM.
- **Fix:** loop `getAudioFrame` until it returns 0 samples (guard 32) every update. The lens now logs `mic N samples/s (want 16000), fps F [intro]` every 5 s to verify on device.

### Specs mic is ~silent while the Lens plays loud audio (echo cancellation) (p1-worldpatch, 12-11)
- **Problem:** voice "skip" during the narrated intro never works; the server received full-rate audio but rms 0.0000-0.0005 (digital near-silence). Dream sentences over background music came out garbled even in Whisper ("a think bad").
- **Cause:** the Lens uses AsrModule -> Specs applies the Voice mic profile (echo cancellation + bystander speech rejection). While the Lens' own speaker output is loud, the canceller suppresses the wearer too.
- **Fix:** don't rely on voice while narration plays: pinch (held 0.2 s) skips the intro. Duck music to 15% while listening to a dream; background music 0.05. Lesson: voice commands only work when the Lens itself is quiet.

### SPECS Gaussian splat cost = overdraw + count, NOT sorting (p1-worldpatch, 12-11 night, on-device bench)
- **Measured** (same garden dream, 11 steps): 210k grown splats 192 ms/frame, 345k 162 ms, 630k 133 ms, 975k 277 ms, 1.26M 239 ms, empty 22.6 ms. `GaussianSplattingVisual.skipSorting = true` (with server pre-sorted files) changed nothing (±3 %).
- **Model (fits all 6 points within ~3 %):** `ms = 21.9 + 1.86 * overdraw + 78.7 * Msplats`, overdraw = summed screen footprint of all splats (cutoff alpha 1/255) / image area at the capture camera.
- **Cause of our 3-9 fps:** the server's grid thinning *grew* the kept splats to close gaps -> overdraw 130-200x. Fewer splats were slower than more.
- **Fix:** `/patch perf_budget_ms=65`: gsplat blend weight per splat from 5 viewpoints, pick best weight per device-ms until the budget, then opacity boost a' = 1-(1-a)^2.2 (fills see-through holes for free). Offline at 65 ms: PSNR 27-29 dB vs full set, 1-2.6 % holes; old method ~285-420 ms predicted. Verify with bench v3 (`BENCH_MODE`).
- 1M splats at interactive rates is impossible with the built-in renderer (79 ms per million splats alone). NDK can't help rendering (CPU modules only).

### OpenRouter per-KEY limit blocks image edits before the account is empty (p1-worldpatch, 12-11 03:00)
- **Symptom:** every Gemini image edit returns `402 This request requires at least $1.00 in balance for image or video output`, although the account still has ~$14 credit.
- **Cause:** the API key has its own spending limit ($5). `limit_remaining` was $0.80, and image output needs >= $1.00 remaining *on the key*.
- **Fix:** OpenRouter > Keys > edit the key's limit (or remove it). Check with `GET https://openrouter.ai/api/v1/key` (`limit_remaining`). The server's local Qwen fallback is not loaded (`edit_loaded: false`), so without this every dream fails.
- **Update 04:00:** cost is now computed with the *final* opacity (after boost + soft-edge mask), so `pred_ms` equals the cost of the written file (was ~5-20 % optimistic). Faint soft-edge splats (mask weight < 0.05) are dropped. Without the gsplat sidecar a proxy importance `alpha_final * sqrt(footprint px)` runs the same loop: PSNR 23.0 at 65 ms vs old grid 22.8 at 286 ms (linear footprint proxy: 16.7, avoid).
- **Tested, no gain (04:10):** pruning needle splats (SHARP output has none with axis ratio > 10) and growing all splats 1.15x/1.3x before selection (PSNR -0.7 to -3.8 dB, more holes). Keep: knapsack on raw splats + opacity boost.
- **Importance viewpoints (04:20, offline, 3 scenes, 65 ms):** current 5 views within ±25 cm vs 7 views within ±50 cm. Walking views (up to 60 cm off): holes 5.8-6.6 % → 3.3-5.4 % with wide views, but from the capture pose quality drops (bath: PSNR 26.7 → 20.6, holes 2.3 → 7.3 %). Kept ±25 cm: the reveal and the filming happen near the capture pose. Idea for later: weight the capture view higher instead of a plain max.
- **Deployed (04:30):** 10 importance views = the 5 near ones at weight 1 + 5 "walking" views (±50 cm, diagonal) at weight 0.5, max over views. Walking holes 5.8/6.5/6.6 % → 3.9/5.5/5.1 %, capture view −0.3..−0.6 dB. Selection takes ~0.85 s per dream.

### Splat shader-graph params read back `undefined` unless declared in the .mat (p1-worldpatch, 12-11 night)
- **Problem:** custom `reveal`/`hand0` params on the Gaussian Splatting graph: splat invisible, `mainPass.reveal` = undefined at runtime.
- **Cause:** the `.mat` file's `Properties` list didn't contain the new graph params.
- **Fix:** add each param to the `.mat` Properties (typeIdx 1 float, 4 vec3, 5 vec4). Code nodes DO work in splat graphs at the Vertex stage (outputs to WorldPosition + FinalColor): per-splat FX on the GPU, no CPU cost.

### Hand-editing `.graphShader` YAML: keep the block indent; avoid `pow()` on negatives (p1-worldpatch, 12-11 night)
- Every GLSL line inside `String: |-` needs the 12-space indent + tab, or LS says "file is not a valid graph" and the material renders magenta-checkered.
- `pow(x, 2.0)` with negative x is undefined in GLSL (filled the whole disc on the laptop GPU). Use `x*x`.
- Right after a shader reimport, the first Preview reset can see `material.mainPass == null`: guard uniform writes.

### Preview mouse on a Specs project = InteractionKit MouseInteractor + Touch events (p1-worldpatch, 12-11)
- In the Specs Preview, mouse clicks fire `TouchStartEvent`/`TouchEndEvent`, and `InteractionManager.getInstance().getInteractorsByType(InteractorInputType.Mouse)[0]` gives `startPoint`/`direction` of the cursor ray. Use them as a fake fingertip for hand-only effects (`Assets/Scripts/WPMouse.ts`).
- `CapturePanelScreenshotTool` with `outputPath` reports "saved" but does NOT create a missing folder: mkdir first.
- Headless Preview on a Latitude 5410 (i5, no dGPU) runs the full lens at ~6-10 fps (p95 120-260 ms) even in the idle intro: laptop numbers say nothing about the SPECS. Measure on device.

### Splat diorama: scale around the splat's world AABB centre, not a pivot guess (p1-worldpatch, 12-11)
- Scaling the holder transform shrinks a GaussianSplattingVisual crisply (it scales the Gaussians). But scaling around the reveal pivot put off-centre content outside the narrow SPECS view. `GaussianSplattingVisual` extends `MaterialMeshVisual`: `worldAabbMin()/worldAabbMax()` give the real centre and size.

### Comic / hand-drawn look with ONE shader and no extra draw calls (p1-worldpatch, 12-11)
- Ink edges without textures: write per-face edge coordinates into a spare UV set (quads 0..1, triangles barycentric) and draw `1 - smoothstep(w*fwidth(d), (w+1)*fwidth(d), d)`. Pixel-constant width; fade the ink with `smoothstep(0.3, 0.1, fwidth)` or tiny far faces turn solid white.
- "Boil" (redrawn-by-hand feel): quantise time `floor(t*6)` and use it in a small vertex wobble (same position -> same offset, so corners don't crack) and in the ink width.
- Pencil hatching on shaded faces: face normal from `cross(dFdx(posCam), dFdy(posCam))`, diagonal world-space stripes, density from `0.3 - dot(n, light)`. Too coarse/too many lit faces = looks like candy stripes, not pencil.
- On an additive display (SPECS) the "ink" must be cream/white, not black.
- `WP_Comic.graphShader`, `Scripts/WPIntro.ts` (vertex layout pos/normal/uv0 edges/uv1 packed classic colour/color).

### A/B style switch without new shader parameters (p1-worldpatch, 12-11)
- Pass the style in the SIGN of a value the shader already gets: e.g. `show.w` seed >= 0 = comic, < 0 = classic, and read `abs()` wherever the seed is used. One flag in TS (`WPStyle.comic`) and a debug button; no material duplicates, no extra draw calls.
- Shader-graph code nodes: indentation differs per file (some use 1 tab, some 2 after the 12 spaces). Match the file or the edit silently fails your find/replace.
- New materials from the Editor API: `assetManager.createNativeAsset('Material', name, path)` then `mat.addPass(shaderAsset)`, then set blend/depth on the pass.

### [video] Record the Preview even when other windows cover Lens Studio (Windows)
- ffmpeg `-f gdigrab -i "title=<exact LS window title>"` with `-offset_x/-offset_y/-video_size` for the Preview panel keeps recording the window when another app comes to the front (desktop capture does not). Get the title with PowerShell `Get-Process | ? MainWindowTitle -like '*Lens Studio*'`. Add sound afterwards from the lens audio files, timed with the log timestamps (`adelay`, `amix normalize=0`).
