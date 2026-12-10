import { parsePly3dgs } from "./SplatPly"

/** Pinhole intrinsics in pixels for an image of width x height. */
export interface CameraIntrinsics { fx: number; fy: number; cx: number; cy: number; width: number; height: number }
export type CameraPose = mat4 | { position: vec3; rotation: quat }

/**
 * SplatPatch: one WorldPatch anchor = a Gaussian-splat "photo in 3D" placed at the camera pose of the capture.
 *
 * Conventions (verified LS 5.25.2):
 *  - SHARP / WorldPatch splats are in the OpenCV camera frame of the photo: +x right, +y down, +z forward, metres,
 *    camera centre at origin. Lens Studio: y up, camera looks down -Z, centimetres.
 *  - So each splat holder is a child of this object with local rotation 180 deg about X and local scale 100 (m -> cm).
 *    This object itself gets the capture camera's world pose => the splat lines up with what the camera saw.
 *  - If the SHARP intrinsics differ from the real camera (SHARP assumes a focal length unless told), the lateral
 *    axes are rescaled by k = (fx_sharp / W_sharp) / (fx_cam / W_cam) so the splat reprojects onto the real image.
 *  - Runtime GaussianSplattingAsset loading does NOT apply the editor importer's flipXY (positions come through raw).
 *
 * Holds two visuals (A/B) so a transition can cross-dissolve between patches. Each visual gets its own clone
 * of the dissolve material (Shader Graph "Gaussian Splatting" mode with params dissolve / spread / brightness).
 * Logs "[SPLAT patch]".
 */
@component
export class SplatPatch extends BaseScriptComponent {
  @input internetModule: InternetModule
  @input remoteMediaModule: RemoteMediaModule
  @input splatMaterial: Material
  @input @allowUndefined cameraObject: SceneObject
  @input @hint("Extra multiplier on SHARP's metric depth (1 = trust SHARP)") metricScale: number = 1.0
  @input @hint("RGB gain in the splat shader (additive display: brighter = more visible)") brightness: number = 1.25
  @input @hint("Dissolve scatter distance in cm") spread: number = 80.0
  @input @hint("Skip the per-frame CPU depth sort (big perf win; slight blending error, mostly invisible on the additive SPECS display)") skipSorting: boolean = false

  private holders: SceneObject[] = []
  private visuals: GaussianSplattingVisual[] = []
  private mats: Material[] = []
  private cache: { [url: string]: GaussianSplattingAsset } = {}
  private pending: { [url: string]: Promise<GaussianSplattingAsset> } = {}
  private centers: { [url: string]: vec3 } = {}
  private slotUrl: string[] = ["", ""]
  private kx = 1
  private ky = 1

  private log(m: string) { print("[SPLAT patch] " + m) }

  onAwake() {
    for (let i = 0; i < 2; i++) {
      const so = global.scene.createSceneObject(i === 0 ? "SplatA" : "SplatB")
      so.setParent(this.sceneObject)
      const v = so.createComponent("Component.GaussianSplattingVisual")
      v.skipSorting = this.skipSorting
      const m = this.splatMaterial.clone()
      v.mainMaterial = m
      ;(m.mainPass as any).brightness = this.brightness
      ;(m.mainPass as any).spread = this.spread
      ;(m.mainPass as any).dissolve = 1.0
      so.enabled = false
      this.holders.push(so); this.visuals.push(v); this.mats.push(m)
    }
    this.applyLocal()
  }

  private applyLocal() {
    const s = 100 * this.metricScale
    for (const h of this.holders) {
      const t = h.getTransform()
      t.setLocalPosition(vec3.zero())
      t.setLocalRotation(quat.angleAxis(Math.PI, vec3.right()))
      t.setLocalScale(new vec3(s * this.kx, s * this.ky, s))
    }
  }

