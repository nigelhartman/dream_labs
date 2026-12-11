# Night audit: every request vs what is actually in the lens (12-11, updated 05:00)

Legend: **DONE+P** = in code and seen working in Lens Studio Preview (screenshot) · **DONE** = in code, compiles, ran
without errors, not visually confirmed · **PART** = partly · **NO** = not done. Nothing is verified on the SPECS yet.

| # | Request | Status | Where / evidence |
|---|---------|--------|------------------|
| 1 | Procedural portal shader | DONE+P | `WorldPatch/Materials/WP_Portal.graphShader` (ink double-stroke boiling at 8 fps, halftone glow, swirl), `WPPortals.ts`. `docs/perf/night_portal.jpg` |
| 2 | GPU animations for all 6 steps, comic outline + 3D particles | DONE+P (mostly) | 1 intro: voice orb (`WPVoiceOrb.ts`). 2 voice captured: comic burst (`WP_StageFx` live 0). 3 capture: viewfinder brackets + shutter flash (`WP_StageFx` live 1). 4 dreaming: comic visitors (`WP_Visitor.graphShader`). 5 dream: GPU reveal wave + breathing + hand rainbow/drag (splat graph). 6 save: particle flight + diorama. `docs/steps/` |
| 2b | "4.5" | DONE | the reveal (photo tiles fly -> splat wavefront) + one-time voice tweak offer |
| 3 | Waiting image interactive | DONE+P | fingertip dents + ripples (existed), now also mouse click in Preview (`WPDreamFx.senseTouch`), plus tappable visitors |
| 4 | Splat interactive, colour animation under the hand | DONE+P | `Gaussian Splatting.graphShader` code node: eye->fingertip ray cone pushes splats, rainbow ripples; hand velocity drags splats. `docs/perf/night_splat_touch.jpg`, `docs/steps/5_dream_touch.jpg` |
| 5 | Splat more beautifully animated | DONE+P | reveal wavefront with glowing band, breathing drift, flight sparkle |
| 6 | Ending: splat -> miniature diorama = "dream saved" | DONE+P | `WPSplatPatches.miniature()`: particle flight, centred on splat AABB, turning on a ring pedestal, chime, caption. `docs/steps/6_saved_diorama.jpg` |
| 7 | 3-sentence voice tutorial + MaryAnn suggestion | DONE (voice) / NO (MaryAnn recording) | `Intro/intro_voice.mp3` 14.7 s, script for MaryAnn in `docs/VOICE-SCRIPT.txt` (needs her recording) |
| 8 | Voice orb with angelic hum | DONE+P | `WPVoiceOrb.ts`, `GeneratedSFX/orb_hum.wav`. `docs/perf/night_voice_orb.jpg` |
| 9 | One voice tweak, then share, audiovisual completion | DONE (needs server to run end to end) | `WPController.offerEnd/saveDream`; demo path shows the save + caption |
| 10 | 3 ambient beds from the prompt | DONE (heard only via log "ambience: nature") | `amb_nature/city/bar.wav`, `pickAmbience()` |
| 11 | Keep the diorama intro | DONE+P | untouched apart from the shorter voice |
| — | Procedural bird / helicopter | DONE+P | the step-4 visitors are a flapping bird x2 + a helicopter (one shader, `live` 0/1) |
| — | No flat sprites: GPU particles + shaders | DONE (portal, orb, diorama) / NEXT (intro sparkles+clouds, save burst) | `WPGpuParticles.ts` (N quads in one mesh, moved + camera-faced in the vertex shader, 1 draw call): `WP_Leaves.graphShader` = comic ink leaves swirling round you (circular + diagonal) at the portal; `WP_Particles.graphShader` = star glints (portal rim, diorama), 3D orb swarm, cloud puffs. Diorama ring = procedural ink stroke (portal shader). ~33 sprite draws -> ~7 |
| — | Mouse-interactive in the Preview | DONE | `WPMouse.ts`: cursor = fingertip (rainbow, drag, poke photo, pop visitors, hold = save) |
| — | Audio size / codec | DONE | 13.6 MB -> 6.3 MB: music 256k stereo -> 80k mono mp3, voices -> mp3, loops 22 kHz wav (`tools/compress_audio.py`) |
| — | Lens size < 20 MB | likely (raw Assets 9.0 MB) | not exported yet |
| — | Perf > 43 fps on device | NO DATA | laptop Preview ~6-10 fps for the whole lens (software GPU), not representative. Needs device BENCH |
| — | LEAF used | DONE | `Assets/LeafTests/`: `wp_demo_full_run` (6 steps in order, no errors) + `wp_pinch_save` (simulated hand pinch-hold saves in 5.7 s) both PASS in Preview. Found: one long frame reset the hold timer -> fixed (grace = 0.15 s AND 3 frames) |
| — | < 50 draw calls per exhibit | DONE (static count + Preview query) | every step is now well under 50 for lens content: intro clouds 12 -> 3 batched meshes, sparkles 18 -> 1 (`CpuGlints`, WP_Particles mode 3), portal/orb/diorama sprites -> GPU particles. Saved diorama = 5 meshes + splat + caption (Preview query). Next merges listed in the audit agent report: bake static countdown/listening texts into textures, reuse the photo mesh for the waiting wave, one mesh for the 3 visitors |
| — | Per-frame allocations | DONE (main ones) | `WPSplatPatches.updateMini` (scratch vec3, cached up axis), `WPVisitors.update` (reused tips array, in-place position). LEAF `wp_demo_full_run` PASS after the change |
| — | Laptop fps (goal 18) | 8–15 fps per step with ONE preview (was 3–6 with two previews running) | Intro 9–12, Listening 14–15, Capture 12, Dreaming 8–12, Done 5–12; it slides down after ~1 min of load (scene stays at 5 meshes, nothing leaks, also with the spin off) = laptop throttling / CPU splat sort in Preview, not lens content |

