# RESEARCH: Reality Knife on SPECS (feasibility for the hack)

2026-12-10 · LS 5.25.2 · SPECS 2026 (additive see-through display). Sources: LS 5.25 typings
(`projects/p0-captest/Cache/TypeScript/lib/LensifyTS/Declarations/StudioLib.d.ts`, below `d.ts:<line>`), SIK sources
(`Cache/TypeScript/Src/Packages/InteractionKit.lspkg/Providers/HandInputData/*`), CLAD 1.2.0 skills (below `CLAD/`),
team reports (PROBES-REPORT, SPLATS-REPORT, CAPTEST-REPORT, HOWTO-GPU-3DGEN), docs.lensstudio.com, docs.worldlabs.ai,
docs.atlas.worldlabs.ai, github.com/specs-devs/samples (code search).
Labels: ✅ verified by the team or stated in the docs/typings · 📄 docs only · ❓ unverified / my inference.

> **Timing:** EVENT.md says submissions close **Fri 11 Dec 13:00**. Plan for one rendering path and one alignment path, not all of them.

## Executive summary

| # | Question | Verdict | One-line answer |
|---|---|---|---|
| 1a | World mesh in a Lens | ✅ 📄 / ⚠️ quality | World Mesh asset → `RenderMeshVisual`; provider `WorldRenderObjectProvider` (`faceCount`, `vertexCount`, `useNormals`, `meshClassificationFormat`). SPECS is listed as supported (beta). It refines over time and has holes. |
| 1b | World mesh in Preview | ❓ | CLAD/physics says the Interactive rooms build a world mesh once the Preview camera moves. The team has not verified this. **Probe K1.** |
| 1c | Continuous blade raycast | ✅ API | **`WorldRaycast.raycastWorldMesh(from,to)` is synchronous** (d.ts:38853) and returns position + normal + mesh. It works every frame. World Query is async and slow (~1 Hz in Preview, measured), so use it only for the fallback plane. |
| 1d | Semantic classes | ⚠️ | Face classes exist (None/Wall/Floor/Ceiling/Table/Seat/Window/Door via `calculateWorldMeshHistogram`). The docs tie mesh classification to LiDAR. On SPECS treat it as ❓. WorldQuery class (None/Ground/Wall) needs Experimental APIs. |
| 2 | Blade tracking + contact → cut polyline | ✅ | SIK grab of a knife object (works in Preview, P2 pattern) **or** attach it to `HandInputData` keypoints (device only). Each frame, raycast base→tip+margin against the world mesh and append the hit to the polyline. |
| 3 | Rendering the hole | ✅ | **Recommended: a MeshBuilder ribbon/stamp mesh on the surface with a projective-texture material**, Max-blend or opaque for the union, plus an additive rim. Stencil exists (`Pass.stencilState`, d.ts:7046/17233) for a "3D world behind" variant. The 2nd-camera RT portal is ⚠️ (stereo, cost). |
| 4a | World Labs | ❌ for this hack | Marble + its API are **shutting down 8 Jan 2027**. Credit purchases ended **8 Dec 2026**, and new Marble accounts are closed. Marble also has no layout or metric alignment from a room photo. Atlas is new, needs a separate account, is a multi-step posed-RGBD pipeline and is untested. |
| 4b | Projective texturing of the restyled photo | ✅ (code node) | Shader Graph code node: `input_mat4` + `system.getSurfacePositionWorldSpace()` → project → sample. Geometric alignment is exact by construction. Coverage is limited to the capture FOV. |
| 4c | SHARP splat behind the hole | ⚠️ | Splats render and are pose-aligned (SPLATS-REPORT). Masking them by stencil is unverified (**Probe K6**). Perf on device is unknown. |
| 5 | Readability on the additive display | ⚠️ | No tint/dimming API in the d.ts (grep: none) and none in the press coverage → ❌ from a Lens. Use bright, high-key styles, a hot rim, animated interior and a dim demo room. |
| 6 | Sound | ✅ API / ❓ device spatialization | `AudioComponent.spatialAudio` (Position/Distance/Directivity effects) + `AudioListenerComponent`; ambience URL via `RemoteMediaModule.loadResourceAsAudioTrackAsset`; SFX via CLAD build-sfx. Max ~16 simultaneous sources. |
| 7 | Prior art | ⚠️ none direct | No world-mesh or portal sample in specs-devs/samples. LS "Portal" asset (phone, occluder doorway; "limited compatibility" on Spectacles). Community "Projection-Mapping-Portal" (Spectacles 2024 + a projector). No "cut reality" lens found. |

