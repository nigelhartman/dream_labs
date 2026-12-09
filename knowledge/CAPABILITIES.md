# Capabilities: Lens Studio Preview vs. real SPECS

Status: ✅ verified working · ❌ verified not working · 📄 from docs, not yet tested · ⏳ to test
Update the Status column when you verify something, and add the date and project.

| Capability | Lens Studio Preview | Needs device? | Status / notes | CLAD skill |
|---|---|---|---|---|
| Scene, 3D content, materials, VFX, shaders | Yes | No | ✅ 2026-12-09 p0-captest (unlit box via VirtualScene) | scene-construction, materials, vfx-graph, shader-graph |
| Hand interaction (SIK pinch/poke/grab) | Simulated with mouse (click = pinch, "Move In Depth") | Real hands on device | ⏳ 2026-12-09 p0-captest: Interactable+Manipulation bind OK; PreviewInteractTool timed out (LS wedged), grab not verified. Preview device must be SPECS 27 | specs-interaction-recipes, specs-preview-interaction |
| UI Kit panels/buttons | Yes | No | ⚠️ 2026-12-09 p0-captest: RectangleButton renders; press not verified. Import from `UIKit.lspkg/...` | specs-build-ui |
| World tracking / placing content in the room | Simulated rooms (Sunlit Room, Plane) | Real room | 📄 | scene-construction |
| World Query hit test (surfaces, semantic floor/table) | `@wearableOnly`; Interactive Preview rooms provide simulated surfaces | Yes, for real surfaces | ✅ 2026-12-09 p0-captest: hits Sunlit Room wall (pos+normal), class=0; ~1 Hz | specs-world-query |
| Depth frames (`onNewFrame`) | ✅ **Fires in Preview (LS 5.25)**, ~30 fps, even without EXPERIMENTAL_API | Real depth: yes | ✅ 2026-12-09 p0-captest (device still needs Experimental API saved) | specs-depth |
| Camera frames | ✅ `requestCamera` + `onNewFrame` work in Interactive Preview (1392×1590, ~30 fps) | Real image: yes | ✅ 2026-12-09 p0-captest | specs-camera |
| Still image capture (`requestImage`) | Throws in editor | **Yes** | 📄 | specs-camera |
| ASR / speech-to-text | No transcript; engine logs `AsrTranscriberLancelot update is null` | **Yes** | ❓ 2026-12-09 p0-captest inconclusive | specs-asr |
| Remote AI (OpenAI/Gemini via Remote Service Gateway), chat | HTTP chat may work in Preview | Realtime/voice: **device only** ("editor preview will lie") | ⏳ not run (LS wedged). No user secrets: RSG v4.0.0 + tokens from LS login | specs-ai-remote-service |
| Internet fetch / HTTP | Works when Preview = SPECS | No | ✅ 2026-12-09 p0-captest httpbin 200 in 85 ms | specs-internet |
| WebSocket | Needs Device Override = SPECS 27 | Mostly device | 📄 | specs-websocket |
| Location / GPS / heading | Fixed stub: lat 51.51 lon -0.12 acc 95 | Real GPS: yes | ✅ 2026-12-09 p0-captest (simulated) | specs-location |
| Spatial audio | Yes (laptop speakers) | Feel on device | ⏳ 2026-12-09 p0-captest: build-sfx WAV in 0.07 s; playback not run | specs-audio |
| Sync Kit multiplayer / colocation | Partial | Real colocation needs ≥2 devices (we have 1 per team!) | ⏳ | specs-sync-kit |
| Snap Cloud (storage/backend) | ⏳ | ⏳ | ⏳ quick-start Thu 15:30 | specs-snap-cloud |
| Bluetooth | No | Yes | 📄 | — |
| Auth Kit | Throws "not supported in editor mode" | Yes | 📄 | — |
| Phone as controller (Mobile Kit) | ⏳ | Yes + phone | ⏳ | — |
| Pause/suspend/foreground lifecycle | ⋮ > SPECS > Request Pause/Suspend | — | 📄 | — |
| Power / heat / real perf | Not simulated | **Yes**: SPECS Monitor | 📄 | specs-capture-perf-trace, specs-lens-perf-optimize |
| AI asset gen (GenerateTexture / GenerateFast3DAssets MCP) | Editor-side | No | ❌ 2026-12-09 p0-captest: texture import failed ("Invalid transition from Immutable to Mutable"), 3D timed out at 61 s. LS was wedged; re-test | build-mesh |
| Automated tests (LEAF scenarios) | Yes, runs in Preview | No | ⏳ 2026-12-09 p0-captest: leaf_status pluginInstalled:false; Leaf.lspkg import got stuck | live-lens-tester agent, specs-leaf-* |
