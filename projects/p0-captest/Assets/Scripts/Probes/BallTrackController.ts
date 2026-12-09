// P9 NDK probe: colour-ball tracking in C++ (libBallTrackModule.so / .dylib) -> 3D position.
// Logs are prefixed "[PROBE ndk]".
import {
    BallTrackNativeModule,
    type BallTrackDetectResult,
    type BallTrackNativeExports,
} from "../BallTrackNativeModule";

@component
export class BallTrackController extends BaseScriptComponent {
    @input
    @hint("Main camera SceneObject (with Device Tracking). Used as device reference for camera->world.")
    @allowUndefined
    cameraObject: SceneObject;

    @input
    @hint("Optional object moved to the detected ball position")
    @allowUndefined
    debugSphere: SceneObject;

    @input
    @hint("Real ball diameter in cm")
    ballDiameterCm: number = 6.5;

    @input
    @hint("HSV hue min (deg). If hueMin > hueMax the range wraps through 0 (red).")
    hueMin: number = 8;

    @input
    hueMax: number = 45;

    @input
    @hint("Saturation min 0..1")
    satMin: number = 0.45;

    @input
    @hint("Value (brightness) min 0..1")
    valMin: number = 0.3;

    @input
    @hint("Minimum blob area in processed pixels")
    minArea: number = 6;

    @input
    @hint("Processed image width/height (native downscale target)")
    procWidth: number = 160;

    @input
    procHeight: number = 120;

    @input
    @hint("SpecsCamera location bits: 0 any, 4 LEFT, 8 RIGHT")
    locationMask: number = 0;

    @input
    @hint("Run detect() every N frames")
    detectEvery: number = 3;

    @input
    @hint("Print timing every N frames")
    logEvery: number = 30;

    @input
    @hint("Fallback horizontal FOV (deg) if DeviceCamera intrinsics are unavailable (guess)")
    fallbackHFovDeg: number = 64;

    @input
    @hint("Use DeviceCamera.unproject (includes camera->device offset). Off = manual pinhole from camera transform.")
    useUnproject: boolean = true;

    @input
    @hint("If the native camera fails (e.g. in Preview), read CameraModule texture pixels in TS and call detectRGBA")
    tsPixelFallback: boolean = true;

    @BallTrackNativeModule()
    private nativeExports: BallTrackNativeExports | null = null;

    private frame = 0;
    private nativeCameraOk = false;
    private deviceCamera: DeviceCamera | null = null;
    // intrinsics in processed-image pixels (origin top-left corner)
    private fx = 0;
    private fy = 0;
    private cx0 = 0;
    private cy0 = 0;
    private intrSource = "none";
    private sumMs = 0;
    private nDetect = 0;
    private nFound = 0;
    private lastResult: BallTrackDetectResult | null = null;

    // TS pixel fallback
    private cameraModule: CameraModule | null = null;
    private camTex: Texture | null = null;
    private procTex: Texture | null = null;
    private pixels: Uint8Array | null = null;

    onAwake() {
        BallTrackNativeModule.load(this, this.onNativeLibraryLoaded);
    }

    protected onNativeLibraryLoaded(lib: BallTrackNativeExports) {
        print("[PROBE ndk] ping -> " + lib.ping());
        try {
            print("[PROBE ndk] version -> " + JSON.stringify(lib.version()));
        } catch (e) {
            print("[PROBE ndk] version ERROR " + e);
        }

        try {
            const t = lib.selfTest();
            print(
                "[PROBE ndk] selfTest pass=" + t.pass +
                    " rgb(320x240)={cx:" + t.rgb.cx.toFixed(2) + ",cy:" + t.rgb.cy.toFixed(2) + ",r:" + t.rgb.r.toFixed(2) +
                    ",ms:" + t.rgb.ms.toFixed(3) + "} yuv160={cx:" + t.yuv160.cx.toFixed(2) + ",cy:" + t.yuv160.cy.toFixed(2) +
                    ",r:" + t.yuv160.r.toFixed(2) + ",ms:" + t.yuv160.ms.toFixed(3) + "} expected=" + JSON.stringify(t.expected) +
                    " detectAvgMs=" + t.detectAvgMs.toFixed(3) + " yuvConvMs=" + t.yuvConvMs.toFixed(3)
            );
        } catch (e) {
            print("[PROBE ndk] selfTest ERROR " + e);
        }

        try {
            lib.setColor(this.hueMin, this.hueMax, this.satMin, this.valMin, this.minArea);
        } catch (e) {
            print("[PROBE ndk] setColor ERROR " + e);
        }

        this.setupIntrinsics();

        try {
            const s = lib.startCamera({
                width: this.procWidth,
                height: this.procHeight,
                minFps: 30,
                preferWidth: 640,
                locationMask: this.locationMask,
            });
            this.nativeCameraOk = s.ok;
            print("[PROBE ndk] startCamera -> " + JSON.stringify(s));
        } catch (e) {
            print("[PROBE ndk] startCamera ERROR " + e);
        }
        if (!this.nativeCameraOk && this.tsPixelFallback) this.startTsFallback();

        this.createEvent("UpdateEvent").bind(() => this.onUpdate());
        this.createEvent("OnDestroyEvent").bind(() => {
            try {
                this.nativeExports?.stopCamera();
            } catch (e) {
                // ignore
            }
        });
    }

