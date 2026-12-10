# RESEARCH: WorldPatch on SPECS (feasibility for a 1.5-day hack)

2026-12-10 · LS 5.25.2 · Sources: CLAD 1.2.0 skills (`~/.codex/plugins/cache/ls-extensions/ls-clad/1.2.0/skills/…`, below `CLAD/`),
LS 5.25 typings (`projects/p0-captest/Cache/TypeScript/lib/LensifyTS/Declarations/StudioLib.d.ts`, below `d.ts:<line>`),
team knowledge (`knowledge/*.md`), github.com/specs-devs/samples, docs.lensstudio.com / developers.snap.com, Snap newsroom.
Labels: ✅ verified by the team or stated in the docs/typings · 📄 docs only · ❓ unverified / my inference.

> **Timing check:** `EVENT.md` says submissions close **Fri 11 Dec 13:00** and there is **1 SPECS per team**. If that's right,
> you have about 4 build hours left, not 1.5 days, and you can't show cross-device sharing live with one pair of glasses.

## Executive summary: verdict per feature

| # | Feature | Verdict | One-line reason |
|---|---|---|---|
| 1 | Persistent anchor on one device (AnchorModule) | ✅ (device only) | Native API in LS 5.25: create → save → `resolveAnchor(id)` / `onAnchorNearby`. Preview has no anchor service. |
| 2a | Exact shared anchor, **pre-scanned** spot (Custom Location) | ⚠️ | Works across devices, indoors and outdoors. But **the developer scans beforehand** and the Location ID is baked into the Lens. |
| 2b | Exact shared anchor **created at runtime by any user anywhere** | ❌ | AnchorScope is `Private` only. SyncKit colocation lasts one session. Niantic VPS is "via the NDK", with no public API or date. |
| 2c | Shared frame during a live session (SyncKit colocation) | ⚠️ | Works, but only for one session, and it needs ≥2 devices in the same room. You have one. |
| 3 | GPS + heading → AR pins | ⚠️ | API ✅ (`LocationService`, `onNorthAlignedOrientationUpdate`). Accuracy is not published. Raw compass heading is off by **10–20°**. Fine for "pin over there", not for alignment. |
| 4 | 2D map window with pins | ✅/⚠️ | Reuse the Navigation Kit sample's `MapComponentModified` (Snap map tiles, `createMapPin(lon,lat)`). Static OSM/Mapbox tiles are the fallback. |
| 5 | Wrist card + tap → panel | ✅ | SIK `TrackedHand.wrist` + `isFacingCamera()` + `palmTapDetector`, `HandAttacher` package, UIKit `Frame`. |
| 6 | Creator's display name + Bitmoji shown to others | ⚠️ | You can get your **own** `SpecsUser.displayName` / Bitmoji. You can't fetch an **offline** creator's Bitmoji on another device, so upload a 2D render yourself. |
| 7 | Voice prompt | ✅ (device only) | `AsrModule` dictation (cloud-backed, needs internet, 40+ languages). Raw mic → WAV → POST is also possible. |
| 8 | Photo + camera pose at capture | ⚠️ | Still capture works (device only). **Capture frames carry no intrinsics or extrinsics.** The pose has to come from the tracking camera at capture time. |
| 9 | Backend (own FastAPI behind a cloudflared HTTPS tunnel) | ✅ | HTTPS is needed to publish (`http://` needs Experimental API). Snap Cloud is optional (50 MB file limit). |
| 10 | Runtime splat loading | ✅ API / ⚠️ size | `RemoteMediaModule.loadResourceAsGaussianSplattingAsset` (.ply/.gs/.gsaf/.gfrosting). **A raw SHARP .ply is likely ~1M splats → decimate.** |

**Bottom line:** the core loop (speak + capture → edit → SHARP → splat at the capture pose → saved and reloaded on the same device)
is realistic. Sharing between users is realistic **only at pre-scanned Custom Locations**, or "approximately" via GPS
plus a manual alignment step. The city-wide, user-created, exact-anchor version is a vision slide.

---

## 1. Persistent anchoring on one device: ✅ device only · effort 2–3 h

