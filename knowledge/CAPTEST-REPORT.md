# Capability test report: p0-captest (2026-12-09, LS 5.25.2, SPECS Base Template)

Agent: Claude Code (Opus) with ls-clad + the lens-studio MCP. Preview: hidden "Headless Preview", device **SPECS 27 (stereo)**, Interactive room **Sunlit Room**.
Test scripts: `projects/p0-captest/Assets/Scripts/CapTests/*.ts`, all under the scene root `CapTests` (one child per test). Log prefix `[CAPTEST <name>]`.

**Big caveat:** about 25 min in, Lens Studio got stuck in a never-ending asset operation. This happened right after the first `PreviewInteractTool` call, which auto-installed `AiPreviewAgentInspect/Interact.lspkg` + `Leaf.lspkg` + "Bitmoji 3D". After that, recompile, save, texture import, interaction and runtime queries all time out. Tests 2, 3, 6, 11–14 are therefore **incomplete, not disproven**. Fix: restart Lens Studio, then re-run them (see "Re-run" below).

| # | Test | Preview result | Needs device? | Exact error / notes | Time |
|---|---|---|---|---|---|
| 0 | Setup: SPECS 27 + Sunlit Room | ✅ | No | `PreviewPanelTool setConfig deviceCategory=stereo inputType=Interactive sourcePath=<scenes[]>`. Set **both** the panel (`index:0`) and the hidden Headless Preview: MCP tools use the headless one by default. | 3 min |
| 1 | Magenta box 80 cm in front | ✅ | No | Box mesh preset + Unlit material at (0,0,-80), scale 10 → about 10 cm cube, clearly visible. One `VirtualScene apply` created the mesh, the material and 8 test objects. | 5 min |
| 2 | SIK grab (Interactable + InteractableManipulation) | ⚠️ Partial | Real hands: yes | Components are created at runtime and the listeners bind (`[CAPTEST sik] listeners bound`). The runtime query finds `CT_Cube` with Interactable + InteractableManipulation. **`PreviewInteractTool` Drag/Pinch → "The operation timed out."** (×4, by uniqueId, by name and by worldPosition). The first call installs the AiPreviewAgent helper + Leaf (~20 s of texture compression) and then wedges the editor (see caveat). We never got to verify that the position changed. | 15 min |
| 3 | UIKit button | ⚠️ Renders; press not tested | No | `RectangleButton` created from code and rendered ("CAPTEST" pill, `onInitialized` fired). The press could not be driven because of the same Interact timeout. | 3 min |
| 4 | World Query hit test | ✅ | Real surfaces: yes | **Works in Preview against the simulated room.** Camera-forward ray: `HIT pos={0,-104.7,-492.6} normal={-0.02,0.0001,0.9998} class=0`. Steeper "down" ray: `NO HIT` (outside the depth FOV). `options.classification=true` accepted; class = 0 (None) on the wall. ~1 Hz results. | 5 min |
| 5 | Internet fetch httpbin | ✅ | No | `status=200 ms=85`. `isInternetAvailable=true`. Log line "HttpsOpenService for Wearable platform only" is harmless. | 2 min |
| 6 | Remote AI (RSG) | ⏸ Not run | Chat: probably works in Preview; realtime/voice: device | **No user-supplied secrets needed.** Install "Remote Service Gateway" v4.0.0 (Asset Library id `6t4hhnuVFexlUIGORHNqEJ`). Its `RemoteServiceGatewayToken` plugin generates SNAP/OPENAI/GOOGLE tokens from the signed-in LS account (CLAD `specs-ai-remote-service` does this through ExecuteEditorCode). Installing adds a `RemoteServiceGatewayExamples` prefab to the scene. Not installed, because LS was wedged. | 3 min |
| 7 | Camera frames (CameraModule) | ✅ **(surprise)** | Real image: yes | `requestCamera` OK; texture is 0×0 at first, then `onNewFrame` fires about 30/s at **1392×1590** (the simulated room view). CAPABILITIES said `getCameras()` returns []; that's wrong for LS 5.25 Interactive Preview. | 2 min |
| 8 | Depth frames (DepthModule) | ✅ **(surprise)** | Real depth: yes | `createDepthFrameSession()` + `start()` → `onNewFrame` fired, 91 frames in 3 s. This works **without** `EXPERIMENTAL_API` in `.esproj`. The docs say "never fires in Preview"; that's outdated for 5.25. On device you still need Experimental API *saved* in `.esproj`. | 2 min |
| 9 | ASR | ❓ Inconclusive | **Yes** | `startTranscribing` doesn't throw, and no error callback fired. Engine log: `E [AsrTranscriberLancelot] update is null` + `GrpcStreamCallback Failure: CANCELLED`. No transcript (nobody spoke into the Mac mic). Treat as device-only. | 2 min |
| 10 | Location | ✅ (simulated) | Real GPS: yes | `getCurrentPosition` → `lat=51.51 lon=-0.12 acc=95` (a fixed London stub, ~2 s). | 2 min |
| 11 | Audio SFX | ⚠️ WAV made; playback not run | Feel on device | `build-sfx` (`sfx_presets.uiBlip`) → `Assets/GeneratedSFX/captest_ping.wav` (7.8 KB, 0.09 s) in **0.07 s**, fully local. `CapTestAudio.ts` was written but never imported or compiled (LS wedged), so it isn't in the scene yet. | 4 min |
| 12 | AI asset gen | ❌ Blocked | No | **GenerateTexture**: the server returned in about 6 s. The import then failed: `Image CapTestTexture.png resized to 1x1` → `Task "Importing CapTestTexture.png" Failed: Invalid transition from Immutable to Mutable. You cannot change model in Observers. Use Validators instead.` Only the `.meta` is left. **GenerateFast3DAssets** ("green apple"): MCP call `The operation timed out.` after 61 s, and nothing landed in `Assets/CapTest3D`. No login/credit prompt was seen (user was signed in). Both need a healthy LS to judge fairly. | 5 min |
| 13 | LEAF | ⏸ Not run | No | `leaf_status` → `pluginInstalled:false`, "Install or update the Leaf package to 4.0.0+ … check that the LEAF plugin is enabled and trusted in Plugin Manager". `Leaf.lspkg` was auto-added by the AiPreviewAgent install but never finished importing. | 2 min |
| 14 | Triangle / draw stats | ⏸ Partial | Real perf: yes | Edit scene: 129 objects, 7 RenderMeshVisuals (1 test cube + SIK visuals), 0 Image, 0 Text (runtime adds 1 Text + 1 UIKit button). The runtime stats query timed out. Next time, use `specs-capture-perf-trace` / the Preview's stats overlay. | 1 min |

