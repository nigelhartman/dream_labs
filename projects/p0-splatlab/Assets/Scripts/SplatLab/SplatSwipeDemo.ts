import { HandInputData } from "InteractionKit.lspkg/Providers/HandInputData/HandInputData"
import { SplatPatch } from "./SplatPatch"
import { SplatBurst } from "./SplatBurst"

/**
 * SplatSwipeDemo: cycle several people's WorldPatches at one location.
 *  - Freezes the camera pose at start (= capture pose), preloads every URL, shows patch 0 (dissolve in).
 *  - Next/prev: horizontal HAND SWIPE (wrist velocity along camera-right, either hand), keyboard Left/Right/Space,
 *    screen tap, or DEMO MODE auto-cycle every `autoCycleSeconds`.
 *  - Transition: outgoing patch dissolves into particles (GPU, shader param) while the incoming one condenses in,
 *    + pooled particle burst + whoosh SFX.
 * Logs "[SPLAT demo]".
 */
@component
export class SplatSwipeDemo extends BaseScriptComponent {
  @input patch: SplatPatch
  @input @allowUndefined burst: SplatBurst
  @input @allowUndefined whoosh: AudioComponent
  @input baseUrl: string = "http://localhost:8765/"
  @input urls: string[] = ["worldpatch/room_jungle_150k.spz", "worldpatch/room_cyberpunk_150k.spz", "splatlab/cafe_splat_150k.spz"]
  @input @allowUndefined @hint("Bundled assets used when the URL at the same index fails (offline demo)") localFallback: GaussianSplattingAsset[]
  @input @hint("Auto-cycle for screen recording") demoMode: boolean = true
  @input autoCycleSeconds: number = 4.0
  @input transitionSeconds: number = 1.3
  @input @hint("cm along camera-right within swipeWindow") swipeDistance: number = 18.0
  @input swipeWindow: number = 0.3
  @input @hint("Frames to wait before freezing the camera pose + loading") startDelayFrames: number = 10
  @input @hint("Pinch right = next, pinch left = previous (mouse click in Interactive Preview)") pinchToAdvance: boolean = true

  private idx = 0
  private cur = 0 // active slot
  private busy = false // loading or transitioning
  private transitioning = false
  private tTrans = 0
  private dir = 1
  private timer = 0
  private started = false
  private hist: { t: number; x: number; y: number; h: string }[] = []
  private cooldown = 0
  private cam: Transform

  private log(m: string) { print("[SPLAT demo] " + m) }

  onAwake() {
    // wait a few frames so DeviceTracking has a real pose before freezing it as the capture pose
    let frames = 0
    const ev = this.createEvent("UpdateEvent")
    ev.bind(() => { if (++frames === this.startDelayFrames) { ev.enabled = false; this.onStart() } })
    this.createEvent("UpdateEvent").bind(() => { try { this.update() } catch (e) { this.log("ERROR update " + e) } })
    const kp = this.createEvent("KeyPressEvent")
    kp.bind((e: KeyPressEvent) => {
      this.log("key " + e.key + (this.busy ? " (busy, ignored)" : ""))
      // NOTE: arrow keys are swallowed by the Interactive Preview camera; Space/Backspace reach the lens.
      if (e.key === Keys.Left || e.key === Keys.Backspace) this.go(-1, "key")
      else if (e.key === Keys.Right || e.key === Keys.Space) this.go(1, "key")
    })
    this.createEvent("TapEvent").bind(() => { this.log("tap"); this.go(1, "tap") })
  }

  private bindPinch() {
    if (!this.pinchToAdvance) return
    try {
      const gm = require("LensStudio:GestureModule") as GestureModule
      gm.getPinchDownEvent(GestureModule.HandType.Left).add(() => { this.log("pinch L"); this.go(-1, "pinch-left") })
      gm.getPinchDownEvent(GestureModule.HandType.Right).add(() => { this.log("pinch R"); this.go(1, "pinch-right") })
    } catch (e) { this.log("GestureModule unavailable: " + e) }
  }

  private onStart() {
    this.bindPinch()
    try {
      this.cam = this.patch.cameraObject ? this.patch.cameraObject.getTransform() : null
      this.patch.freezeCameraNow()
      const t0 = Date.now()
      const full = this.urls.map((u) => this.baseUrl + u)
      // preload all (falling back to bundled assets if the server is unreachable), show first when ready
      const loads = full.map((u, i) => this.patch.load(u).catch((e) => {
        const fb = this.localFallback && this.localFallback[i]
        this.log(`load FAIL ${u} (${e})` + (fb ? " -> using bundled fallback" : ""))
        if (!fb) throw e
        this.patch.registerAsset(u, fb)
        return fb
      }))
      loads[0].then(() => this.patch.assign(0, full[0])).then(() => {
        this.log(`first patch ready in ${Date.now() - t0} ms`)
        this.patch.setVisible(0, true)
        this.patch.setDissolve(0, 1)
        this.cur = 0; this.idx = 0
        this.startTransition(-1, 0, true)
        this.started = true
      }).catch((e) => this.log("first load FAIL " + e))
    } catch (e) { this.log("ERROR start " + e) }
  }