  /**
   * Anchor the patch at the camera pose of the capture.
   * @param cameraWorld world transform of the capture camera (mat4 world-from-camera, LS axes, cm) or {position, rotation}
   * @param cameraIntrinsics intrinsics of the real capture image (optional)
   * @param splatIntrinsics intrinsics SHARP used (from the WorldPatch JSON / ply sidecar) (optional)
   */
  placeAtCapture(cameraWorld: CameraPose, cameraIntrinsics?: CameraIntrinsics, splatIntrinsics?: CameraIntrinsics) {
    let pos: vec3, rot: quat
    if (cameraWorld instanceof mat4) {
      const m = cameraWorld as mat4
      pos = new vec3(m.column3.x, m.column3.y, m.column3.z)
      const fwd = new vec3(m.column2.x, m.column2.y, m.column2.z).normalize()
      const up = new vec3(m.column1.x, m.column1.y, m.column1.z).normalize()
      rot = quat.lookAt(fwd, up)
    } else {
      pos = (cameraWorld as any).position; rot = (cameraWorld as any).rotation
    }
    const t = this.sceneObject.getTransform()
    t.setWorldPosition(pos)
    t.setWorldRotation(rot)
    t.setWorldScale(vec3.one())
    this.kx = 1; this.ky = 1
    if (cameraIntrinsics && splatIntrinsics) {
      this.kx = (splatIntrinsics.fx / splatIntrinsics.width) / (cameraIntrinsics.fx / cameraIntrinsics.width)
      this.ky = (splatIntrinsics.fy / splatIntrinsics.height) / (cameraIntrinsics.fy / cameraIntrinsics.height)
    }
    this.applyLocal()
    this.log(`placeAtCapture pos=${pos} k=(${this.kx.toFixed(3)},${this.ky.toFixed(3)})`)
  }

  /** Demo helper: freeze the current camera pose as the capture pose (t=0 in Preview). */
  freezeCameraNow() {
    const cam = this.cameraObject
    if (!cam) { this.log("no cameraObject"); return }
    const ct = cam.getTransform()
    this.placeAtCapture({ position: ct.getWorldPosition(), rotation: ct.getWorldRotation() })
  }

  /** Download + decode a .ply/.spz (also .gs/.gsaf). Cached. Falls back to TS parse + createFromBuffers for odd plys. */
  load(url: string): Promise<GaussianSplattingAsset> {
    if (this.cache[url]) return Promise.resolve(this.cache[url])
    if (this.pending[url]) return this.pending[url]
    const t0 = Date.now()
    const p = new Promise<GaussianSplattingAsset>((resolve, reject) => {
      const res = this.internetModule.makeResourceFromUrl(url)
      this.remoteMediaModule.loadResourceAsGaussianSplattingAsset(res, (a) => {
        this.done(url, a, t0, "native"); resolve(a)
      }, (err) => {
        this.log(`native load failed (${err}); trying TS parser`)
        if (!/\.ply(\?|$)/i.test(url)) { reject(err); return }
        this.remoteMediaModule.loadResourceAsBytes(this.internetModule.makeResourceFromUrl(url), (bytes) => {
          try {
            const s = parsePly3dgs(bytes)
            const a = GaussianSplattingAsset.createFromBuffers(s.positions, s.scales, s.rotations, s.colors)
            this.done(url, a, t0, "ts-parse"); resolve(a)
          } catch (e) { reject("" + e) }
        }, (e2) => reject(e2))
      })
    })
    this.pending[url] = p
    return p
  }

  private done(url: string, a: GaussianSplattingAsset, t0: number, path: string) {
    this.cache[url] = a
    // centroid (splat-local, metres) for effects; one pass over positions
    const P = a.getSplatPositions(); const n = a.getSplatCount()
    let x = 0, y = 0, z = 0
    const step = Math.max(1, Math.floor(n / 4096))
    let c = 0
    for (let i = 0; i < n; i += step) { x += P[i * 3]; y += P[i * 3 + 1]; z += P[i * 3 + 2]; c++ }
    this.centers[url] = new vec3(x / c, y / c, z / c)
    this.log(`loaded ${url} n=${n} via ${path} in ${Date.now() - t0} ms`)
  }

  /** Register a bundled asset under a URL key (offline fallback / editor-imported patches). */
  registerAsset(url: string, a: GaussianSplattingAsset) {
    this.pending[url] = undefined
    this.done(url, a, Date.now(), "bundled")
  }

  /** Put an already-loaded (or loading) patch into slot 0/1. */
  assign(slot: number, url: string): Promise<void> {
    return this.load(url).then((a) => {
      this.visuals[slot].asset = a
      this.slotUrl[slot] = url
    })
  }

  setVisible(slot: number, on: boolean) { this.holders[slot].enabled = on }
  setDissolve(slot: number, d: number) { (this.mats[slot].mainPass as any).dissolve = d }
  setSpread(slot: number, s: number) { (this.mats[slot].mainPass as any).spread = s }

  /** World-space centre of the splat in a slot (for particle bursts / UI). */
  getCenterWorld(slot: number): vec3 {
    const c = this.centers[this.slotUrl[slot]] || new vec3(0, 0, 3)
    return this.holders[slot].getTransform().getWorldTransform().multiplyPoint(c)
  }
}
