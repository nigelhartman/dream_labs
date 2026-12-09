# Capabilities: Lens Studio Preview vs. real SPECS

Status: ✅ verified working · ❌ verified not working · 📄 from docs, not yet tested · ⏳ to test
Update the Status column when you verify something, and add the date and project.

| Capability | Lens Studio Preview | Needs device? | Status / notes | CLAD skill |
|---|---|---|---|---|
| Scene, 3D content, materials, VFX, shaders | Yes | No | 📄 | scene-construction, materials, vfx-graph, shader-graph |
| Hand interaction (SIK pinch/poke/grab) | Simulated with mouse (click = pinch, "Move In Depth") | Real hands on device | 📄 Preview device must be SPECS 27 | specs-interaction-recipes, specs-preview-interaction |
| UI Kit panels/buttons | Yes | No | 📄 | specs-build-ui |
| World tracking / placing content in the room | Simulated rooms (Sunlit Room, Plane) | Real room | 📄 | scene-construction |
| World Query hit test (surfaces, semantic floor/table) | `@wearableOnly`; Interactive Preview rooms provide simulated surfaces | Yes, for real surfaces | ⏳ check how much works in Preview | specs-world-query |
| Depth frames (`onNewFrame`) | **Never fires in Preview** | **Yes** | 📄 | specs-depth |
| Camera frames | `getCameras()` returns [] | **Yes** | 📄 | specs-camera |
| Still image capture (`requestImage`) | Throws in editor | **Yes** | 📄 | specs-camera |
| ASR / speech-to-text | No: "never diagnose ASR in Preview" | **Yes** | 📄 | specs-asr |
| Remote AI (OpenAI/Gemini via Remote Service Gateway), chat | HTTP chat may work in Preview | Realtime/voice: **device only** ("editor preview will lie") | ⏳ | specs-ai-remote-service |
| Internet fetch / HTTP | Works when Preview = SPECS | No | 📄 can emulate offline | specs-internet |
| WebSocket | Needs Device Override = SPECS 27 | Mostly device | 📄 | specs-websocket |
| Location / GPS / heading | ⏳ | Likely yes | ⏳ | specs-location |
| Spatial audio | Yes (laptop speakers) | Feel on device | 📄 | specs-audio |
| Sync Kit multiplayer / colocation | Partial | Real colocation needs ≥2 devices (we have 1 per team!) | ⏳ | specs-sync-kit |
| Snap Cloud (storage/backend) | ⏳ | ⏳ | ⏳ quick-start Thu 15:30 | specs-snap-cloud |
| Bluetooth | No | Yes | 📄 | — |
| Auth Kit | Throws "not supported in editor mode" | Yes | 📄 | — |
| Phone as controller (Mobile Kit) | ⏳ | Yes + phone | ⏳ | — |
| Pause/suspend/foreground lifecycle | ⋮ > SPECS > Request Pause/Suspend | — | 📄 | — |
| Power / heat / real perf | Not simulated | **Yes**: SPECS Monitor | 📄 | specs-capture-perf-trace, specs-lens-perf-optimize |
| Automated tests (LEAF scenarios) | Yes, runs in Preview | No | ⏳ | live-lens-tester agent, specs-leaf-* |