    /** Lens API intrinsics: DeviceCamera.focalLength / principalPoint / resolution (pixels). */
    private setupIntrinsics() {
        let dc: DeviceCamera | null = null;
        try {
            dc = global.deviceInfoSystem.getTrackingCameraForId(CameraModule.CameraId.Default_Color);
        } catch (e) {
            print("[PROBE ndk] getTrackingCameraForId(Default_Color) ERROR " + e);
        }
        if (!dc) {
            try {
                dc = global.deviceInfoSystem.getTrackingCamera();
            } catch (e) {
                print("[PROBE ndk] getTrackingCamera ERROR " + e);
            }
        }
        this.deviceCamera = dc;
        if (dc && dc.resolution && dc.resolution.x > 0 && dc.focalLength.x > 0) {
            const sx = this.procWidth / dc.resolution.x;
            const sy = this.procHeight / dc.resolution.y;
            this.fx = dc.focalLength.x * sx;
            this.fy = dc.focalLength.y * sy;
            // principalPoint origin = centre of top-left pixel -> +0.5 to corner origin, then scale
            this.cx0 = (dc.principalPoint.x + 0.5) * sx;
            this.cy0 = (dc.principalPoint.y + 0.5) * sy;
            this.intrSource = "DeviceCamera res=" + dc.resolution.x + "x" + dc.resolution.y +
                " f=" + dc.focalLength.x.toFixed(1) + "," + dc.focalLength.y.toFixed(1) +
                " pp=" + dc.principalPoint.x.toFixed(1) + "," + dc.principalPoint.y.toFixed(1);
        } else {
            const f = this.procWidth / 2 / Math.tan((this.fallbackHFovDeg * Math.PI) / 360);
            this.fx = f;
            this.fy = f;
            this.cx0 = this.procWidth / 2;
            this.cy0 = this.procHeight / 2;
            this.intrSource = "fallback hfov=" + this.fallbackHFovDeg;
        }
        print(
            "[PROBE ndk] intrinsics(" + this.intrSource + ") -> proc " + this.procWidth + "x" + this.procHeight +
                " fx=" + this.fx.toFixed(2) + " fy=" + this.fy.toFixed(2) + " cx0=" + this.cx0.toFixed(2) + " cy0=" + this.cy0.toFixed(2)
        );
    }

    private startTsFallback() {
        try {
            this.cameraModule = require("LensStudio:CameraModule") as CameraModule;
            const req = CameraModule.createCameraRequest();
            req.cameraId = CameraModule.CameraId.Default_Color;
            this.camTex = this.cameraModule.requestCamera(req);
            print("[PROBE ndk] TS fallback: CameraModule texture " + this.camTex.getWidth() + "x" + this.camTex.getHeight());
        } catch (e) {
            print("[PROBE ndk] TS fallback ERROR " + e);
            this.camTex = null;
        }
    }

