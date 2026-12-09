# P9 (draft): SPECS NDK probe — BallTrackModule (C++/build half)

Night of 2026-12-09/10, ~00:25–00:52. LS 5.25.2, SpecsNDK 1.3.0 at `~/Dev/SpecsNDK`, CMake 4.3.3, AppleClang 17 (Xcode).
Project: `projects/p0-captest`. Nothing was attached to the scene and nothing was run in Lens Studio. The only LS tool used was RecompileTypeScriptTool.

## TL;DR
- Scaffold, device `.so` and simulator `.dylib` all **built without errors on the first try**. The stock CMakeLists works unchanged with the simulator toolchain, so the "unverified" point in HOWTO-NDK is now verified.
- The `.snap.permissions` ELF section is filled in **automatically from imported symbols**. Linking `SpecsCameraStream_add` gives `SNAP_PERMS_V1\0CAMERA_RAW\0`. There is no manifest to write.
- The NDK camera API has **no intrinsics**. Use the Lens API `global.deviceInfoSystem.getTrackingCameraForId(CameraModule.CameraId.Default_Color)`, which returns a `DeviceCamera` with `focalLength`, `principalPoint`, `resolution`, `pose` and `unproject()`.
- Detector selfTest: the algorithm passes every case (ball within 0.2 px, radius within 0.4 px; see below). It was checked with a Python port that uses the same seed and the same integer math. **The C++ host binary compiled, but the sandbox did not let me execute it**, so there are no C++ timings yet. Run it in the morning (command below).
- Still needs LS verification: library load in Preview (`.dylib` pick-up), selfTest on device, `startCamera` on device and in the simulator, and the coordinate conventions.

## a) Scaffold + device build
```bash
SK=~/.codex/plugins/cache/ls-extensions/ls-clad/1.2.0/skills/specs-ndk
python3 $SK/tools/scaffold.py --name BallTrackModule --out /Users/nigelhartman/Projects/SpecsHackBrussel/projects/p0-captest
# -> BallTrackModule/{BallTrackModule.cpp,.hpp,HostFunctionWrapper.hpp,CMakeLists.txt,build.sh,README.md}
#    Assets/Scripts/BallTrackNativeModule.ts, Assets/Scripts/BallTrackController.ts   (0.05 s)
cd BallTrackModule && time bash ./build.sh
```
Output (ping-only):
```
-- The CXX compiler identification is Clang 18.1.8   (SDK clang, x86_64 under Rosetta)
-- Configuring done (38.7s)          <- first configure is slow (Rosetta warm-up / compiler checks)
[100%] Linking CXX shared library libBallTrackModule.so
specs-perm-embed: embedding .snap.permissions into BallTrackModule
specs-perm-embed: .../build/libBallTrackModule.so <- .snap.permissions (0 permission(s))
Copied libBallTrackModule.so to .../Assets/NativeModules
bash ./build.sh  2.42s user 1.01s system 7% cpu 43.854 total
```
- ping-only `.so` is 18,848 B, aarch64 ELF. NEEDED: libc++.so.1, libm.so.6, libc.so.6.
- Final `.so` (with camera + detector) is **66,296 B**. NEEDED adds `libspecs_camera.so.2` and `ld-linux-aarch64.so.1`. `.snap.permissions` is 25 B: `SNAP_PERMS_V1\0CAMERA_RAW\0`.
- Incremental rebuild of both targets takes about 2–5 s.
- Lens Studio auto-imported both files (it created `.so.meta` and `.dylib.meta` itself).
- Permissions mechanism: the SDK file `sysroots/armv8a-snap-linux/usr/share/specsndk/specs-permissions.json` maps imported symbols to permissions. Examples:
  - `SpecsCameraStream_add`, `setupCapture` and `captureOnce` map to CAMERA_RAW.
  - `SpecsAudioRecord_*` maps to MICROPHONE_RAW.
  - `SpecsLocation_getCachedLocation` maps to GPS_RAW.
  - `socket`, `connect`, `getaddrinfo` and `curl_easy_perform` map to INTERNET.

  The headers also carry `SPECS_REQUIRES_PERMISSION(CAMERA_RAW)`. You **declare nothing**: linking the symbol is the declaration.