- **API (LS 5.25, Lens Scripting 376+, built in, no package needed):** `require("LensStudio:AnchorModule")` → `openSession({area})` →
  `session.createWorldAnchor(mat4 worldFromAnchor)` → `AnchorComponent.anchor = a` → `await session.saveAnchor(a)` → store `a.id`.
  Next session: `session.resolveAnchor(id)` or `session.onAnchorNearby`. Tracking states: `Initializing→Ready→Tracking⇄Lost`, and `Error` doesn't recover.
  `onPositionalUncertaintyChanged` reports cm (1σ). Sources: `d.ts:21072–21160, 38169–38420`; `CLAD/specs-spatial-anchors/SKILL.md`.
- **Limits:** areas are per Lens and each should stay **under ~250 m²**. Anchors can't be changed (to move one, create a new one and delete the old).
  Saving waits until the area is "mapped enough", so the user has to look around. The anchor count limit isn't documented ❓.
  `SaveOptions.scope` "Currently only supports private to the user" (`d.ts`, AnchorModule.SaveOptions).
- **Content isn't saved, only anchors are.** Keep `{anchorId → patches[]}` in `global.persistentStorageSystem.store` or on the server.
- **Preview:** "Lens Studio Preview has **no anchor service**". The `AnchorExamples` package only simulates a remembered pose (CLAD skill).
  Build the logic behind an `isEditor()` branch and test persistence on the device.
- `AnchorLocationModule.getGeoPosition(anchor)` returns lat/lon only for **Custom Location** anchors (needs location permission).
- Pitfalls: don't disable the object that holds the `AnchorComponent` (hide a child instead). Don't run two creates at once.
  Saving can take a few seconds.

## 2. Shared anchoring across devices

### 2a Custom Locations: ⚠️ the only real cross-device, cross-session option · effort 1 h scan + 2 h wiring
- **Scan (on device, by the developer):** open the "Custom Locations" Lens → Scan New → Begin Scanning → walk sideways in a figure-8,
  covering every angle users will view from → Finish Scan (appears once the minimum is reached, but scan longer) → accept → **Publish** → Location ID.
  Scan time: **not documented**. The docs say "a few seconds" of motion before Finish appears. Plan **2–5 min per spot** ❓.
  Sources: `CLAD/specs-custom-locations/SKILL.md`, developers.snap.com/spectacles/about-spectacles-features/apis/custom-locations.
- **Public:** "Published locations are **public**" and reusable by anyone who has the ID. Removing one locally doesn't erase it. Don't scan private spaces.
- **Outdoors:** "Works indoors and outdoors; indoors usually scans more reliably. Keep scans focused; very large spaces degrade
  tracking." Accuracy: no number published. Navigation Kit calls it "centimeter-level" once localized 📄.
- **Groups:** up to **5** scans, each within ~20 m of the others → one `CustomLocationGroupComponent`. Groups **don't work with Connected Lenses**.
  An incremental scan gives a **new ID but keeps the same coordinate frame** (content stays put).
- **Runtime creation by a user: ❌ (as documented).** IDs are minted only in the Custom Locations Lens. `LocationAsset` has no
  "from ID" constructor at runtime, so each location is a project asset (`createNativeAsset("LocationAsset")` + `locationId`).
  A Lens can therefore only localize against **locations its developer wired in**.
- **Runtime:** a `LocatedAtComponent` node kept at (0,0,0), content as its children. Show content on `onFound` (sequence `onReady→onCanTrack→onFound`).
  **`onFound` never fires in the editor**, so branch on `global.deviceInfoSystem.isEditor()`. Needs internet (the map downloads at runtime).
  Stock public ID for editor tests: `ZDB3WPGEL6BA`. Sample: specs-devs/samples `Custom Locations` (London), `Navigation Kit` (tour + GPS→scan hand-off).
- ❓ **Spike worth 45 min if you want runtime maps:** `LocatedAtComponent.createMappingSession(opts)` → `checkpoint()` → `LocationAsset`
  → `toSerialized()` (snapOS) / `LocationCloudStorageModule.storeLocation()` → id; then `LocationAsset.fromSerialized()` / `retrieveLocation(id)`
  on another device (`d.ts:20645–21290`). The typings say "Map storage is private to the user, or shared via ConnectedLensSession".
  **Expect this to fail across users or sessions.** The SyncKit skill says "Cross-session persistence is not supported on Specs".

