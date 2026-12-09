/**
 * SpecsNDK native bridge for libBallTrackModule.so — types + field decorator + `load` for BallTrackController.
 * When you add native exports, extend BallTrackNativeExports (and call sites) alongside the C++ module.
 */

/** Result of a detection, in pixels of the processed (downscaled) image w x h. */
export type BallTrackDetectResult = {
    found: boolean;
    cx: number;
    cy: number;
    /** radius from blob area: sqrt(A/pi) */
    r: number;
    /** radius from bbox: (bw+bh)/4 */
    rBox: number;
    area: number;
    maskCount: number;
    blobs: number;
    w: number;
    h: number;
    /** threshold + labelling time */
    ms: number;
    /** detect(): false until the first camera frame arrived */
    frame?: boolean;
    /** detect(): true if this frame was not returned by a previous detect() */
    fresh?: boolean;
    frameId?: number;
    /** camera thread YUV->RGB downscale time for this frame */
    convMs?: number;
    srcW?: number;
    srcH?: number;
    tsMs?: number;
};

export type BallTrackSelfTestResult = {
    pass: boolean;
    passRgb: boolean;
    passYuv: boolean;
    expected: { cx: number; cy: number; r: number; w: number; h: number };
    /** full-res 320x240 RGB detection */
    rgb: BallTrackDetectResult;
    /** NV12 -> 160x120 RGB -> detection (expected 50, 30, r10) */
    yuv160: BallTrackDetectResult;
    synthMs: number;
    yuvConvMs: number;
    detectAvgMs: number;
};

export type BallTrackStartCameraOptions = {
    /** processed (downscaled) width, default 160 */
    width?: number;
    /** processed height, default 120 */
    height?: number;
    /** minimum camera fps requested, default 30 */
    minFps?: number;
    /** preferred native stream width, default 640 */
    preferWidth?: number;
    /** SpecsCamera_Location_t bits to prefer: 4 LEFT, 8 RIGHT (0 = first world-facing colour camera) */
    locationMask?: number;
};

export type BallTrackStartCameraResult = {
    ok: boolean;
    /** failing step name when ok=false, e.g. "SpecsCameraClient_create" */
    step?: string;
    /** SpecsCamera_Result_t: 0 ok, 1 generic, 2 invalid arg, 3 service connection failed, 4 permission denied */
    result?: number;
    camera?: string;
    streamId?: number;
    procW?: number;
    procH?: number;
    /** all advertised stream descriptions (debug) */
    streams?: string;
    /** all cameras (debug) */
    cameras?: string;
    alreadyRunning?: boolean;
};

export type BallTrackCameraStatus = {
    streaming: boolean;
    camera: string;
    frames: number;
    unmappedFrames: number;
    unsupportedFrames: number;
    srcW: number;
    srcH: number;
    /** 0 YUV_420_888, 1 Y8, 2 JPEG, -1 none yet */
    srcFormat: number;
    convMs: number;
    lastNotification: number;
    notifications: number;
};

/** Shape of JS values exported from the CoreJs native module (see assignNativeFunctions in C++). */
export type BallTrackNativeExports = {
    ping: () => number;
    version: () => { version: string; simulator: boolean };
    /** HSV threshold: hue in degrees (hMin > hMax wraps through 0), s/v in 0..1; optional minArea px */
    setColor: (hMin: number, hMax: number, sMin: number, vMin: number, minArea?: number) => boolean;
    selfTest: () => BallTrackSelfTestResult;
    startCamera: (opts?: BallTrackStartCameraOptions) => BallTrackStartCameraResult;
    stopCamera: () => boolean;
    cameraStatus: () => BallTrackCameraStatus;
    /** detect on the latest camera frame (processed size from startCamera opts) */
    detect: () => BallTrackDetectResult;
    /** detect on RGBA pixels from TS (e.g. ProceduralTextureProvider.getPixels); pass Uint8Array.buffer */
    detectRGBA: (buffer: ArrayBuffer, width: number, height: number, procW?: number, procH?: number) => BallTrackDetectResult;
    /** always available=false in NDK 1.3.0: use DeviceCamera intrinsics from the Lens API */
    getIntrinsics: () => { available: boolean; reason: string; srcW: number; srcH: number; procW: number; procH: number };
};

/** Marks which field receives native exports (one decorated field per instance). */
const BallTrackNativeFieldKey = Symbol.for("specsndk.clad.BallTrackModule.nativeField");

/**
 * Loads **`../NativeModules/libBallTrackModule.so`**, assigns exports to the **`@BallTrackNativeModule()`** field,
 * then calls **`onLoaded.call(self, exports)`**.
 */
async function loadBallTrackNativeModule(
    self: BaseScriptComponent,
    onLoaded: (this: BaseScriptComponent, lib: BallTrackNativeExports) => void
): Promise<BallTrackNativeExports | null> {
    const inst = self as any;
    const propKey = inst[BallTrackNativeFieldKey] as string | symbol | undefined;
    if (propKey == null) {
        print(
            "BallTrackNativeModule.load: decorate a field with @" +
                "BallTrackNativeModule() before calling load()."
        );
        return null;
    }

    try {
        const asset = (await requireAsset("../NativeModules/libBallTrackModule.so")) as any;
        const exports = (await asset.load()) as BallTrackNativeExports;
        inst[propKey] = exports;
        onLoaded.call(self, exports);
        return exports;
    } catch (err) {
        print("BallTrackNativeModule: failed to load libBallTrackModule.so: " + err);
        inst[propKey] = null;
        return null;
    }
}

type BallTrackNativeModuleApi = (() => (_target: undefined, context: ClassFieldDecoratorContext) => void) & {
    load: typeof loadBallTrackNativeModule;
};

/**
 * **`@BallTrackNativeModule()`** — field decorator only: initializes the field to **`null`**
 * and records where **`load`** assigns exports. It does **not** load the `.so`.
 *
 * **`BallTrackNativeModule.load(this, onLoaded)`** — loads the library, assigns the field, then
 * **`onLoaded.call(this, exports)`** (use **`this.onNativeLibraryLoaded`** or any **`(lib) => { … }`**).
 */
export const BallTrackNativeModule: BallTrackNativeModuleApi = Object.assign(
    function BallTrackNativeModule(): (
        _target: undefined,
        context: ClassFieldDecoratorContext
    ) => void {
        return function (_target: undefined, context: ClassFieldDecoratorContext) {
            const propertyKey = context.name;

            context.addInitializer(function (this: BaseScriptComponent) {
                const inst = this as any;
                inst[propertyKey] = null;
                if (inst[BallTrackNativeFieldKey] != null && inst[BallTrackNativeFieldKey] !== propertyKey) {
                    print(
                        "BallTrackNativeModule: only one @BallTrackNativeModule() field is supported per instance."
                    );
                }
                inst[BallTrackNativeFieldKey] = propertyKey;
            });
        };
    },
    { load: loadBallTrackNativeModule }
) as BallTrackNativeModuleApi;