- Inspecting the ELF: running the SDK's `readelf`/`llvm-objdump` binaries was **blocked by the sandbox** in this session. I wrote a tiny pure-Python ELF reader instead: `python3 BallTrackModule/tools/elf_sections.py lib.so .snap.permissions`. It lists sections, hex-dumps the section, and prints exports, Specs imports and NEEDED.

## b) Simulator `.dylib`
```bash
cmake -S . -B build-simulator -DCMAKE_TOOLCHAIN_FILE=$HOME/Dev/SpecsNDK/SpecsNDK-Toolchain-Simulator-macOS.cmake -DCMAKE_BUILD_TYPE=Release
cmake --build build-simulator     # configure 1.4 s, build 0.56 s
```
- **No errors and no CMakeLists changes needed.** The scaffold's `if(NOT CMAKE_TOOLCHAIN_FILE)` guard leaves the simulator toolchain alone.
- How the headers resolve:
  - The `abi.h` check passes because the armv8a path exists in the macOS tarball.
  - Specs headers come from `sysroots/x86_64-specsndk-darwin21/usr/include`.
  - The simulator libs come from `.../usr/lib/specs-simulator/` (arm64 dylibs, `@rpath`; "Lens Studio provides the rpath").
- The simulator toolchain defines `SPECSNDK_SIMULATOR` as both a CMake variable and `-D`. The guard (`if(SPECSNDK_SIMULATOR)`) is only needed for `specs_fs`, which this module doesn't use.
- Result: `libBallTrackModule.dylib` is 94,120 B, Mach-O arm64. `otool -L` shows `@rpath/libspecs_camera.2.dylib`, libc++ and libSystem.
- **`build.sh` now builds both** (device, then simulator on Darwin) and copies `.so` + `.dylib` into `Assets/NativeModules/`. Use `SKIP_SIM=1` for device only. `OUTPUT_SO_DIR` is now relative to the script.
- Not verified: whether `requireAsset("../NativeModules/libBallTrackModule.so")` actually picks up the `.dylib` in Preview.

## c) Camera API (SpecsCamera, `libspecs_camera.so.2`; headers `SpecsCameraManager.h`, `SpecsCameraStructures.h`, `SpecsCameraDefinitions.h`)
No samples or docs ship in the SDK tarball, only the headers. Call sequence:
1. `SpecsCameraClient_create(&client)`. `*client` must be NULL on entry. Returns `SpecsCamera_Result_t`: 0 OK, 1 generic, 2 INVALID_ARGUMENT, 3 SERVICE_CONNECTION_FAILED, 4 PERMISSION_DENIED.
2. `SpecsCamera_camerasGet(client, &SpecsCamera_CameraInfo_t* arr, &count)`. Each entry has `{location bitmask, modality COLOR|MONO, name[64]}`. Location bits: TOP 1, BOTTOM 2, LEFT 4, RIGHT 8, INNER 16, OUTER 32, WORLD_FACING 64, USER_FACING 128. The arrays are library-owned and stay valid until the client is destroyed.
3. `SpecsCamera_cameraStreamsGet(client, location, modality, &SpecsCamera_StreamDescription_t* arr, &count)`. Use the exact location mask from step 2. Each description has:
   - `width` and `height`
   - `operation`: STREAMING (1) or SNAPSHOT (2)
   - `frame_rate` (a rational; the advertised maximum)
   - `quality`: PERFORMANCE, BALANCED or ENHANCED
   - `configs[]`, where the image format is config tag `SPECSCAMERA_CONFIGTAG_IMAGE_FORMAT` (8), stored as int64
   - `description` label ending in ",streaming" or ",snapshot"