### 2b SyncKit colocation: ⚠️ session-scoped only
- The first user maps automatically. Later users find the shared map nearby (`LocationCloudStorageModule.getNearbyLocationStores`) and align to it.
  Everything synced goes under `Colocated World / EnableOnReady` (`CLAD/specs-sync-kit/SKILL.md` §3, `references/docs/connected-lenses-overview.mdx`).
- Useful for "two people looking at the same patch **right now**". It doesn't help with async, per-location storage.
  To test it you need ≥2 SPECS (the "Colocated for Solo Development" app toggle still needs two devices).

### 2c VPS / Niantic / Places / World Mesh
- **Niantic Spatial VPS:** announced Jun 2025 ("shared, AI-powered map of the world"). The 16 Jun 2026 post says Niantic is bringing VPS
  to SPECS "**through the NDK**", with no date and no Lens API (newsroom.snap.com/snap-launches-new-tools-for-specs-developers,
  newsroom.snap.com/launch-specs-2026). **Not usable this week.** ❌
- **Snap Places API** = POI search (restaurants and the like), not storage. **Location Cloud Storage** = key/value per `LocationAsset`
  (`LocationCloudStore.setValue(key, mat4…)`), which could hold patch poses per Custom Location ❓. Server storage is simpler.
- **World Mesh / depth:** live only, not saved between sessions.

### 2d Pose math (applies to every anchor type)
```
T_world_cam   = T_world_device(at capture) · DeviceCamera.pose          // pose = device-ref → camera extrinsic (d.ts:15022)
T_anchor_cam  = inverse(T_world_anchor) · T_world_cam                    // store this mat4 (16 floats) + anchorId/locationId
C_cv→ls       = diag(1,-1,-1) · scale(100)                                // SHARP .ply: OpenCV x→ y↓ z fwd, metres; LS: y↑, -z fwd, cm
splatNode.parent = anchorObject;  splatNode.localTransform = T_anchor_cam · C_cv→ls
```
- `T_world_device`: the world transform of the camera that has `DeviceTracking` (or the head pose) at capture time.
  `DeviceCamera` comes from `global.deviceInfoSystem.getTrackingCameraForId(CameraId.Right_Color|Left_Color)` (`CLAD/specs-camera/scripts/CameraIntrinsics.ts`).
- With a Custom Location, the "anchor" is the `LocatedAtComponent` node. Its frame is the same on every device, so the stored `T_anchor_cam` carries over directly.
- ❓ Check that SHARP's focal-length assumption matches the SPECS camera. Pass/scale fx from `DeviceCamera.focalLength` if SHARP accepts it.
  Otherwise the splat comes out at the wrong scale and depth.

## 3. GPS + heading: ⚠️ · effort 2–3 h
- `require('LensStudio:RawLocationModule')`; `GeoLocation.createLocationService()`; `accuracy = GeoLocationAccuracy.Navigation`
  (turns on `FUSED_LOCATION` and a 6DoF pose from GPS). Poll `getCurrentPosition` (the sample polls every 1 s and dedupes by `timestamp`).
  Heading: `onNorthAlignedOrientationUpdate(quat, CompassTrackingData.Accuracy)` → `GeoLocation.getNorthAlignedHeading(q)` (`d.ts:19845`,
  `CLAD/specs-location/SKILL.md`). `isHeadingAvailable` is not supported on Spectacles.
- **Accuracy:** Snap publishes no numbers. GNSS runs on the device, fused with VIO and the magnetometer. Cold fix "≈30 s+", "≈10 s" with internet;
  **raw magnetometer heading 10–20° off**, improves while walking. Heading needs ~20 s of looking around after an OS update. Worse at night
  (eng.snap.com/specs_gnss). Needs a paired, logged-in account + location permission + internet.
- **ENU placement:** dE = (lon-lon0)·cos(lat0)·111 320 m, dN = (lat-lat0)·110 540 m. Rotate by `heading` into the LS world (yaw of world -Z
  relative to north at the time of the fix), then ×100 for cm. Re-anchor every few seconds and smooth the result. For far pins, clamp the distance (e.g. show at 20 m, scaled)
  and label it with the real distance. Ready-made: the `NavigationKit` package (arrow + distance, GPS→Custom Location hand-off) and `FriendFinder`'s `GeoMath`.