    /** Reads the camera texture in TS and returns detectRGBA() on it (slow path, for Preview). */
    private detectFromTexture(lib: BallTrackNativeExports): BallTrackDetectResult | null {
        if (!this.camTex) return null;
        const w = this.camTex.getWidth();
        const h = this.camTex.getHeight();
        if (w <= 0 || h <= 0) return null;
        const t0 = getRealTimeNanos();
        // Copy into a procedural texture (CPU-readable), then read the pixels.
        this.procTex = ProceduralTextureProvider.createFromTexture(this.camTex);
        if (!this.pixels || this.pixels.length !== w * h * 4) this.pixels = new Uint8Array(w * h * 4);
        (this.procTex.control as ProceduralTextureProvider).getPixels(0, 0, w, h, this.pixels);
        const readMs = (getRealTimeNanos() - t0) / 1e6;
        const r = lib.detectRGBA(this.pixels.buffer as ArrayBuffer, w, h, this.procWidth, this.procHeight);
        // getPixels rows start at the bottom (GL convention) -> flip y. Verify in Preview.
        r.cy = r.h - r.cy;
        if (this.frame % this.logEvery === 0) print("[PROBE ndk] TS readback " + w + "x" + h + " " + readMs.toFixed(2) + " ms");
        return r;
    }

    private onUpdate() {
        const lib = this.nativeExports;
        if (!lib) return;
        this.frame++;
        if (this.frame % Math.max(1, this.detectEvery) !== 0) return;

        let r: BallTrackDetectResult | null = null;
        try {
            r = this.nativeCameraOk ? lib.detect() : this.detectFromTexture(lib);
        } catch (e) {
            if (this.frame % this.logEvery === 0) print("[PROBE ndk] detect ERROR " + e);
            return;
        }
        if (!r) return;
        this.lastResult = r;
        if (r.frame !== false) {
            this.nDetect++;
            this.sumMs += r.ms;
            if (r.found) this.nFound++;
        }

        let world: vec3 | null = null;
        if (r.found && r.r > 0.5) {
            world = this.toWorld(r);
            if (world && this.debugSphere) this.debugSphere.getTransform().setWorldPosition(world);
        }

        if (this.frame % this.logEvery === 0) {
            let status = "";
            if (this.nativeCameraOk) {
                try {
                    const s = lib.cameraStatus();
                    status = " cam{frames:" + s.frames + ",src:" + s.srcW + "x" + s.srcH + ",fmt:" + s.srcFormat +
                        ",convMs:" + s.convMs.toFixed(3) + ",unmapped:" + s.unmappedFrames + ",notif:" + s.lastNotification + "}";
                } catch (e) {
                    status = " cameraStatus ERROR " + e;
                }
            }
            print(
                "[PROBE ndk] detect avgMs=" + (this.nDetect ? this.sumMs / this.nDetect : 0).toFixed(3) +
                    " found " + this.nFound + "/" + this.nDetect +
                    " last={found:" + r.found + ",cx:" + r.cx.toFixed(1) + ",cy:" + r.cy.toFixed(1) + ",r:" + r.r.toFixed(2) +
                    ",rBox:" + r.rBox.toFixed(2) + ",blobs:" + r.blobs + ",mask:" + r.maskCount + ",ms:" + r.ms.toFixed(3) + "}" +
                    (world ? " world=" + world.toString() : "") + status
            );
            this.sumMs = 0;
            this.nDetect = 0;
            this.nFound = 0;
        }
    }

    /**
     * Pinhole: depth = f * D / (2 r). Camera looks along -Z in LS:
     *   x = (cx - cx0) * depth / fx,  y = -(cy - cy0) * depth / fy,  z = -depth
     */
    private toWorld(r: BallTrackDetectResult): vec3 | null {
        const sx = this.procWidth / r.w; // detect() output is already in proc pixels; guard if sizes differ
        const sy = this.procHeight / r.h;
        const u = r.cx * sx;
        const v = r.cy * sy;
        const rad = r.r * sx;
        const depth = (this.fx * this.ballDiameterCm) / (2 * rad);

        if (this.useUnproject && this.deviceCamera && this.cameraObject) {
            try {
                // normalized screen space, origin top-left; result in device reference space (cm)
                const pRef = this.deviceCamera.unproject(new vec2(u / this.procWidth, v / this.procHeight), depth);
                return this.cameraObject.getTransform().getWorldTransform().multiplyPoint(pRef);
            } catch (e) {
                // fall through to manual
            }
        }
        const local = new vec3(((u - this.cx0) * depth) / this.fx, (-(v - this.cy0) * depth) / this.fy, -depth);
        if (!this.cameraObject) return local;
        const t = this.cameraObject.getTransform();
        return t.getWorldPosition().add(t.getWorldRotation().multiplyVec3(local));
    }
}