4. **Copy** a STREAMING description. Set `callbacks.frame_callback`, `callbacks.notification_callback` and `cbk_context`. Optionally lower `frame_rate` (it is the minimum you need). Then call `SpecsCameraStream_add(client, &desc, &streamId)`. This call **needs CAMERA_RAW**.
5. Frame callback `void(const SpecsCamera_Frame_t*, void*)`:
   - The frame has `timestamp_ns` (CLOCK_MONOTONIC) and `buffer_info{fd, image_format, image_width/height, num_channels, channel_data[3], channel_length[3], channel_row_strides[3], channel_pixel_strides[3]}` plus metadata.
   - **Lifetime: the frame, its metadata and its planes are borrowed and valid only during the callback.** Copy what you need and return quickly. Holding frames too long leads to `SPECSCAMERA_STREAMNOTIFY_CLIENT_EVICTION`.
   - `channel_data` can be NULL ("not directly mapped"), in which case there is only an `fd`. My code counts these as `unmappedFrames` and does not mmap.
   - `SpecsCameraStream_frameValidity()` returns how long a frame stays valid.
6. Notifications: INTERRUPTION_START (0), INTERRUPTION_OVER (1), CLIENT_EVICTION (2: remove and re-add the stream), CAMERA_ACCESS_REVOKED (3).
7. Teardown: `SpecsCameraStream_remove(client, id)`, then `SpecsCameraClient_destroy(client)`. Do **not** hold your frame mutex while removing, because an in-flight callback may be waiting on it.
- Formats: YUV_420_888 (0), Y8 (1), JPEG (2). Use YUV (Y plane + U/V planes with pixel stride, NV12-like when pixelStride is 2).
- Other entry points: `SpecsCameraStream_configChange` (cannot change the format), and `setupCapture` + `captureOnce` for stills (60 s idle teardown).
- **No intrinsics, calibration or extrinsics anywhere in the NDK headers** (checked with grep for focal, intrinsic, principal, calibration).
- Lens API side: `DeviceCamera.focalLength` and `principalPoint` are in pixels of `DeviceCamera.resolution`, with the origin at the centre of the top-left pixel. `DeviceCamera.pose` maps camera space to device reference space, and `unproject(normalizedTopLeft, absDepth)` returns a point in device reference space. Also note `CameraModule.getCameras()` and `createStreamingSession()` (Lens Scripting 368/387): the TS side now has a streaming API too, and `getCameras` returns empty off-device.
- Note: on SPECS (2026) `Default_Color` is the **right** camera, and `Left_Color` throws. `startCamera` therefore defaults to the first world-facing colour camera. Pass `locationMask: 8` (RIGHT) or `4` (LEFT) to choose.

### Module exports (C++ `BallTrackModule.cpp`, detector core `detector.cpp` / `detector.hpp`, no SDK deps)
| export | returns |
|---|---|
| `ping()` | `1` |
| `version()` | `{version:"balltrack-0.1", simulator:boolean}` |
| `setColor(hMinDeg, hMaxDeg, sMin01, vMin01[, minArea])` | `true`. Hue wraps if hMin > hMax. Default orange is 8..45°, s ≥ 0.45, v ≥ 0.30, minArea 6. |
| `selfTest()` | `{pass, passRgb, passYuv, expected:{cx:100,cy:60,r:20,w:320,h:240}, rgb:{…}, yuv160:{…}, synthMs, yuvConvMs, detectAvgMs}` |
| `startCamera({width=160,height=120,minFps=30,preferWidth=640,locationMask=0})` | `{ok, step?, result?, camera, streamId, procW, procH, streams, cameras}` |
| `stopCamera()` | `true` |
| `cameraStatus()` | `{streaming, camera, frames, unmappedFrames, unsupportedFrames, srcW, srcH, srcFormat, convMs, lastNotification, notifications}` |
| `detect()` | `{found, cx, cy, r, rBox, area, maskCount, blobs, w, h, ms, frame, fresh, frameId, convMs, srcW, srcH, tsMs}` |
| `detectRGBA(arrayBuffer, w, h[, procW, procH])` | same shape as `detect()`; the fallback for pixels read in TS |
| `getIntrinsics()` | `{available:false, reason, srcW, srcH, procW, procH}`, because the NDK has no intrinsics |