## Device test checklist for tomorrow (one session, ~15 min)

1. Restart Lens Studio, open `projects/p0-captest`, connect SPECS (check "Connected via WiFi", not Cloud). Push with `RunAndCollectLogsTool previewName:"Specs"` or Preview → Send to Device.
2. **Permissions combo:** this lens mixes Internet + Camera + Location + Mic. Check whether the device refuses or limits it. Internet disables camera/location/audio unless you use Extended Permissions / Experimental API. Note what each `[CAPTEST …]` line logs. If the lens blocks, disable `CT_Internet` and push again.
3. Cube: is it visible ~80 cm ahead, and how bright is magenta on the waveguide? Pinch-grab the cube with a real hand and move it. Logs should show `manipulationStart/End` with the new pos.
4. Press the UIKit "CAPTEST" button → `[CAPTEST uikit] button PRESSED`.
5. World Query: look at the floor and a table. Does `class` become Ground (needs Experimental API on)?
6. Camera: frame size on device (expect a different resolution than 1392×1590).
7. Depth: first enable Project Settings → Experimental API **and save** (check that `grep -A3 lensDescriptors p0-captest.esproj` shows EXPERIMENTAL_API). Then `frames after 3s` > 0?
8. ASR: say "hello SPECS" within ~5 s of launch → `[CAPTEST asr] update final=true text=…`.
9. Location: real lat/lon (Brussels ≈ 50.85, 4.35), accuracy and time to first fix.
10. Audio: is the ping audible (once `CT_Audio` is wired up, see Re-run).

## Re-run after restarting Lens Studio (agent, ~15 min)
- `RecompileTypeScriptTool`, then create `CT_Audio` with `Scripts/CapTests/CapTestAudio.ts` under `CapTests`.
- Retry `PreviewInteractTool Drag name:"CT_Cube" worldPosition:{20,10,-80}` and `Pinch name:"CT_Button"`, now that the helper + Leaf are already installed.
- Retry `GenerateTexture`, `GenerateFast3DAssets` and `leaf_status`. Install RSG, then do one `OpenAI.chatCompletions` call.

## Agent workflow tips
- **Fastest loop that worked:** write the TS files → `RecompileTypeScriptTool` → one `VirtualScene apply` (assets + objects + ScriptComponents) → `RunAndCollectLogsTool` (`quietWindowMs:-1`, `maxWindowMs:8000`) → `CapturePanelScreenshotTool` (inline). Tests 1, 4, 5, 7, 8, 10 all came back in a single 8 s log run.
- Router gate in one `ExecuteEditorCode` call (project path + `isAuthorized` + `targetPlatform`). Then skip the builder agent for test/probe work.
- **Package names in LS 5.25 template:** `InteractionKit.lspkg` and `UIKit.lspkg` (v4.0.0). CLAD skill snippets still import `SpectaclesInteractionKit.lspkg/...` / `SpectaclesUIKit.lspkg/...`, which gives TS2307. Rewrite the import prefix.
- `CapturePanelScreenshotTool outputPath` into a folder that doesn't exist reports success but writes nothing. Use inline capture.
- MCP preview tools default to the hidden **Headless Preview**, which has its own config. `setConfig` it too, not just panel 0.
- ⚠️ **First `PreviewInteractTool` call installs AiPreviewAgent + Leaf + Bitmoji 3D packages into the project, and here that wedged LS** ("Synchronization is already in progress" / "Cannot save project while an asset operation is in progress"). Do it once at the start of a session, before other work, and expect a restart.
- The LS log is full of `adb devices failed … Address already in use` (adb daemon conflict on port 5037). It's harmless for Preview, but it buries real errors. Filter for `[CAPTEST`.
- VirtualScene assets with no path land in the `Assets/` root (`CapTestBox.mesh`, `CapTestMagenta.mat`).
- Reading CLAD skill files directly (Grep in `~/.claude/plugins/cache/ls-extensions/ls-clad/1.0.0/skills/<skill>/SKILL.md`) is cheaper than loading 10 skills.
