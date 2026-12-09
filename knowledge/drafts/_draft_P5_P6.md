# Draft P5 + P6: Gaussian splats / World Labs, and marker/QR tracking on SPECS (LS 5.25.2)

Sources: `Support/StudioLib.d.ts` + `Support/editor.d.ts` (p0-captest), the LS knowledge base (KB) and the Asset Library search.
WebFetch/WebSearch were **denied** in this session, so the World Labs section comes from memory and is **unverified**.
Note: a Grep scoped to the `Support/` *directory* returned a false "no match". Grep the `.d.ts` files directly.

---

## P5: Gaussian splats: ✅ native support (import + component + runtime API). ⚠️ SPECS perf/budget is undocumented

### What exists (exact names)
- **Asset:** `GaussianSplattingAsset` (StudioLib.d.ts:7546). Editor side: `Editor.Assets.GaussianSplattingAsset` (editor.d.ts:2864), with props `flipXY`, `pivot: vec3`, `recenter`, `scale: number`.
- **Component:** `GaussianSplattingVisual extends MaterialMeshVisual` (StudioLib.d.ts:12509, since LSV 243). Type strings are `"Component.GaussianSplattingVisual"` and `"GaussianSplattingVisual"`. Props: `asset`, `skipSorting`, `activeFrame`, `autoPlay`, `fps`. Methods: `play()`, `pause()`, `isPlaying()`, `get/setAnimationTime()`, `getAnimationDuration()`.
- **Runtime data API (LS 5.17+):** `getSplatCount()`, `getSplat{Positions,Scales,Rotations,Colors}()` → Float32Array, plus the matching `setSplat*()` setters. **`GaussianSplattingAsset.createFromBuffers(posXYZ, scalesXYZ, rotWXYZ, colorsRGBA)`** (LSV 345) builds splats procedurally at runtime, with no file needed.
- **Remote load:** `RemoteMediaModule.loadResourceAsGaussianSplattingAsset(resource: DynamicResource, onSuccess, onFailure)` (StudioLib.d.ts:18248). This could pull a .ply from a URL or Snap Cloud at runtime. The accepted remote format is undocumented; assume .ply.
- **Animated splats (GSAF = "Gaussian Splatting Animation Frames"):** `Editor.GaussianSplatting.createGsafFromPlyFiles(inputFiles, outputPath, settings)` with `GsafImporterSettings`. That class has `compressionProfile`: Tiny/Small/Balanced/Large/Ultra/Uncompressed/Manual, the bit sliders `bitsCenter/Color/Rotation/Scale` (4–16), `minimumOpacity` ("Splats with opacity below this threshold are discarded during import"), `preserveOrder`, `keyFrameInterval` and `quatPackingMethod`.
- **Material:** a custom Shader Graph with the Shader node in **"Gaussian Splatting" mode** (`Editor.Assets.ShaderType.GaussianSplatting`). It exposes the vertex inputs "Splat Center" and "GSplat Point Size". The docs have Colorize etc. examples.

### Formats
- ✅ **.ply** (standard 3DGS layout). Docs: *"In the Asset Browser panel, click on +, then Import Asset. Next select, the gaussian splatting .ply file you want to import."* and *"You can drag a .ply file directly into the scene hierarchy to import the asset and create a new visual."* For multi-frame imports: *"click on + then Gaussian Splatting from .ply files."*
- ❓ **.spz / .splat / .ksplat / .sog**: not mentioned anywhere in the KB or the type defs. Assume **unsupported**. Convert to .ply first with SuperSplat (playcanvas.com/supersplat/editor, which the LS docs recommend) or `spz` tools.
- On import, LS compresses the data. *"You can see the number of splats, and size that the compressed Gaussian Splatting asset file takes up inside the Lens, in the Inspector panel."* SH support is not documented. The Inspector shows only DC color; expect higher-order SH to be dropped or ignored.
- Doc: https://developers.snap.com/lens-studio/features/graphics/gaussian-splatting