How it works:
- The camera thread downscales each YUV frame (nearest neighbour, BT.601 full-range, **assumed**) to a 160×120 RGB copy under a mutex.
- `detect()` runs on the JS thread on a copy of that image. It applies an HSV threshold, runs a 4-connected flood fill, and takes the **largest blob**. The centroid gets a +0.5 pixel-centre offset. `r = sqrt(A/π)`, and `rBox = (bw+bh)/4`.
- Y8 frames are replicated to grey. JPEG frames are counted as unsupported.

### Host selfTest
- C++ host test: `BallTrackModule/test/test_detector.cpp`, plus a CMakeLists for it. It **compiles cleanly** (`cmake -S test -B test/build && cmake --build test/build`). Running `test/build/test_detector` (and calling `c++` directly) was **denied by the sandbox**. **TODO: run it** to get timings:
  ```bash
  cd BallTrackModule/test && c++ -std=c++17 -O2 -I.. test_detector.cpp ../detector.cpp -o test_detector && ./test_detector
  ```
  It covers 320×240, 640×480 and 1280×960, each as full-res RGB, NV12→160×120 and NV12→320×240, plus a negative case and a wrapped red hue.
- Algorithm validated with `python3 -I test/crosscheck_detector.py --big`, a line-for-line port with the same xorshift seed and integer math:
  ```
  320x240 exp (100,60,r20): rgb full-res cx=100.00 cy=60.00 r=20.06 rBox=20.0 blobs=1
                            nv12->160x120 (exp 50,30,r10): 50.03, 30.02, r10.17
                            nv12->320x240: 100.01, 59.97, r20.37
  640x480 exp (200,120,r40): rgb 200.00,120.00,r39.99 | ->160x120 49.81,29.81,r10.09 | ->320x240 100.01,60.02,r20.18
  negative (no ball): found=False (118 speckle px, 0 blobs >= 6)
  red, hue wrap 340..20, exp (200,150,r25): 200.00,150.00,r25.08
  ```
  The selfTest pass tolerance is ±1 px for position and radius, and every case is well inside it. Expected C++ cost at 160×120 is well under 1 ms (19.2k pixels, one pass plus flood fill), but that is **unmeasured**.

### TS
- `Assets/Scripts/BallTrackNativeModule.ts` has the full types for all exports. The loader still uses `requireAsset("../NativeModules/libBallTrackModule.so")`, relative to this file.
- **Controller: `Assets/Scripts/Probes/BallTrackController.ts`, class `BallTrackController`.** I moved it out of the scaffold location and deleted `Assets/Scripts/BallTrackController.ts` and its `.meta`. Nothing in the scene referenced it.
- Inputs: `cameraObject` (SceneObject, the main camera with Device Tracking), `debugSphere` (SceneObject, optional), `ballDiameterCm` (6.5), `hueMin`/`hueMax`/`satMin`/`valMin`/`minArea`, `procWidth`/`procHeight` (160/120), `locationMask` (0), `detectEvery` (3), `logEvery` (30), `fallbackHFovDeg` (64, a guess), `useUnproject` (true), `tsPixelFallback` (true).
- Flow: load the library, then print:
  - `[PROBE ndk] ping -> 1`
  - version
  - the selfTest line
  - intrinsics
  - the `startCamera -> {...}` result. If that fails, it switches to the TS fallback: CameraModule `Default_Color` texture → `ProceduralTextureProvider.createFromTexture` + `getPixels` → `detectRGBA`. This is slow, creates a new texture per call, and the y-flip is a guess.

  After that, `UpdateEvent` runs `detect()` every 3rd frame, and every 30 frames it logs avg ms, found/N, the last result, the world position and cameraStatus.
