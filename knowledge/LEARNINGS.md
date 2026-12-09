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