**Bottom line:** feasible in ~10–14 h for the core: knife → cuts on the world mesh → growing glowing slits showing the
restyled room exactly aligned, with sound. The main risks are device-only: world-mesh quality and latency, and readability in a lit room.
Drop World Labs. Use our restyle + projective texture as the primary path, and the SHARP splat window as a stretch.

---

## 1. World mesh on SPECS

**Setup (📄 docs + d.ts):** Camera object with `DeviceTracking` in **World** mode. Asset Browser → + → **World Mesh** (a `RenderMesh`
whose `control` is a `WorldRenderObjectProvider`, d.ts ~27960) → a SceneObject with `RenderMeshVisual` (mesh = World Mesh, material = occluder or debug).
Alternatively set `deviceTracking.worldOptions.enableWorldMeshesTracking = true` (+ `enableWorldMeshesClassificationTracking`).
- Provider fields: `vertexCount`, `faceCount`, `useNormals` (enable it: you want normals in the shader), `meshClassificationFormat`
  (`None` | `PerVertexFast`), `enableWorldMeshesTracking`.
- Events: `WorldTrackingMeshesAdded/Updated/RemovedEvent` → `TrackedMesh {isValid, transform}`.
- Queries: **`WorldRaycast.raycastWorldMesh(from, to)`** and `WorldRaycast.hitTestWorldMesh(screenPos, camera)` (LS ≥ v378; the
  `DeviceTracking.*` versions are deprecated) → `TrackedMeshHitTestResult[] {position, normal, classification, mesh}`, nearest first.
  `deviceTracking.calculateWorldMeshHistogram(center, r)` → class proportions + avg normal (handy for "is this a wall?").
  Check `deviceTracking.worldTrackingCapabilities.sceneReconstructionSupported` at start and log it.
- **Pitfalls (📄):** the mesh is empty at start and refines over time, so the user must look around first. It has holes.
  `extractIndices()` fails (32-bit indices), and the docs advise against processing the mesh in JS. Resolution and update rate are not
  published (❓ expect a few cm and ~1–5 Hz updates). The docs recommend WorldQuery on Spectacles "to reduce performance cost",
  so the world mesh costs perf.
- **Preview:** ❓ CLAD/physics/gotchas says the Interactive room (Sunlit Room) yields a mesh after `MovePreviewCamera` sweeps
  (`faceCount > 0`). The team has verified WorldQuery hits in Preview, not the world mesh. → **K1**.
- **WorldQuery `HitTestSession`** (✅ team): async callback, ~1 Hz results in Preview, `null` outside the depth FOV. It is too slow
  for blade contact but fine to find a wall plane (fallback below).
- **Physics on the world mesh:** `ColliderComponent` + MeshShape with `mesh` **and** `skin` (CLAD/physics). It is the most expensive shape
  and hollow (tunnelling). Use it only if pieces/particles must bounce off real surfaces. It is **not needed** for cutting
  (use `raycastWorldMesh`).
- **Fallback if the world mesh is unusable:** the "Ceci n'est pas un mur" approach (PROBES P3). WorldQuery hit → plane (pos+normal),
  and cuts are rays intersected with that plane. One wall only, but robust.

## 2. Knife tracking and contact → cut polyline

**Two control modes (build both behind a flag, ~1 h):**
- **Grab knife (Preview + device):** knife prefab with collider + SIK `Interactable` + `InteractableManipulation` (proven in P2,
  draggable in Preview with `PreviewInteractTool`). Blade axis = the knife's local forward.
- **Hand knife (device only):** raw hand data never fires in Preview (CLAD/specs-interaction-recipes rule 3).
  `HandInputData.getInstance().getHand("right")` → keypoints `wrist`, `indexKnuckle`, `middleKnuckle`, `indexTip`, … each with
  `.position/.rotation/.forward`, plus `isTracked()`, `isPinching()`, `getPinchStrength()`. Blade base = midpoint(index, middle knuckle),
  direction = `wrist → middleKnuckle` (CLAD: "track motion with the wrist", fingertips jitter). Blade length is ~25–30 cm. Optionally "unsheathe" on a fist gesture.
  Subscribe in `OnStartEvent`.