- 3D conversion:
  - Intrinsics come from DeviceCamera, scaled to the processed size: `fx = f.x * procW / res.x`, and `cx0 = (pp.x + 0.5) * procW / res.x`.
  - Depth: `depth = fx * D / (2 r)`.
  - If `useUnproject` is on and DeviceCamera plus `cameraObject` exist: `world = cameraObject.worldTransform.multiplyPoint(deviceCamera.unproject(vec2(u/procW, v/procH), depth))`.
  - Otherwise, manual pinhole: `local = ((u-cx0)·d/fx, -(v-cy0)·d/fy, -d)`, and `world = camPos + camRot * local`.
  - `debugSphere.setWorldPosition(world)`.
- `RecompileTypeScriptTool` reports **succeeded** (whole project).

## d) OpenCV?
Not needed for a single-colour ball: HSV threshold plus the largest connected blob is about 150 lines of C++ and runs well under a millisecond at 160×120. OpenCV would only help for Hough circles, Kalman/optical flow or ArUco.

Cross-compiling OpenCV is feasible because the SDK ships a full CMake toolchain:
- `cmake -DCMAKE_TOOLCHAIN_FILE=SpecsNDK-Toolchain-Clang.cmake -DBUILD_LIST=core,imgproc -DBUILD_SHARED_LIBS=OFF -DWITH_*=OFF`, static, linked into the module.
- Estimate: 1–2 h including fiddling (NEON is on by default for aarch64). It would add about 3–6 MB to the `.so`.
- The simulator needs a second, arm64 macOS build. Homebrew OpenCV won't do, because the simulator toolchain restricts find_root to the macOS SDK.
- Not worth it for the hack.

## Still needs Lens Studio / device verification
1. Attach `BallTrackController` (Probes) to a SceneObject. Set `cameraObject` to the main Camera and `debugSphere` to e.g. ProbeSphere. Check that Preview prints `[PROBE ndk] ping -> 1`, which proves the `.dylib` is picked up for a `.so` `requireAsset`.
2. selfTest in Preview and on device: are the logged `pass=true` and `detectAvgMs` real C++ timings?
3. `startCamera` in the simulator: the simulator's camera is "real". Which feed does it use, and does it report YUV? On device: does a Lens with a CAMERA_RAW `.so` need extra consent, and does it conflict with Transparent Permission or experimental APIs? Log the `result` code (4 = PERMISSION_DENIED).
4. Which streams are advertised (logged in `streams`), whether `channel_data` is mapped or NULL, and whether chroma is full- or limited-range.
5. Whether the NDK stream geometry matches `DeviceCamera.resolution`, or if it's cropped/scaled (that would break the intrinsics scaling). Also confirm the units of `unproject` depth (cm?) and its sign conventions, by comparing the `useUnproject` on/off results.
6. The TS-fallback `getPixels` row order (y-flip).
7. Publishing a Lens with a native module: still undocumented.

## Files
- `projects/p0-captest/BallTrackModule/`: `BallTrackModule.cpp`, `.hpp`, `HostFunctionWrapper.hpp`, `detector.cpp`, `detector.hpp`, `CMakeLists.txt` (adds detector + `specs_camera`), `build.sh` (device + simulator), `README.md` (scaffold), `tools/elf_sections.py`, `test/test_detector.cpp`, `test/CMakeLists.txt`, `test/crosscheck_detector.py`. Build dirs: `build/`, `build-simulator/`, `test/build/` (should be gitignored).
- `projects/p0-captest/Assets/NativeModules/libBallTrackModule.so` (66,296 B) and `libBallTrackModule.dylib` (94,120 B).
- `projects/p0-captest/Assets/Scripts/BallTrackNativeModule.ts`, `Assets/Scripts/Probes/BallTrackController.ts`.
