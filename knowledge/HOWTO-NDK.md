# HOWTO: SPECS NDK (native C/C++ modules in a Lens)

CLAD skill `specs-ndk` (scaffold + build + attach). Docs: https://docs.lensstudio.com/develop/specs-ndk/overview
(v1.3.0, released 2026-11-13). **Update 2026-12-10 run 3:** the SDK is installed at `~/Dev/SpecsNDK` and a full spike
(BallTrackModule: device `.so` + simulator `.dylib` + native SpecsCamera + color-blob detection) **works in the Live Preview Simulator**.
See `knowledge/PROBES-REPORT.md` P9 and `knowledge/_draft_P9_ndk.md` (camera API call sequence). Some "unverified" notes below are now resolved there.

## What it's for
Cross-compile **aarch64 Linux `.so` libraries** that a Lens loads from TypeScript (CoreJs ABI) when you need
native speed or SPECS platform APIs that TS doesn't expose:
- `SpecsCamera`: raw camera streams + ISP control (YUV_420_888 / Y8 / JPEG), permission `CAMERA_RAW`
- Media: `SpecsPlayer`, `SpecsMediaCodec`, `SpecsMediaExtractor`, `SpecsMediaPresenter`, `SpecsMediaGLTexture` (video → GLES texture, zero copy)
- `SpecsRecorder` / `SpecsCapture` (recording), `SpecsAudioPlayback` / `SpecsAudioRecord` / `SpecsForegroundAudioSession`
- `SpecsLocation`, `SpecsLog`, `SpecsFs`. Bundled OSS: OpenSSL 3.5.7, libcurl 8.7.1, zlib 1.3.1
- Typical hack uses: custom CV (OpenCV-style per-pixel work on camera frames), a C++ physics/sim/DSP core, porting an existing C lib.
- Related: to **stream/record** camera+AR+mic, don't write a module. Install the **`NDKCapture`** package.

## ⚠️ Key surprise: `getFrameRGBA()` is NOT the camera
The CLAD scaffold's `--with-rgba-frame` export returns a **256×256 animated test gradient** generated in C++
(`fill_animated_gradient_rgba`), plus a `FlippedImage.lspkg` prefab to show it. It demonstrates the buffer-passing
pattern (C++ → `ArrayBuffer` → `ProceduralTextureProvider`). For real camera pixels you write the `SpecsCamera`
code yourself (client → `camerasGet` → `cameraStreamsGet` → `SpecsCameraStream_add` with a frame callback;
the frame is valid **only inside the callback**, so copy it).
The image shows **upside-down**: flip UV.y in the shader.

## Prerequisites (this Mac)
| Need | Status here |
|---|---|
| macOS host; SDK tarball `specsndk-armv8-1.3.0-darwin21-x86_64.tar` (**~337 MB xz**, ~3 GB extracted) | not downloaded; 88 GB free |
| Host tools are **x86_64** (clang 18.1.8, lld, ninja bundled) → Rosetta 2 on Apple Silicon | arm64 Mac, Rosetta present ✅ (needed? unverified) |
| CMake ≥ 3.24 (older versions silently skip the permission-manifest embed → the device rejects the `.so`) | `/opt/homebrew/bin/cmake` 4.3.3 ✅ |
| Simulator build (to run in LS Preview): Apple silicon + Xcode CLT + CMake ≥ 3.24 | Xcode at `/Applications/Xcode.app` ✅ |
| Device: **SPECS OS ≥ 3.0.0** | check the device |
| Python 3 (for the CLAD tools) | ✅ |
No account or login is needed. The manifest + archive are public. GPL/LGPL notices ship in `licenses/`.

Download URLs (from the Downloads page):
- Manifest: `https://raw.githubusercontent.com/specs-devs/ndk/refs/heads/main/specsndk-latest.json`
- macOS: `https://downloads.ctfassets.net/xyb83mibqg29/2oQP7IyTOg1NxIBG52R2qq/ecd02a13ca61fef0017a9c76d74a8254/specsndk-armv8-1.3.0-darwin21-x86_64.tar`
- (Windows ~146 MB: `.../2YRenWvNLRHmvd5seqn4fA/.../specsndk-armv8-1.3.0-mingw32-x86_64.tar`)

