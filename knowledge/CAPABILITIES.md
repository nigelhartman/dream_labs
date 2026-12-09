# Capabilities: Lens Studio Preview vs. real SPECS

Status: ✅ verified working · ❌ verified not working · 📄 from docs, not yet tested · ⏳ to test
Update the Status column when you verify something, and add the date and project.

| Capability | Lens Studio Preview | Needs device? | Status / notes | CLAD skill |
|---|---|---|---|---|
| Scene, 3D content, materials, VFX, shaders | Yes | No | ✅ 2026-12-09 p0-captest (unlit box via VirtualScene) | scene-construction, materials, vfx-graph, shader-graph |
| Hand interaction (SIK pinch/poke/grab) | Simulated with mouse (click = pinch, "Move In Depth") | Real hands on device | ✅ 2026-12-10 p0-captest run 2: `PreviewInteractTool Drag` moved CT_Cube (0,0,-80)→(17.9,9.0,-80) (target was 20,10; the gap is the OneEuro filter lag). Hover, trigger and manipulation events all fire. Preview device must be SPECS 27 | specs-interaction-recipes, specs-preview-interaction |
| UI Kit panels/buttons | Yes | No | ✅ 2026-12-10 p0-captest run 2: `PreviewInteractTool Pinch` → onTriggerDown + onTriggerUp ("PRESSED"). Import from `UIKit.lspkg/...` | specs-build-ui |
| World tracking / placing content in the room | Simulated rooms (Sunlit Room, Plane) | Real room | 📄 | scene-construction |
| World Query hit test (surfaces, semantic floor/table) | `@wearableOnly`; Interactive Preview rooms provide simulated surfaces | Yes, for real surfaces | ✅ 2026-12-09 p0-captest: hits Sunlit Room wall (pos+normal), class=0; ~1 Hz | specs-world-query |
| Depth frames (`onNewFrame`) | ✅ **Fires in Preview (LS 5.25)**, ~30 fps, even without EXPERIMENTAL_API | Real depth: yes | ✅ 2026-12-09 p0-captest (device still needs Experimental API saved) | specs-depth |
| Camera frames | ✅ `requestCamera` + `onNewFrame` work in Interactive Preview (1392×1590, ~30 fps) | Real image: yes | ✅ 2026-12-09 p0-captest | specs-camera |
| Still image capture (`requestImage`) | Throws in editor | **Yes** | 📄 | specs-camera |
| ASR / speech-to-text | No transcript; engine logs `AsrTranscriberLancelot update is null` | **Yes** | ❓ 2026-12-09 p0-captest inconclusive | specs-asr |
| Remote AI (OpenAI/Gemini via Remote Service Gateway), chat | HTTP chat may work in Preview | Realtime/voice: **device only** ("editor preview will lie") | ⚠️ 2026-12-10 run 2: RSG installs. Token generation from ExecuteEditorCode works (SNAP/OPENAI/GOOGLE all 200 in 1.2 s, no user secrets). But the install opens a **modal plugin-trust prompt (RemoteServiceGatewayToken)** that blocks asset import, so the chat call hasn't run yet | specs-ai-remote-service |
| Internet fetch / HTTP | Works when Preview = SPECS | No | ✅ 2026-12-09 p0-captest httpbin 200 in 85 ms | specs-internet |
| WebSocket | Needs Device Override = SPECS 27 | Mostly device | 📄 | specs-websocket |
| Location / GPS / heading | Fixed stub: lat 51.51 lon -0.12 acc 95 | Real GPS: yes | ✅ 2026-12-09 p0-captest (simulated) | specs-location |
| Spatial audio | Yes (laptop speakers) | Feel on device | ✅ 2026-12-10 p0-captest run 2: AudioComponent + build-sfx WAV: `play()` → isPlaying=true, onFinish after ~0.2 s | specs-audio |
| Sync Kit multiplayer / colocation | Partial | Real colocation needs ≥2 devices (we have 1 per team!) | ⏳ | specs-sync-kit |
| Snap Cloud (storage/backend) | ⏳ | ⏳ | ⏳ quick-start Thu 15:30 | specs-snap-cloud |
| Bluetooth | No | Yes | 📄 | — |
| Auth Kit | Throws "not supported in editor mode" | Yes | 📄 | — |
| Phone as controller (Mobile Kit) | ⏳ | Yes + phone | ⏳ | — |
| Pause/suspend/foreground lifecycle | ⋮ > SPECS > Request Pause/Suspend | — | 📄 | — |
| Power / heat / real perf | Not simulated | **Yes**: SPECS Monitor | 📄 | specs-capture-perf-trace, specs-lens-perf-optimize |
| AI asset gen (GenerateTexture / GenerateFast3DAssets MCP) | Editor-side | No | ✅ 2026-12-10 p0-captest run 2: GenerateTexture + GenerateFast3DAssets ("a green apple"), run in parallel, took ≈48 s total. Both imported (FileTexture 1 MB; GLB 4.3 MB → ObjectPrefab + mesh + material). The run-1 failures were caused by the modal dialog | build-mesh |
| Automated tests (LEAF scenarios) | Yes, runs in the **visible Preview 1 panel** | No | ✅ 2026-12-10 run 3 (P8): `p8_button_press` PASSED (1.3 s). Resume + refresh Preview panel 0 first, or list/run time out | live-lens-tester agent, specs-leaf-* |
| Physics slow motion (bullet time) | `Physics.getRootWorldSettings()`: `slowDownTime` (smooth), `slowDownStep` (discrete), `simulationRate` (30–240 Hz) | Feel on device | ✅ 2026-12-10 run 3 (P1): runtime writes apply live; `slowDownTime=4` → 3.6× slower, `=10` → 10×, back to 1 instantly. Also per custom `WorldComponent`. Needs a real WorldSettingsAsset (physics skill action). Watch `relativeSpeedLimit=0.5` cap (~300 cm/s for a 10 cm ball). See PROBES-REPORT.md | physics |
| Preview video recording (by the agent) | Editor API `LensPreview.recordVideo(ms)` → `Video.save(path)` / `toMp4Bytes()` | No | ❌ 2026-12-10 run 3 (P7): a fresh LensPreview has `device=null` → `pauseReason=RenderFailed`; recordVideo rejects ("Preview video recording was cancelled because Preview state changed"). `setTimeout` never fires in ExecuteEditorCode. Record on the device / with the macOS screen recorder | — |
| Pseudo-haptic weight (spring-lag visual on a SIK proxy) | Yes | Feel on device | ✅ 2026-12-10 run 3 (P2): mass 10 lags 13.7 cm vs 3.3 cm for mass 1 (same drag) + sag | specs-interaction-recipes |
| Runtime mesh generation / fracture / slice (MeshBuilder + bodies) | Yes | Perf on device | ✅ 2026-12-10 run 3 (P3): 30 Voronoi pieces in 3–4 ms (Mac), 200 in 42 ms; spawn-frame spike grows with N. Keep ≤30–40 pieces on SPECS | mesh-builder-scripting, physics |
| Transform record + rewind | Yes | No | ✅ 2026-12-10 run 3 (P4): 90 frames × 30 pieces, reversed playback, 0.00 cm error | — |
| Gaussian splats (`.ply` → GaussianSplattingAsset/Visual) | ✅ renders (CPU sort) | Perf: **yes** | ✅ Preview 2026-12-10 run 3 (P5): 3000-splat .ply imported in 67 ms, renders. .spz etc. not supported → convert to .ply. No documented SPECS splat budget | — |
| Image marker tracking (`MarkerTrackingComponent` + Image Marker) | ✅ with Multimedia input = marker image/video | Real range/FOV: yes | ✅ Preview 2026-12-10 run 3 (P6): found at frame 4. Docs: supported on Spectacles. Object auto-disables while lost | — |
| QR / barcode decoding | ❌ no built-in | — | ❌ 2026-12-10 (P6 research): only DIY (jsQR on camera frames, NDK) or use image markers | specs-camera |
| Native code (SPECS NDK) | ❌ editor Preview ("native library runtime load is simulator-only"); ✅ **Live Preview Simulator** loads the `.dylib` | `.so` on device | ✅ Simulator 2026-12-10 run 3 (P9): ping, native SpecsCamera stream 640×480@30 and C++ HSV blob detection (0.03 ms/frame) all run. `RunAndCollectLogsTool previewName:"Simulator"`. Device ⏳ | specs-ndk |