How to see it yourself: open the project in Lens Studio (no server needed on this laptop: `Secrets.ts` is the offline
placeholder). The Controller's `demoSplat` makes the Preview "dream" a local splat. Click into the Preview: the cursor is
your fingertip. With `autoTestInEditor` on, the whole flow plays by itself (~60 s on this laptop).

## 12-11 day: comic / hand-drawn pass (branch night-polish on the fork)

| Request | Status | Where |
|---|---|---|
| Comic Brussels intro (ligne claire, mural palette, white ink) | DONE+P | `WP_Comic.graphShader`, `WPIntro.ts`; now also hand-drawn: boiling vertex wobble, pencil hatching on shaded faces, watercolour wash |
| Hand-drawn font | DONE | Pangolin on all texts (`WPSpriteKit.makeText`) |
| Style debug button (comic vs classic) | DONE+P | `WPStyle.ts`, "Comic/Classic" button under the status card; sign of seed/`gather` carries the style to shaders |
| Hand-drawn HUD, floor rings, photo frame, voice burst, orb, leaves | DONE+P | `WPDreamFx.applyStyle`, `WP_Portal`, `WP_StageFx`, `WP_Particles`, `WP_Leaves`; titles cream in comic |
| Leaf swirl for the diorama flight | DONE+P | `Gaussian Splatting.graphShader` flight block |
| Ending: dream MOVES into the diorama (no copy) | DONE+P | `WPController.saveDream`, `WPSplatPatches.miniature` (fits ~55 cm; demo splat is 7.3 m wide and sparse, a real dream is denser) |
| Calmer, juicier intro | DONE+P | `WPIntro.ts` (easeOutBack pops, text fade-rise) |
| Draw calls | intro peaks at 33 | Preview counter in the demo video |
| Demo video | DONE | `docs/video/worldpatch-comic-run-sound.mp4` (Preview capture, laptop fps, not committed) |
| Splat budget | 40 ms, cap 100k (was 65 ms, ~250-500k) | `WPController.ts` PERF_BUDGET_MS / MAX_SPLATS, sent per request; predicted ~25 fps, not measured on device |
| Lens size | NOT EXPORTED | Assets 9.9 MB on disk, so very likely < 25 MB; check in Project Settings / on push |