## Setup (exact steps, ~10–20 min incl. download on venue Wi-Fi)
```bash
SK=~/.codex/plugins/cache/ls-extensions/ls-clad/1.2.0/skills/specs-ndk
python3 $SK/tools/specsndk.py check     # JSON: status missing|outdated|current…, cmake.found
python3 $SK/tools/specsndk.py install   # downloads, verifies size+version, extracts to ~/Dev/SpecsNDK, clears quarantine
```
Don't curl it by hand: the tool stages, verifies and swaps atomically (override the root with `SPECSNDK_ROOT` / `--root`).
Manual alternative: `tar -xJf specsndk-armv8-1.3.0-darwin21-x86_64.tar` (it's XZ despite the `.tar` name).

## The specs-ndk skill flow
1. **Scaffold** into the existing Lens project (`--out` = the folder containing `Assets/`):
   ```bash
   python3 $SK/tools/scaffold.py --name BallSimModule --out /abs/path/projects/pN-slug              # ping() only
   python3 $SK/tools/scaffold.py --name BallSimModule --out /abs/path/projects/pN-slug --with-rgba-frame
   ```
   This creates `pN-slug/BallSimModule/{BallSimModule.cpp,.hpp,HostFunctionWrapper.hpp,CMakeLists.txt,build.sh,README.md}`,
   `Assets/Scripts/BallSimNativeModule.ts` (types + `@BallSimNativeModule()` field decorator + `.load()`),
   `Assets/Scripts/BallSimController.ts`, and with RGBA also `Assets/Prefabs/FlippedImage.lspkg`.
   Naming: FeatureName = ModuleName minus a trailing `Module`. Use `--force` to overwrite.
2. **Build**: `cd pN-slug/BallSimModule && bash ./build.sh` → `libBallSimModule.so` copied to `Assets/NativeModules/`.
   (Or: `cmake -S . -B build -DSPECSNDK_ROOT=$HOME/Dev/SpecsNDK -DCMAKE_BUILD_TYPE=Release && cmake --build build`.)
3. **Attach the controller** (MCP): `ExecuteEditorCode { path: "$SK/actions/attach-controller.ts", args: { featureName: "BallSim" } }`
   → `created` | `alreadyPresent`. Then save.
4. **Add exports**: in C++ `assignNativeFunctions` → `register_export(runtime, moduleObject, "step", step_impl)`.
   Validate args, return a `CoreJsAbiValue`, on error `set_string_error_value` + `CoreJsAbiValueKindError`.
   **Update in the same change**: `<Feature>NativeExports` type in `<Feature>NativeModule.ts` and the controller.

TS side (generated pattern):
```ts
@component
export class BallSimController extends BaseScriptComponent {
  @BallSimNativeModule() private nativeExports: BallSimNativeExports | null = null;
  onAwake() { BallSimNativeModule.load(this, this.onNativeLibraryLoaded); } // async requireAsset("../NativeModules/libBallSimModule.so")
  protected onNativeLibraryLoaded(lib: BallSimNativeExports) { print("ping -> " + lib.ping()); }
}
```
Simple C++ host function shape:
```cpp
CoreJsAbiValueOrError ping_impl(CoreJsAbiRuntime*, const CoreJsAbiValue*, const CoreJsAbiValue*, size_t) {
  return {CoreJsAbiValue{.kind = CoreJsAbiValueKindNumber, .data = {.number = 1.0}}};
}
```
Linking SPECS APIs in CMake: `target_link_libraries(BallSimModule PRIVATE specs_camera specs_log)`.

## Preview (macOS Simulator, beta)
Yes, LS Preview can run native code, **but only as a second, macOS build**:
```bash
NDK=$HOME/Dev/SpecsNDK
cmake -B build-simulator -DCMAKE_TOOLCHAIN_FILE="$NDK/SpecsNDK-Toolchain-Simulator-macOS.cmake" -DCMAKE_BUILD_TYPE=Release
cmake --build build-simulator     # → lib<Name>.dylib (arm64 Mach-O), copy next to the .so
```
`Assets/NativeModules/libX.so` (device) + `libX.dylib` (simulator). Same base name.
- Implemented in the simulator: **camera**, log, fs (`specs_fs` must be linked only in the sim: `if(SPECSNDK_SIMULATOR) …`).
- **Stubs** (return success, do nothing): audio playback/record, foreground audio, location, media, recorder, capture, player.
- The CLAD `build.sh` builds **only the device `.so`**. You must add the simulator build yourself.
  ✅ Verified run 3: the **editor Preview never loads native libs** (`native library runtime load is simulator-only` →
  `[NativeLibraryAsset] Cannot load: library is empty`). Run in the **Live Preview Simulator** (`RunAndCollectLogsTool previewName:"Simulator"`).
- ✅ Verified run 3: the scaffold's `CMakeLists.txt` works **unchanged** with the simulator toolchain. In the Simulator, SpecsCamera is real
  (Left/Right RGB + Grayscale, 640×480 / 1280×960 @30 streaming).

## Build/deploy loop
edit C++ → `build.sh` (+ simulator build) → LS re-imports the changed `.so`/`.dylib` (if not: reimport, or touch + save)
→ Preview (sim) or **Send to Device** → filter logs for your `print` prefix. A cold build takes seconds, incremental builds less.
Permissions: the toolchain embeds a `.snap.permissions` ELF section (CAMERA_RAW, INTERNET via curl/OpenSSL/sockets…).
Check it with `readelf` / `specs-perm-read.py`. **Publishing a Lens with a native module: not documented** (unverified,
assume a demo-only/drafts flow). How CAMERA_RAW interacts with Transparent Permission isn't documented either (unverified).

## Risk assessment for the 2-day hack
| Item | Estimate |
|---|---|
| SDK download + install + `ping()` on the device | 45–90 min (download on venue Wi-Fi is the wildcard) |
| Same in Preview via simulator `.dylib` | +30–60 min, beta, unverified |
| A real `SpecsCamera` pipeline → texture | 4–8 h C API work; device-only debugging (no debugger shown in the docs) |
| Custom C++ game/physics core called per frame | 2–4 h, but the gain over TS is unclear at our scale |
**Verdict: not worth it for an action game tomorrow.** TS already gives camera frames (verified in Preview, 30 fps),
depth, World Query, physics, and RSG for AI. Use the NDK only if the idea *needs* an existing C/C++ library or raw ISP/codec
access, and someone owns it full-time with a fallback in TS. If you want to try it, do the
`check` → `install` → scaffold → `ping()` on the device spike in the **first 90 min of day 1** and drop it if it fails.
**Pre-download tonight** (337 MB) if there's any chance you'll use it.
