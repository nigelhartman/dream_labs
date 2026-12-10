# Overnight plan (orchestrator), 10 Dec 01:30

Running:
- [ ] GPU agent: 3D gen (done), SHARP, edit model(s) + comparison, faster-whisper STT, splat optimization, /patch API, 3 demo patches → recordings/worldpatch/, HOWTO-GPU-3DGEN.md (Benchmarks)
- [ ] Run 4 (LS, p0-splatlab): optimizer script, import/orientation, RUNTIME loading (or a custom additive renderer), capture-pose anchoring, swipe + dissolve + particles + SFX, demo mode → SPLATS-REPORT.md
- [ ] Research agent: anchors/custom locations/multi-device/GPS/map/wrist UI/Bitmoji/voice/camera/backend → RESEARCH-WORLDPATCH.md

Added 02:10 (Nigel): edit via Gemini/OpenRouter tomorrow (pluggable provider) · ambient sound per patch · proximity fade
(leave radius X → splat fades out, only the creator's Bitmoji remains; re-enter → dream fades in + the creator's ORIGINAL VOICE plays, spatialized) ·
small animated creatures (agent-chosen meshes + behaviors: butterflies etc.) · bright-for-glasses prompt wrapper + dark-splat pruning.
GPU agent got: bright A/B, dark pruning, /ambient, /scene-agent + creature GLBs.

Next (after run 4, LS is single-instance):
- [ ] Run 5 (LS): proximity fade + Bitmoji placeholder + voice playback; creature behaviors (flutter_wander etc.) on GLBs; ambient loop spatial audio;
       wrist-watch card (left wrist) → 2D map panel (static tiles + markers), GPS→ENU AR pins with distance labels,
      LocationService/heading in Preview, AnchorModule save/restore test, Custom Locations API check, Bitmoji/user name API check,
      ASR code path + mic → WAV upload to /transcribe (Preview), camera still capture → base64 upload to /patch end-to-end in Preview.
- [ ] End-to-end: Preview camera frame → /patch on GPU (via ssh tunnel localhost) → splat loaded at runtime → anchored. Record it.
- [ ] Screen recordings: `screencapture -v -V <s> -R x,y,w,h file.mov` of the LS Preview panel (demo modes). + PNG screenshots.
- [ ] Proposal PDF (pdf skill): concept, architecture, comparisons (edit models, STT, splat sizes, renderer), anchoring strategy,
      what to build / fake / vision, decisions for Nigel, risks, timeline Thu/Fri, screenshots. → WorldPatch-Proposal.pdf in repo root.
- [ ] MORNING.md final + commit everything (check no tokens).
- [ ] Flag: "built from scratch at the event" rule → tonight = research/tooling; rebuild the product at the event or ask the organizers.

Project #2 "Reality Knife" (Nigel 02:15): a hand-held knife, drag along the real world mesh → dynamic cuts (crossings union, holes grow, edges peel) reveal
an alternate reality with the same room dimensions (World Labs from a room capture, OR ours: restyle the photo → projective texture on the world mesh / SHARP splat), plus spatial sound (suction/wind + other-world ambience).
- [ ] Research agent → RESEARCH-REALITY-KNIFE.md (running)
- [ ] Run 6 (LS, p0-knifelab): probes from the research: world mesh in Preview, blade tip contact → cut polyline, ribbon hole mesh growing,
      union of crossing cuts, second camera RT portal sampling, projective texture of an image from the stored camera VP onto the mesh, audio by hole area. Record a demo.
- [ ] Proposal PDF gets a section "Project 2: Reality Knife" (feasibility + comparison with WorldPatch).