  /** Public: next (+1) / previous (-1). */
  go(dir: number, why: string) {
    if (!this.started || this.busy || this.urls.length < 2) return
    const n = this.urls.length
    const next = (this.idx + dir + n) % n
    const slot = 1 - this.cur
    this.busy = true
    this.patch.assign(slot, this.baseUrl + this.urls[next]).then(() => {
      this.log(`switch ${this.idx} -> ${next} (${why}, dir ${dir})`)
      this.patch.setDissolve(slot, 1)
      this.patch.setVisible(slot, true)
      this.idx = next
      this.startTransition(this.cur, slot, false)
      this.dir = dir
      if (this.burst) {
        const side = this.cam ? this.cam.right.uniformScale(dir) : new vec3(dir, 0, 0)
        this.burst.burst(this.patch.getCenterWorld(this.cur), side)
      }
      if (this.whoosh) { try { this.whoosh.play(1) } catch (e) { this.log("whoosh " + e) } }
    }).catch((e) => { this.busy = false; this.log("switch FAIL " + e) })
  }

  private outSlot = -1
  private inSlot = 0
  private startTransition(outSlot: number, inSlot: number, first: boolean) {
    this.outSlot = outSlot; this.inSlot = inSlot
    this.tTrans = 0; this.busy = true; this.transitioning = true; this.timer = 0
    if (first) this.outSlot = -1
  }

  private fpsT = 0
  private fpsN = 0
  private fpsMax = 0
  private update() {
    const dt = getDeltaTime()
    this.fpsT += dt; this.fpsN++; if (dt > this.fpsMax) this.fpsMax = dt
    if (this.fpsT >= 3) {
      this.log(`perf: avg ${(1000 * this.fpsT / this.fpsN).toFixed(1)} ms/frame (${(this.fpsN / this.fpsT).toFixed(0)} fps), worst ${(this.fpsMax * 1000).toFixed(0)} ms`)
      this.fpsT = 0; this.fpsN = 0; this.fpsMax = 0
    }
    if (this.transitioning) {
      this.tTrans += dt
      const T = this.transitionSeconds
      const k = Math.min(1, this.tTrans / T)
      const ease = (x: number) => x * x * (3 - 2 * x)
      if (this.outSlot >= 0) this.patch.setDissolve(this.outSlot, ease(Math.min(1, k / 0.6)))
      this.patch.setDissolve(this.inSlot, 1 - ease(Math.max(0, (k - 0.3) / 0.7)))
      if (k >= 1) {
        if (this.outSlot >= 0) this.patch.setVisible(this.outSlot, false)
        this.cur = this.inSlot
        this.transitioning = false
        this.busy = false
        this.timer = 0
      }
    }
    if (!this.started) return
    this.cooldown -= dt
    this.detectSwipe()
    if (this.demoMode && !this.busy) {
      this.timer += dt
      if (this.timer >= this.autoCycleSeconds) { this.timer = 0; this.go(1, "demo") }
    }
  }

  private detectSwipe() {
    if (!this.cam) return
    const now = getTime()
    const right = this.cam.right, up = this.cam.up
    let hid: HandInputData
    try { hid = HandInputData.getInstance() } catch (e) { return }
    for (const h of ["left", "right"]) {
      const hand = hid.getHand(h as any)
      if (!hand || !hand.isTracked()) continue
      const p = hand.wrist.position
      this.hist.push({ t: now, x: p.dot(right), y: p.dot(up), h })
    }
    while (this.hist.length && now - this.hist[0].t > this.swipeWindow) this.hist.shift()
    if (this.cooldown > 0 || this.busy) return
    for (const h of ["left", "right"]) {
      let first = null, last = null
      for (const s of this.hist) if (s.h === h) { if (!first) first = s; last = s }
      if (!first || last === first) continue
      const dx = last.x - first.x, dy = last.y - first.y
      if (Math.abs(dx) > this.swipeDistance && Math.abs(dx) > 2 * Math.abs(dy)) {
        this.cooldown = 1.0
        this.hist = []
        this.go(dx > 0 ? 1 : -1, "swipe-" + h)
        return
      }
    }
  }
}