### Limits, SPECS perf, Preview vs device
- The KB has **no splat-count limit and no SPECS budget**. The compatibility-list snippets returned empty for "Graphics, Material and Particles", so SPECS support is not explicitly confirmed or denied. The CLAD perf skill (`specs-lens-perf-attribution`) lists "gaussian splats/4DGS" as a perf category to A/B and to "lower splat … complexity". That implies splats run on SPECS but cost a lot.
- Rule-of-thumb guess (unverified): keep it **≤100–200k splats**, cut the count with SuperSplat crop/decimation or `minimumOpacity`, and use the Tiny/Small compression profile for Lens size. Sorting is per-frame (`skipSorting` exists).
- Lens size cap (unverified, check in Project Info) matters more than the GPU for large worlds. Use the remote load path for big scenes.
- SPECS displays are additive: dark splat regions render transparent. Brighten or colorize the splats via a GS-mode shader graph.
- Preview: should render (it's a standard visual). Device: needs a test.

### World Labs (Marble) export formats: ⚠️ UNVERIFIED (web tools denied)
From memory: Marble exports **Gaussian splats as .spz** (several resolutions, e.g. ~100k / ~500k / full ~2M), **.ply splat export**, a **collider mesh .glb** (low-poly), a **high-quality textured mesh .glb**, a **360° panorama image** and video.
- .ply splat → ✅ import directly as `GaussianSplattingAsset`. Downsample to the 100k–500k tier first.
- .spz → ❌ convert to .ply first (SuperSplat opens .spz and exports .ply).
- collider .glb → ✅ import as a mesh. Use it as an invisible `Physics.ColliderComponent` mesh shape (cut-the-wall idea) with an occluder/hidden material.
- textured mesh .glb → ✅ RenderMeshVisual. Run it through `/specs-optimize-lens-mesh` because of the size.
- panorama → ✅ inverted-sphere/skybox material. This is the cheapest "portal into another world" option.

### Fallbacks if splats are too slow on device (effort estimates)
| Option | Effort |
|---|---|
| `GaussianSplattingAsset.createFromBuffers` with fewer splats (subsample at runtime) | 0.5 h |
| Textured mesh .glb from Marble (decimated) | 0.5–1 h |
| 360° panorama on an inverted sphere seen through a "hole" (stencil/depth-mask portal) | 1–2 h |
| Point sprites via MeshBuilder (camera-facing quads, vertex colors) | 2–3 h |
| VFX Graph particles spawned from a position texture | 3–4 h |
| Spatial Image (`/specs-spatial-image`) from a single panorama frame | 1 h |

### Probe files (generated, NOT in Assets)
`python3 -I /Users/nigelhartman/Projects/SpecsHackBrussel/knowledge/_scratch/make_splat.py` was already run (stdlib only):
- `knowledge/_scratch/probe_splat.ply`: 3000 splats, colorful Fibonacci sphere shell, r = 0.3 (m), binary LE. Props: x y z nx ny nz f_dc_0..2 opacity scale_0..2 rot_0..3. 204,468 B. Scales are log(0.012). Opacity is logit(0.95). Rot is identity (w,x,y,z).
- `knowledge/_scratch/probe_splat_sh3.ply`: the same plus f_rest_0..44 (zeros), i.e. the exact INRIA 3DGS layout, in case the importer insists on SH. 745,583 B.
- `knowledge/_scratch/probe_points.ply`: x y z float + red green blue uchar. 45,214 B. Expected: either imported as a mesh/point cloud or rejected by the GS importer. Either way it's a useful data point.

---

## P6: Image/marker/QR tracking on SPECS

### Image marker tracking: ✅ native, SPECS supported
- **`MarkerTrackingComponent`** (StudioLib.d.ts:19178): `marker: MarkerAsset`, `autoEnableWhenTracking` (default true), `onMarkerFound`, `onMarkerLost`, `isTracking()`.
- **`MarkerAsset`** (19222): `height` (real-world **cm**), `getAspectRatio()`. Create it with Asset Browser **+ → Image Marker**, then set Marker Texture and Marker Height. Script-side: `createMarkerAsset()` (StudioLib.d.ts:6344).
- SPECS FAQ (https://developers.snap.com/spectacles/support/spectacles-faq/components#marker-tracking): *"Marker Tracking is supported on Spectacles. Ensure that you set the correct size (in centimeters) for the real image marker in the Image Tracker Asset within Lens Studio."*
- Marker rules (https://developers.snap.com/lens-studio/features/ar-tracking/world/marker-tracking): *"Use a PNG or JPG with a resolution of 2048 x 2048 or less"*. Use high contrast and no repetition. One example is *"a good marker for mobile, but NOT for Spectacles … because the image is highly detailed, it won't work as well when tracking from far away, or when the camera has a wide FOV, such as Spectacles."* Prefer bold features that are readable at distance.
- Snapcode tracking also exists (Image Marker vs Snapcode Marker resources). It is not confirmed on SPECS.
- The docs give no max marker count. Expect 1 tracked marker at a time per component, and multiple components cost more.
- Asset Library: **"Marker Tracking Helper"** (Spectacles section, "Provides Marker Tracking Examples"), "Extended Marker Tracking", "Marker Image", "Marker Cube", "Look At Marker".
- **Preview test:** *"To properly preview your Marker Tracking Lens in the Preview panel, you'll need to import a video of your Marker … Select the dropdown at the top of the Preview panel → + From Files."* Also: *"Face Tracking, Marker Tracking and Object Tracking will work with custom preview videos."* Use an .mp4 (h264) showing the printed marker. A still image may work too. Webcam with the marker on a phone screen also works.

### QR / barcode: ❌ no native decoder
- StudioLib.d.ts has no Barcode/QR/ImageTracking class. KB queries for "QR code Spectacles" / "barcode" return only Bluetooth docs.
- `ScanModule` (StudioLib.d.ts:6580, `scan(contexts[], onComplete(json), onFail)`) is the Snapchat cloud "Scan" (object/label recognition). It is not a QR decoder, and SPECS support is unconfirmed (⚠️).
- `ObjectTracking`/`ObjectTracking3D` are for hand/body/pet, not arbitrary objects.

### QR fallbacks (effort)
| Option | How | Effort |
|---|---|---|
| **jsQR-in-TS on camera frames** | `CameraModule.createCameraRequest()` (not in onAwake) → `requestCamera` → keep the texture in `onNewFrame`. In `UpdateEvent`: `ProceduralTextureProvider.createFromTexture(tex)` → `getPixels(0,0,w,h,Uint8Array)` (StudioLib.d.ts:31645 notes that createFromTexture *throws inside onNewFrame*). Run jsQR (pure JS, vendored as a .ts/.js file) on a ~320–480 px grayscale frame, throttled to 2–5 Hz. | 2–4 h |
| Cloud vision via RSG | `Base64.encodeTextureAsync` → Gemini/OpenAI vision "read this QR". Latency is ~1–3 s and needs RSG to work (it was blocked by the trust dialog in run 2). | 1–2 h |
| NDK native decoder (zxing-cpp/quirc) | `/specs-ndk`; this is the fastest at runtime but has the highest setup risk | 4–8 h |
| Use an **image marker instead of QR** | Print a high-contrast poster, use MarkerTrackingComponent, map marker → content | 0.5 h |

Note: camera-frame access on SPECS limits internet access unless extended permissions are on. This is the same trade-off as Bluetooth ("Accessing … disables access to privacy-sensitive … camera frame"). A local jsQR decoder avoids that problem.

---

## What the main agent should try in LS
1. **Import `knowledge/_scratch/probe_splat.ply`** (Asset Browser + → Import, or drag into the hierarchy). Check that the asset type is `GaussianSplattingAsset` and read the splat count and size in the Inspector. If the sphere looks tiny, set `scale` = 100 (m→cm), and `flipXY` if it's upside down. Then try `probe_splat_sh3.ply` and `probe_points.ply` and record which ones import.
2. Screenshot the Preview with `CaptureRuntimeViewTool` to confirm it renders. Toggle the Spectacles device preview.
3. Runtime test: a TS script that calls `GaussianSplattingAsset.createFromBuffers(...)` (1k random splats) and assigns the result to `sceneObject.createComponent("Component.GaussianSplattingVisual").asset`. This confirms procedural splats work, with no file needed.
4. If a Marble export is available: convert .spz → .ply in SuperSplat, decimate to ≤200k, import, and check the Lens size. Push to device and run a perf trace (`/specs-capture-perf-trace`).
5. **Marker:** create **+ → Image Marker** with a bold, high-contrast PNG (≤2048²) and height = the printed size in cm. Add `MarkerTrackingComponent` on an object with a child cube. In Preview → + From Files, load a short mp4 of the marker. Check `onMarkerFound` logs.
6. Optionally install the "Marker Tracking Helper" package (Spectacles section) for a ready example.
7. QR: if needed, prototype the jsQR-on-CameraModule path. CameraModule frames work in the editor; still-image `requestImage` does **not** ("Still image requests are not supported in the Lens Studio editor").