**Contact (per frame, ~1 h):**
```
hits = WorldRaycast.raycastWorldMesh(base, tip + dir*2cm)     // sync; nearest first
if (hits.length) { p = hits[0].position; n = hits[0].normal
  if (!cut || dist(p, cut.last) > 1.0 cm) cut.push({p, n, t:now})   // resample at 1 cm
  lastHitT = now } else if (now - lastHitT > 0.12 s) endCut()
```
- Also cast 2–3 parallel rays (blade edge) or base→tip at several sub-frame interpolated poses at fast swings (90 Hz, ~1 m/s = 1 cm/frame; fine).
- Smooth with a 1€ filter on the blade pose. Reject points whose normal jumps by > 60° (mesh noise). Split the cut at corners.
- Contact feedback: sparks VFX at `p` + a scrape sound + a tiny blade "stick" (spring, P2 pattern).
- **Pitfalls:** hand latency/jitter (device), world-mesh noise of ±1–2 cm (❓) → offset geometry 3–5 mm along `n`; the mesh is missing where the
  user hasn't looked; the hand occludes nothing (no hand occluder by default; the SIK hand mesh can be used as an occluder if needed).

## 3. Rendering the hole

Additive display: black = transparent. The hole needs no "darkening" of the wall. Draw the other world **only inside the cut**.

| Approach | Verdict | Notes |
|---|---|---|
| **(d) Ribbon/stamp mesh (MeshBuilder) + projective material** | ✅ **recommended** | Per cut point: 2 verts at `p ± w(t)·side`, `side = normalize(cross(n, tangent))`, offset +4 mm along n. `w` grows with age and with crossings (stamp a disc fan, radius r↑, at intersections: points of different cuts within 2 cm). Projective texturing is position-based, so **any** geometry near the surface shows the correctly aligned pixels. One dynamic MeshBuilder per cut (P3: build ≈0.1 ms/piece; keep ≤ ~2k verts total). |
| Union of crossing cuts | ✅ | Blend **Max** (enum exists in d.ts BlendMode): overlapping ribbons draw the same projected colour at the same spot → max = no double brightness. Or **opaque** (`Disabled`) + depthWrite: same colour, no seams. Rim = a second, wider strip with **Add** blend (crossings get hotter = nice). |
| (c) World-mesh shader with an analytic mask | ✅ upgrade | The world mesh visual itself renders `projective × mask`. Mask = min distance to cut segments (union for free; ragged edge with noise). Segments go in a float data texture: `ProceduralTextureProvider.createWithFormat` + `setPixelsFloat32` (d.ts:19119/19152), or `input_float_array`. It follows the real surface exactly (corners!), but it shades the whole visible mesh each frame (fill cost; early-out with a cut AABB) and flickers wherever the mesh re-meshes. |
| (b) Stencil | ✅ API / ❓ runtime | `material.mainPass.stencilState {enabled, referenceValue, stencilCompareFunction, depthStencilPassOperation, readMask, writeMask}` + `colorMask`, `depthTest/Write`, `renderOrder`. `Camera.depthStencilRenderTargetSupported()` to check. Use it for **a 3D world behind the wall**: ribbon pass writes stencil=1 (colorMask off) → splats/3D world with `Equal 1`. Needs **K6** (do splat materials honour stencil? does the SPECS main camera have a stencil buffer?). |
| (a) 2nd camera → RenderTarget, sampled in screen space by the hole mesh | ⚠️ | `Camera.renderTarget` / `scene.createRenderTargetTexture()`. A mono RT sampled with screen UV is **wrong in a stereo display** (❓ how LS handles per-eye RTs on SPECS; Preview can't show it) and costs a full extra scene render. Use stencil instead. |

**Depth/occlusion:** put the world mesh in the scene with an **occluder** material (colorMask off, depthWrite on, renderOrder first),
so virtual content behind real surfaces is hidden. Ribbons are offset toward the viewer, so they pass. Content "behind the wall"
(splats) needs the stencil hole. Otherwise it would be occluded by the world mesh, or would show everywhere.
**Edge peel (~1–2 h):** the rim strip vertices curl outward with age (`offset = n·a·sin + side·b`, vertex code node or MeshBuilder
update), plus particles sucked into the slit (VFX graph, attractor at the centroid). A "flap" of P3 fracture pieces is overkill: the real wall is already visible.
**Fake depth (cheap, ✅ idea):** in the projective shader, sample at `p' = p + viewDir·d` (d ≈ 20–50 cm) projected with the capture VP.
The restyled room then appears *recessed behind* the slit (parallax as you move) with no 3D asset.

## 4. The alternate world, aligned to the room

**(a) World Labs: ❌ for this hack (📄 docs.worldlabs.ai, fetched today).**
- Marble API (`POST https://api.worldlabs.ai/marble/v1/worlds:generate`, header `WLT-Api-Key`): inputs text / image (`is_pano`
  auto) / multi-image with `azimuth` (≤4, ≤8 with `reconstruct_images`) / video ≤100 MB. Models `marble-1.0-draft`, `marble-1.0`,
  `marble-1.1`, `marble-1.1-plus`. Async operations. Outputs: SPZ splats (PLY export free), pano (`assets.imagery.pano_url`), GLB mesh export
  (3,500 credits). Costs 150–3,100 credits per world ($1 = 1,250 credits; ≈ $0.12 draft … $1.28–2.5 standard/plus).
  Units are arbitrary: `semantics_metadata.metric_scale_factor` + `ground_plane_offset`. **No pose/layout alignment control.**
  It generates a world *inspired by* the photo, and its scale and camera frame won't match your room.
- **Discontinuation:** new Marble accounts are closed. **Plan changes and credit purchases ended 8 Dec 2026.** API + app **off on 8 Jan 2027**.
  CDN files stay up to 28 Feb 2027. Only usable if a team member already has an account with credits.
- **Atlas** (atlas.worldlabs.ai, separate account/keys, 1,000 credits = $1, the per-task rate card is only on the platform):
  `images2PosedRGBD` → `atlasGenerate` (new views from image+depth+camera context; text prompt = scene description, **no edit instructions**)
  → `posedImages2Splats` → `splats2Mesh`. In principle it can keep a real room's geometry (posed RGBD context), but it is 3–4 async
  steps with no restyle, and the times and output format are not documented. ❓ 4–8 h of integration risk. Not for this hack.
**(b) Projective texturing (✅ recommended, ~2–3 h):**
- At capture: store the colour camera's world pose + intrinsics (same capture-pose code as WorldPatch `placeAtCapture`,
  SPLATS-REPORT). Build `VP = P(fx,fy,cx,cy,W,H,near,far) · inverse(camWorld)` in TS.