- **Error budget:** ±5 m position plus ±15° heading at 20 m ≈ 5–8 m off. Good enough for "walk over there", not for overlaying a splat on reality.
- **Preview:** a fixed stub, lat 51.51 lon -0.12 acc 95 (✅ `CAPTEST-REPORT.md` #10). Build a `GeoProvider` interface with a mock
  (Brussels, The EGG ≈ 50.835, 4.330 ❓) for Preview. Docs: "Location disables camera frame access (use Extended Permissions for both)".

## 4. Map UI: ✅ with the Navigation Kit map · effort 2–4 h
- The Lens Studio **Map Component docs say "Snapchat only; SPECS not supported"** (docs.lensstudio.com/…/map-component). **However,** the
  SPECS `Navigation Kit` sample ships `Assets/MapComponentModified/` (MapController uses `MapModule.createMapTextureProvider()`,
  `longLatToImageRatio`, zoom 8–21, `createMapPin(lon, lat, visitDistance)`, pan/zoom/center, Places search). Copy that folder, or install
  `NavigationKit`. It also has optional `ExperimentalMapboxHints` (Mapbox Directions, `pk.` token).
- **Fallback:** a static image from your server or the Mapbox Static Images API (`/styles/v1/mapbox/streets-v12/static/pin-s+f00(lon,lat)/lon,lat,zoom/600x600`)
  → `RemoteMediaModule.loadResourceAsImageTexture` → UIKit panel, with markers drawn by the server or overlaid in Web Mercator. Licensing:
  Mapbox needs "© Mapbox © OpenStreetMap" attribution plus a token (free tier). OSM tile servers' usage policy forbids heavy or app use: fine
  for a demo with attribution and a User-Agent, not for a product. Snap map tile terms are unknown ❓.
- Mapbox Navigation on SPECS (NDK) is a partner demo with no public package (newsroom, mapbox.com/blog/snap-builds-with-mapbox…). ❌ for this hack.
- Pitfall: the additive display makes dark map styles look transparent. Use a light or bright style.

## 5. Wrist UI: ✅ · effort 2–3 h
- SIK (`InteractionKit.lspkg`) `TrackedHand` has the `wrist` keypoint, `isFacingCamera()`, `getFacingCameraAngle()`, `palmState`, and a
  `palmTapDetector` (`p0-captest/Cache/TypeScript/Src/Packages/InteractionKit.lspkg/Providers/HandInputData/TrackedHand.ts:163,247,267`).
  Use `SIK.HandInputData.getHand("left")`, binding in `OnStartEvent` (init-order rule, `CLAD/specs-interaction-recipes`).
- The `HandAttacher` package ("wrist displays") moves a card along with a joint. Show the card when `isFacingCamera()` is true (with hysteresis).
  Tapping it with the right index finger is a SIK `Interactable` poke. Then open a UIKit `Frame` (world-space window, `CLAD/specs-build-ui`).
- Design note: put hand menus on the **non-dominant** hand and keep them small (`CLAD/specs-build-ui/references/specs-spatial-design.md:119`).
- Preview: simulated hands exist, but palm-facing poses are hard to fake. Add a debug button that opens the map in Preview.

## 6. User identity: ⚠️ · effort 1–2 h (own name/Bitmoji), +1 h upload
- `global.userContextSystem.getCurrentUser(u => …)` returns a **`SpecsUser`** on SPECS with `displayName` (may be `null`), `userName`,
  `hasBitmoji`, and `friendInfo` always null ("Specs accounts have no friend graph today") (`d.ts:15692–15830`). `requestDisplayName` also exists.
- Bitmoji: `BitmojiModule.requestBitmoji2DResource(opts{user}) → RemoteMediaModule.loadResourceAsImageTexture` (sticker), or
  `requestBitmoji3DResource`, or the "Bitmoji 3D" package. `hasBitmoji` is false if the Specs account has no linked Snapchat/Bitmoji.
  Not tested on this device ❓.
- **Other users' Bitmoji:** only inside a live SyncKit session (`session.getSnapchatUser(userInfo)`, as in sample `Sync Kit Air Hockey`).
  There is **no API to load an absent creator's Bitmoji from an ID**. Workaround: the creator's Lens renders its own 2D Bitmoji
  to a texture → `Base64.encodeTextureAsync` → uploads the PNG plus name with the patch. Alternative: `BitmojiModule.createMockUser(seed)`
  is "deterministic per seed within a lens", so every device can rebuild the same placeholder avatar from the creator's id.
- Privacy: `getCurrentUser` is `@exposesUserData`. Combined with Internet it triggers the Transparent Permission prompt. Sending the name or Bitmoji
  to your own server is fine on a dev device for a demo. Whether that's allowed in a published Lens is unclear ❓.

## 7. Voice: ✅ device only · effort 1 h (ASR) / 3 h (raw audio → own Whisper)
- **ASR:** `require('LensStudio:AsrModule')`, options `mode` (HighAccuracy/Balanced/HighSpeed), `language` ISO-639 or `"auto"`,
  `secondaryLanguages`, `contentType` (Text/Translation/Search…), `silenceUntilTerminationMs` (default 750), partial and final events
  (`d.ts:29569+`). It returns `NoInternet` / `Unauthenticated` errors, so it's **cloud-backed, not offline**. "40+ languages". Built for dictation,
  **bad at keyword spotting** (`CLAD/specs-asr`). Preview gave no transcript (`CAPTEST-REPORT.md` #9), so test on the device. Final text arrives
  ~silence timeout after speech ends. Caveat ❓: "Accessing ASR disables camera frame access" (CLAD note, `HOWTO-AI.md`). **Test ASR,
  then still capture, on the device first.**
- **RSG:** OpenAI realtime / Gemini Live voice (device only, `CLAD/specs-ai-remote-service`). Too much for a prompt string.
- **Raw mic → own server:** `MicrophoneAudioProvider` (`.control` of a Microphone Audio asset): `sampleRate = 16000`, `start()`,
  then on every `UpdateEvent` `getAudioFramePCM16(Int16Array(maxFrameSize))` (`d.ts:28572`). Pattern from sample `Voice Playback/MicrophoneRecorder.ts`.
  Concatenate, prepend a 44-byte WAV header, then `internetModule.fetch(url,{method:'POST', body: Uint8Array})` (body accepts `Uint8Array`, `d.ts:9186`).
  ✅ by the API. Mic + internet triggers Transparent Permission. **Recommendation:** ASR first. Keep raw WAV as the fallback, plus a few preset-prompt buttons.

## 8. Camera capture + pose: ⚠️ · effort 2–3 h
- **`requestImage`/`createImageRequest` are gone in 5.25+.** Use `cameraModule.getCameras()` → a stream with `operation === Capture` →
  `createCaptureSession().start(config)` → `await session.capture()` → `CameraModule.Frame {width,height,texture,imageData,getMetadata(TimestampNs)}`.
  **Device only** (`getCameras()` returns `[]` in Preview). Start the session early because the first capture warms up the pipeline. One capture at a time.
  Still resolution isn't documented; log `frame.width/height` on the device ❓.
- `imageData` is "the JPEG file" when the stream format is JPEG, so you can POST the bytes with no re-encode ❓. Otherwise use
  `Base64.encodeTextureAsync(frame.texture, ok, fail, CompressionQuality.HighQuality, EncodingType.Jpg)` right after `capture()` resolves
  (allowed per `d.ts:31649`). Then `Base64.decode` → `Uint8Array` (`CLAD/specs-camera`).
- **Pose:** typings say "Session frames **do not carry camera intrinsics or extrinsics yet**. Lenses that project 3D points keep using
  `requestCamera` with `DeviceCamera`" (`d.ts`, `CameraModule` class doc). `TimestampNs` is CLOCK_MONOTONIC, and there's no head-pose history
  API in Lens script ❓. **Practical approach:** show a 3-2-1 "hold still" cue, read the head/camera world transform when you trigger capture
  and again when it resolves, and reject the shot if they differ by more than 1°/1 cm. Use `DeviceCamera` (`getTrackingCameraForId`) for `pose`
  (extrinsic), `focalLength` and `principalPoint`, scaled to the still's resolution. The still may have a different crop or FOV: verify by projecting a known point ❓.
- **Alternative with exact sync:** use a streaming frame (`requestCamera`, `CameraFrame.timestampSeconds`, ✅ 1392×1590 @30 fps in Preview,
  device res smaller, e.g. `imageSmallerDimension` 756). The intrinsics are known and the pose is read the same frame. Lower quality, but it also works in Preview.
  **For the hack, the streaming frame is the safer start.**

## 9. Backend: ✅ own FastAPI + cloudflared · effort 2–3 h
- `InternetModule.fetch` supports GET/POST with string, `Uint8Array` or `number[]` bodies. Response readers are `text()/json()/bytes()` only.
  "Using insecure connections (http) requires enabling Experimental APIs… cannot be published. Lenses employing https are eligible"
  (`CLAD/specs-internet/references/docs/internet-access.mdx:16`). Preview fetch needs Device Override = SPECS 27 (✅ httpbin 200, `CAPTEST`).
- **localhost:** the glasses can't reach your Mac's `localhost`. A LAN IP over `http://` only works with Experimental API, and the venue Wi-Fi
  may isolate clients ❓. **Use `cloudflared tunnel --url http://localhost:8000`** (trycloudflare.com HTTPS, no account; ~100 MB request cap ❓).
- **Download size:** no documented limit for `fetch` or `RemoteMediaModule` ❓. Test a 20 MB .ply early. Snap Cloud storage: 1 GB total,
  **50 MB per file**, 5 GB egress, Realtime 250 KB/msg (`CLAD/specs-snap-cloud/references/docs/usage_limits.mdx`).
- **Snap Cloud vs own server:** your server already has to exist (GPU edit + SHARP), so store `patches` (JSON) and files there too.
  Snap Cloud only adds auth and realtime, and the alpha access sits on a different account. **Skip it** unless mentors say otherwise.
- `RemoteMediaModule`: `loadResourceAsGaussianSplattingAsset`, `…AsImageTexture`, `…AsBytes`, `…AsString`, `…AsGltfAsset`, plus `uploadImage` (Snap-hosted) (`d.ts:18186`).
- Permissions: Internet + Camera/Mic/Location triggers the **Transparent Permission** prompt (publishable, LED blinks). Turn on **Extended Permissions**
  in the SPECS app on the demo device. Experimental API = not publishable (watermark) (`HOWTO-AI.md`). Still unverified on the device ⏳.

## 10. Gaussian splats in LS 5.25: ✅ API, ⚠️ device performance
- Docs: "Snapchat, SPECS, Camera Kit… fully supported". "On SPECS, splats are added on top of the room". Bright, saturated captures
  read best (dark splats disappear on the additive display). Component `GaussianSplattingVisual`, Shader Graph "Gaussian Splatting"
  mode, GSAF animated frames (docs.lensstudio.com/develop/foundation/graphics-materials-and-particles/gaussian-splatting). No splat budget is documented.
- Runtime: `remoteMedia.loadResourceAsGaussianSplattingAsset(internet.makeResourceFromUrl(url), gs => visual.asset = gs, err)`.
  Formats: **.ply, .gs, .gsaf, .gfrosting** (`d.ts:18248`). `GaussianSplattingAsset.createFromBuffers(pos, scales, rotWXYZ, rgba)` for procedural or
  custom-binary loading via `loadResourceAsBytes`. `assetTransform` mat4 for the OpenCV→LS fix-up (`d.ts:7546`).
- Team results: a 3000-splat .ply imports and renders in Preview, sorted on the CPU (`PROBES-REPORT.md` P5, `LEARNINGS.md`). Device fps ⏳ (other agent).
- **SHARP:** single image → metric 3DGS .ply, OpenCV axes, <1 s on a GPU (github.com/apple/ml-sharp). **Splat count ~1 per input pixel
  (≈1M+, tens of MB) ❓.** Decimate on the server by opacity/size and stride to **≤100–150k splats (≈6–9 MB at 56 B/splat)** before upload. Brighten the colours.
  Check `LICENSE_MODEL` (research-only terms likely ❓).
- No Snap splat sample in specs-devs/samples (checked the repo tree). Splats show up in Snap blogs and Radiance Fields articles only.

---

## Recommended architecture for a 1.5-day hack (really: until Fri 13:00?)

```
[SPECS Lens]                                   [GPU box: FastAPI, behind cloudflared HTTPS]
 pinch "Dream" → ASR prompt (fallback presets)
 streaming/still frame → JPEG bytes ──POST /patch (jpeg, prompt, T_anchor_cam, anchorKey, lat/lon, heading, user{name,bitmojiPng})
                                               → image edit (Gemini/OpenAI via API, or Qwen/FLUX-Kontext local)
                                               → SHARP → decimate → .ply → patches.json
 poll GET /patch/{id} ◄─ {status, plyUrl}
 loadResourceAsGaussianSplattingAsset(plyUrl) → node under anchor, local = T_anchor_cam·C, fade in
 GET /patches?anchorKey=… → swipe carousel (UIKit) with creator name + Bitmoji PNG
 wrist card (left palm up) → tap → UIKit Frame with map (NavKit map or static tiles) + pins from /patches?bbox
```

**Build for real (in order, each step demoable):**
1. Server: `/patch` pipeline + `/patches` list + static .ply hosting, cloudflared. Test with a phone photo (2–3 h, someone off-device).
2. Lens: capture (streaming frame first) + pose → upload → poll → load splat at the capture pose **in the session world frame** (3 h).
   This is already the "wow" for the judges at the table.
3. ASR prompt on the device (1 h) + preset fallback buttons.
4. Anchor key: **one Custom Location scanned at your demo table at The EGG** (+ optionally one outside spot, grouped if ≤20 m).
   Patches are stored relative to that `LocatedAtComponent` → patches reappear after relaunch and for every other user and device (2–3 h incl. scan).
   Same-device fallback: an AnchorModule world anchor.
5. Swipe carousel of patches at the location, with creator name + uploaded Bitmoji sticker (2 h).

**Fake / simulate for the demo:**
- City-scale: seed ~10 "dreams" around Brussels in `patches.json` (lat/lon + thumbnail). Show them on the wrist→map panel and as
  GPS pins (NavigationKit arrow / billboards with distance). Only the demo-table patches have exact anchors. Other pins open the
  thumbnail and a splat preview "in hand", not world-locked.
- "Find the precise anchor": show the creator's original photo as a ghost frame at the GPS/heading-estimated pose, plus the Custom
  Location "prompt image" approach from Navigation Kit. Exact snapping only at scanned spots.
- Multi-user: one device, so switch "user" (mock name + `createMockUser(seed)`) or borrow a second team's SPECS for 5 min.
- Preview: mock GPS (Brussels), editor-branch for `onFound`, streaming camera frame. Keep a pre-baked .ply for offline fallback.

**Vision slide only:** user-created anchors anywhere (needs shared VPS: Niantic Spatial via NDK / future shared `AnchorScope`),
city-wide persistent layer, friends' dreams via the social graph (Specs accounts have none today), Mapbox native navigation.

## Decisions the user must make (tomorrow morning)

1. **Deadline reality:** is the build window until Fri 13:00 (EVENT.md) or longer? If it's ~4 h, cut to steps 1–3 + one Custom Location.
2. **Exact sharing scope:** OK with "exact only at pre-scanned spots, approximate elsewhere"? (The alternative, runtime user anchors, isn't possible.)
3. **Where to scan:** the demo table inside The EGG (reliable, judges come there) vs an outdoor Brussels spot (on theme, Wi-Fi/internet outside unclear,
   "no personal hotspots" at the venue). Recommend indoor + one optional outdoor spot.
4. **Capture source:** streaming frame (exact pose, lower res, Preview-testable) vs still capture (higher res, pose mismatch, device only).
5. **Image-edit model:** hosted API (Gemini 2.5 Flash Image / OpenAI gpt-image via RSG or direct key) vs local open model on the GPU (latency/quality).
6. **Backend:** own FastAPI + cloudflared (recommended) vs Snap Cloud (other account, alpha, 50 MB/file).
7. **Splat budget:** target splat count after decimation (start 100k; adjust once the splat agent has device fps).
8. **Identity:** upload your own name + Bitmoji PNG to your server (demo-OK, privacy-grey) vs mock users / typed names.
9. **Map:** copy the Navigation Kit map (Snap tiles, more wiring) vs a server-rendered static map image (fastest, needs a Mapbox token or OSM attribution).
10. **Experimental API:** allowed for the demo (http, depth) or keep it publishable (HTTPS only, Transparent Permission)?
