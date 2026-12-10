# Prototype briefs (event, Thu 10 Dec)

The rule is "built from scratch at the event". **Write new code in `p1`/`p2`/`p3`.**
Pre-event `p0-*` projects and `recordings/` are reference only: read them for the facts (APIs, parameters, traps), but don't copy files over.
Everyone reads `LEARNINGS.md` first.
**Main focus: p1 WorldPatch.** p2 and p3 are timeboxed prototypes. Decide which one to drop by ~16:00 Thu.

## p1-worldpatch (main)

Look at the real world, say "turn this into a jungle", and the world in front of you becomes a 3D dream patch, anchored where you looked. Others swipe through the patches at that spot.

### Milestones
1. **Show a splat at runtime.**
   - Load it with `makeResourceFromUrl` + `loadResourceAsGaussianSplattingAsset`, as a ~150k `.spz` over **HTTPS**.
   - Holder at the capture camera pose, rotated 180° about X, scaled ×100. Imported assets need `flipXY=false`.
   - Read the camera pose about 10 frames in (frame 0 is stale). See `SPLATS-REPORT.md`.
2. **Capture → server → splat.**
   - Camera frame + pose, plus the voice prompt (ASR on the device).
   - POST to the service: image edit → SHARP → merge to 150k → `.spz`. Then load it.
3. **Swipe and dissolve** between patches: hand swipe ≥18 cm, or pinch.
4. **Polish:**
   - Bright prompt wrapper (additive display: black = invisible).
   - Ambient loop.
   - Proximity fade that leaves only the creator's Bitmoji, plus voice replay.
5. **Brussels Bend:** Magritte presets (bowler-hat rain, sky in the window, "Ceci n'est pas…").

### Device checks first
- Frame rate at 150k splats.
- Visibility on the additive display.
- HTTPS fetch.
- ASR transcript.

## p2-realityknife (prototype)

Drag a knife (pinch-drag) along the real wall. The cut opens a slit into an alternate version of the same room. Crossing cuts open wider, with a pull sound.

### Build
1. Ray-cast the world mesh along the hand path.
2. Build a ribbon strip mesh on the hit points.
3. On the ribbon, project the restyled room photo from the stored camera view-projection.

See `RESEARCH-REALITY-KNIFE.md`.

### Risks
- World mesh quality on the device.
- The look on the additive display.
- World Labs is gone, so use an image edit from the same photo instead.

### Category
Most Grounded / Hands-On.

## p3-repulsor (prototype; original design, no Marvel IP)

Palm-away gesture fires a beam. Walls (world mesh, Voronoi pieces) shatter and reveal a VR world behind. Pieces whose center is less than 40 cm above the floor are indestructible. Enemy drones also break walls.

### Build
1. Voronoi fracture of a wall patch (30 pieces in 3–4 ms in Preview).
2. Palm normal toward the camera's forward → fire. Mouse fallback for Preview.
3. Beam hit → piece physics + reveal.
4. Drones with simple steering.

### Category
Hands-On / Most Impossible.

## Team roles (suggested)

| Who | Role |
|---|---|
| Nigel | Paired account, pushes builds, p1 lens core |
| 2 | p1 server (on the GPU host, written fresh) |
| 3 | p1 interaction + look |
| 4 | p2 or p3 prototype |
| 5 | Device testing, video (16:30 workshop), slides, Devpost |