- Shader Graph code node (CLAD/shader-graph `code-node-reference.md`): `input_mat4 capVP; input_texture_2d tex;`
  `vec4 c = capVP * vec4(system.getSurfacePositionWorldSpace(),1); vec2 uv = c.xy/c.w*0.5+0.5;` (flip y if needed);
  outside [0,1] or `c.w<=0` → a fallback (procedural glow / pano). Boost: `col = pow(col, 0.8)*gain`, saturation up.
- Set the matrix from script: `mat.mainPass.capVP = vp` (❓ if mat4 params don't bind, pass 4 `vec4` rows). → **K5**.
- Coverage: one photo covers only the colour camera FOV. Take 2–4 captures (left/centre/right), pass up to 4 VPs and pick per fragment
  the capture whose uv is most central. Surfaces hidden in the photo get smeared texels (acceptable; or depth-test against the captured DepthModule frame as a stretch).
- Works on device without a world mesh too (the ribbon geometry only needs positions).
**(c) SHARP splat behind the hole (⚠️ stretch, ~2–3 h after K6):** already aligned to the capture pose (SPLATS-REPORT: holder rot X 180°,
scale 100·metricScale, `flipXY=false`, ship `.spz` 150k). Mask by stencil (ribbon writes 1, splat `Equal 1`). Gives real depth/parallax,
but has SHARP's single-view holes. Device perf is unknown (≤150k, bright).

## 5. Additive display: making the other world readable

- **No Lens-controllable tint:** the d.ts has no dimming/tint/electrochromic API. Press coverage describes the ~10 s tint as a hardware/OS
  feature. ❌ from a Lens. → demo in a **dim room / against a dark wall**, and ask the user to enable the OS tint manually if the device offers it (❓).
- Restyle prompts: *"bright, high-key, glowing, saturated, emissive, bioluminescent / neon / candy colours, no dark areas, no black"*. Shader: lift
  blacks (`max(col, 0.08)`), gain 1.2–1.5, saturation 1.3. Dark texels vanish on SPECS.
- **The rim does the selling:** a hot white-cyan 1–2 cm additive rim, flicker/noise, light "bleeding" particles, a faint animated UV flow
  or caustics inside the hole so it reads as *another* space, not a sticker.
- Fake depth (§3) + parallax helps the brain read "behind". Keep holes ≥ 20–40 cm for impact. SPECS FOV is small.
- Black clear colour everywhere else. The world-mesh occluder must stay invisible (colorMask off).

## 6. Sound (~1.5 h)

- `AudioComponent` + `spatialAudio.enabled` + `positionEffect`/`distanceEffect` (d.ts:28252–28469), `AudioListenerComponent` on the camera.
  ❓ How well SPECS spatializes it must be checked on device (the Spectacles audio page only covers playback modes).
- Per hole (≤4 active; SPECS caps ~16 simultaneous sources): one **ambience loop** at the cut centroid, `volume = clamp(area / 0.25 m², 0, 1)`
  (area ≈ Σ segment length × width). One **wind/suction loop** whose volume and pitch follow d(area)/dt. One-shot **tear** on cut start and
  **scrape** while in contact. Use `Audio.PlaybackMode.LowLatency` for input-tied SFX and LowPower for the ambience.
- Ambience from the GPU `/ambient` endpoint: `InternetModule.makeResourceFromUrl(url)` → `RemoteMediaModule.loadResourceAsAudioTrackAsset`
  (d.ts:18233). Have a baked fallback WAV.
- SFX: CLAD `build-sfx` → `Assets/GeneratedSFX/*.wav`: `audio.granular.windTexture(6, 0.7)` (loop), `whoosh`/`swish` (blade),
  filtered-noise rip with a crackle (tear), low "suction" = windTexture + lowpass sweep.

## 7. Prior art

- specs-devs/samples: no world-mesh, stencil or portal usage (code search: only `HitTestSession` in Path Pioneer + Essentials/DirectionalWorldQuery).
- LS **Portal** asset (docs.lensstudio "Portal"): occluder mesh with a doorway + 3D world behind. Phone-oriented, "limited compatibility" on Spectacles.
- LS **World Mesh / Simple World Mesh** templates (phone): occlusion, plus a depth-stencil RT pass for normals.
- github.com/rbkavin/Projection-Mapping-Portal: Spectacles 2024 + projector head-tracked parallax window.
- Snap patent US 2023/0007227 "AR eyewear with X-ray effect" (seeing into a room behind a wall).
- No "cut reality" Lens and no World Labs × Snap integration found. The idea looks novel on SPECS.

---

## Recommended architecture

1. **Surface:** World Mesh (occluder material) + `WorldRaycast.raycastWorldMesh` for contact. Fallback: a WorldQuery plane.
2. **Knife:** SIK-grabbable knife (Preview + device). Hand-attached mode as a device toggle.
3. **Hole:** a ribbon + crossing-stamp MeshBuilder mesh per cut, material = projective restyled capture (Max blend) + additive rim strip that peels.
   Fake-depth parallax in the shader.
4. **Alignment:** restyled room photo(s) (existing GPU restyle) projected from the stored capture VP. **Exact by construction.**
5. **Stretch:** SHARP splat behind a stencil hole. Mask-in-world-mesh shader (§3c) for corner-perfect holes.
6. **Sound:** spatial ambience per hole scaled by area + wind by growth rate + tear/scrape SFX.

## Probe list (Lens Studio Preview, priority order)

| # | Probe | How | Success criterion |
|---|---|---|---|
| K1 | World mesh in Preview | Interactive Sunlit Room. World Mesh asset + RMV (debug wireframe/normal material). DeviceTracking World, `useNormals=true`. Sweep with `MovePreviewCamera`. Log `sceneReconstructionSupported`, `faceCount/vertexCount` each second. | `faceCount > 0` within ~10 s of sweeping. The mesh visibly lies on the room walls/floor (screenshot). Note the update rate (Updated events/s). **If it fails → plane fallback for Preview, mesh on device.** |
| K2 | Sync raycast | Every frame, 8× `WorldRaycast.raycastWorldMesh(camPos, camPos+fwd*500)` + timing (`getRealTimeNanos`/Date). Compare with one WorldQuery hit on the same ray. | Hits with sane normals on the wall. < 0.5 ms per call (8 calls < 2 ms/frame). Position within 3 cm of WorldQuery. |
| K3 | Knife → polyline | Grab knife (P2 pattern). `PreviewInteractTool` Drag the blade along the wall. Contact raycast, 1 cm resampling. Debug spheres. | ≥ 20 points per stroke, all on the wall (distance to mesh < 1 cm), the cut ends when the blade lifts, no spurious points. |
| K4 | Ribbon + growth + union | MeshBuilder ribbon (+4 mm offset) growing `w = 1 cm + 2 cm/s` to a cap. Two crossing cuts + a stamp. Compare Max vs opaque vs Add. | Smooth growth. Overlap is not brighter with Max/opaque (screenshot). Rebuild < 1 ms for 1k verts. |
| K5 | Projective texture | Code-node material `capVP` (mat4; else 4×vec4) + texture. "Capture" = Preview camera pose + a CameraModule frame (or a test grid image). Apply it to the ribbon and to the world mesh. Move the camera. | The grid stays glued to the room surfaces from a different viewpoint (≤ 2 cm drift). Out-of-frustum → fallback colour. |
| K6 | Stencil window | Check `Camera.depthStencilRenderTargetSupported()`. Ribbon: colorMask off, stencil Always/Replace 1, renderOrder 0. Cube and SHARP splat behind the wall: stencil Equal 1. | Cube/splat visible **only** inside the cut. Check whether `GaussianSplattingVisual`'s material honours `stencilState`. |
| K7 | Occluder | World mesh with occluder material + a cube 30 cm behind the wall. | Cube hidden except through a K6 hole. |
| K8 | Fake depth | Shader offset `p + viewDir·30cm` before projection. | Visible parallax ("behind the wall") when strafing the camera. |
| K9 | Audio | Spatial AudioComponent at the cut centroid, volume ∝ area. Remote ambience URL load. build-sfx wind/tear. | Logs show volume tracking area. The remote track loads and loops. No errors with 4 sources. |
| K10 | Device (first session) | Push the lens. | Mesh appears within 5 s of looking. Raycast contact latency feels immediate. Hand-knife jitter < 1 cm. Holes readable in the demo room. ≥ 60 fps with 4 cuts. Spatial audio localizes. |

## Effort (one dev + agents)

Mesh + raycast + fallback 2 h · knife (both modes) 1.5 h · ribbon/stamps/union/growth 2.5 h · projective shader + capture pose 2.5 h ·
rim/peel/particles 2 h · audio 1.5 h · device tuning 2 h → **~14 h** core. Stretch: stencil + SHARP 3 h, mask-shader 3 h.

## Risks

1. **World mesh quality/latency on SPECS** (beta, holes, re-meshing): cuts float/jitter. Mitigation: the plane fallback, normal filtering, a 4 mm offset.
2. **Preview may not produce a mesh** (K1): develop on the plane fallback, verify the mesh on device early.
3. **Readability in a lit room** (additive, no tint API): dim the room, use bright styles and a hot rim. Test the real demo spot.
4. **Projection coverage**: cuts outside the captured FOV show the fallback. Capture 2–4 views, or guide the user to cut where they captured.
5. **Capture-pose accuracy** (colour cam intrinsics were odd in the Simulator, P9): calibrate with a test grid on device. The WorldPatch code already handles the pose.
6. **Perf**: world mesh + occluder + projective shading + splats at 90 Hz stereo. Keep ribbons ≤ 2k verts and splats ≤ 150k, and skip the RT camera.
7. **Hand knife in Preview** is impossible (raw hand data). Keep the SIK grab mode for Preview/LEAF tests.

## Decisions for the user

1. **Drop World Labs?** Recommended yes. Marble shuts down 8 Jan 2027, credits can't be bought since 8 Dec, and it has no layout alignment. Atlas is too new and multi-step for the deadline.
2. **Reveal style:** (A) **flat restyled skin + fake-depth parallax** (projective, exact, cheap; recommended) vs (B) a **3D SHARP splat window** through stencil (real depth, riskier).
3. **Surface model:** the world mesh everywhere (cuts across walls/floor/furniture; device-dependent) vs **one wall plane** (robust, as in "Ceci n'est pas un mur"). Suggest: the mesh, with the plane as an automatic fallback.
4. **Knife control:** grab a visible knife (works in Preview, clear affordance) vs hand-as-knife (more magical, device only). Suggest: grab, with hand mode as a toggle.
5. **Merge with "Ceci n'est pas un mur"?** Both share the wall, cut, reveal and splat parts. Reality Knife = softer "slits that open". Pick one hero mechanic.
6. **Demo venue lighting:** reserve a dim corner / dark wall for the recording.
