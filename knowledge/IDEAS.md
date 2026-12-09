# Idea pool & project status

Theme: "Ceci n'est pas une Lens: bend reality". Score ideas against: glasses-only? · hands-on? ·
tied to the real room? · readable in a 60–90 s video? · buildable in ~20 h with one shared device?

## Projects
| Folder | Idea | Status | Device-tested? | Notes |
|---|---|---|---|---|
| _template | SPECS base template | — | — | copied by scripts/new-project.sh |

## Direction (from JARVIS briefing, see BRIEFING-NOTES.md)
Nigel prefers **physical / action / sport in the real room**, NOT "AI looks at an object and talks".
Shortlist candidates: Bend Keeper · Deflector · Bullet Time (WorldSettingsAsset slowDownTime) · Last Stand in Your Building ·
Manneken Pis Fountain Fight (Brussels Bend) · Living Room Grand Prix. Reusable: Sling Puffs physics/slingshot (/Users/agent/XR/slingshot).

## Older idea pool (Claude, 9 Dec; #1 is the AI-object pattern Nigel dislikes, so it's low priority)
1. **"Ceci n'est pas une …" labeler.** Look at a real object (camera + AI vision). A Magritte-style cursive caption
   appears on it, "Ceci n'est pas une tasse", and the object "becomes" something else (a 3D overlay
   swap, a hint of physics). Pinch to cycle what it "is not". Theme-perfect, grounded, convincing, Brussels/Magritte.
   Risk: camera + AI latency on venue Wi-Fi; device-only, so little can be tested in Preview.
2. **Stretchable room.** Grab a real wall/table surface (world query + depth) and pull it: a portal or "rubber" surface
   that deforms under your hands, revealing another world behind it. Hits Hands-On + Grounded + Impossible.
3. **Gravity/time bend.** Pinch to freeze or reverse virtual objects that interact with real surfaces (physics on the world mesh).
   Pour Magritte bowler hats / green apples that bounce on the real table.
4. **Brussels Bend.** Manneken Pis / Atomium / comic-strip walls (BD route). E.g. turn your room into a Belgian comic panel
   with speech bubbles from ASR (your voice → comic bubble in the room). ASR = device only.
5. **Window to elsewhere.** A Magritte "La condition humaine" painting on a real window or wall that shows the "true" view behind it.

Prefer an idea with a **strong Preview-testable core** (hands + 3D + world surfaces). Add device-only magic (camera/ASR/depth) as a layer on top.

## Nigel's ideas, 10 Dec ~00:30 (to evaluate)
- **"Ceci n'est pas un mur" (Cut the wall).** A hand becomes a knife/blade. Slicing the real wall (World Query plane) cuts glowing seams,
  wall fragments fall with physics (destructible mesh) and reveal an alternate reality behind it (World Labs / Gaussian-splat world,
  shown bright and slowly fading in as an overlay). Time control: rewind makes the fragments fly back. → Hands-On / Impossible / Convincing.
  Risks: splat support and perf on SPECS (to test), the additive display (the revealed world must be bright), fracture mesh generation.
- **Real-ball tracking (NDK + color blob).** Track a real colored ball in the camera frame (C++ threshold + centroid).
  Get the 3D position from the known ball diameter and camera intrinsics, then attach virtual effects (fire trail, portals, bending its
  apparent path, virtual targets it can "hit"). → Grounded / Convincing. Risks: 30 fps camera + latency + motion blur, NDK is beta.
- **Image tracking / QR reading:** check for built-in support (Marker tracking? barcode?) before doing it in the NDK.
- **Multiplayer:** after the main experience (SyncKit colocated, or Preview + device session for testing).
- **"Specs Dream" / Ceci n'est pas une réalité (from Nigel's Pico OpenDream, ~/Projects/Pico_OpenDream).** Capture the SPECS camera frame +
  camera pose → say how to re-dream it (ASR) → image edit (Gemini via OpenRouter / Snap RSG image / open model on GPU) → SHARP image→splat
  on the GPU server → render the splat superimposed on reality at the capture pose, fading in. Very on-theme ("this is not reality").
  Open questions: does LS 5.25 render Gaussian splats on SPECS (run 3 P5)? Latency (edit ~10 s + SHARP ~? s)? Additive display = dreamed
  world looks like a bright hologram over the real one (that's fine, even poetic). Note: close to Nigel's day job (neb-network.app), and the
  rules say build from scratch at the event, so reuse ideas, not code.
