// WorldPatch splat patches: downloads a .spz at runtime and anchors it at the captured camera pose.
// SHARP output is in the OpenCV camera frame (x right, y down, z forward, metres), so the splat sits
// under a holder at the capture pose with local rotation 180° about X and scale 100 (m -> cm).
// Reveal = "bloom" from the patch's depth centre + glow burst + chime. Keeps at most `maxPatches`.

import {WPStyle} from "./WPStyle"
import {PreviewMouse} from "./WPMouse"
import {GpuParticles} from "./WPGpuParticles"
import {getQuadMesh} from "./WPSpriteKit"
const PORTAL_RING_MAT: Material = requireAsset("../WorldPatch/Materials/WP_Portal.mat") as Material
const PARTICLES_MAT: Material = requireAsset("../WorldPatch/Materials/WP_Particles.mat") as Material
import {HandInputData} from "InteractionKit.lspkg/Providers/HandInputData/HandInputData"
import {Sprite, SpriteTextures} from "./WPSpriteKit"

const SPLAT_MAT: Material = requireAsset("../WorldPatch/Materials/WP_Splat.mat") as Material
const REVEAL_SFX: AudioTrackAsset = requireAsset("../GeneratedSFX/wp_reveal.wav") as AudioTrackAsset

const REVEAL_S = 1.8
const REMOVE_S = 0.5

export interface CapturePose {
  position: vec3
  rotation: quat
}

export interface Patch {
  holder: SceneObject
  pivot: SceneObject
  splatObj: SceneObject
  vis: number // 0..1 visibility (portal distance fade): splats fade out at real size (material opacity)
  mat: Material // own material clone, so each dream fades independently
  appliedVis: number
  burst: Sprite
  t0: number
  removing: boolean
  removeT0: number
  depthCm: number
  settled: boolean
  fadeIn: number // 1 = fading in after the tile assembly
  slide: number // swipe transition: -1/+1 = side it slides in from / out to (0 = none)
  // ---- GPU splat FX (Gaussian Splatting.graphShader): reveal wavefront, fingertip push, gather into the orb
  fxT0: number // reveal start (-1 = no GPU reveal running)
  fxOrigin: vec3
  gatherT0: number // -1 = not gathering
  gatherS: number
  gatherDone: () => void
  mini: Mini // saved-dream diorama animation (null = life-size)
}

interface Mini {
  t0: number
  secs: number
  c0: vec3 // dream centre at start (world)
  h0: vec3 // holder position at start
  r0: quat
  target: vec3 // diorama centre (world)
  scale: number // final scale (0.12 = a 4 m dream becomes ~48 cm)
  base: SceneObject // glowing ring pedestal
  ringMat: Material // procedural ink ring (WP_Portal shader), show = (alpha, flash, draw-in, seed)
  ringShow: vec4
  glints: GpuParticles
  shimmered: boolean
  drop: number // pedestal sits this far below the diorama centre
}

const FX_REVEAL_S = 4.0 // GPU reveal: slow square front from the middle of the dream out to its edges
const HAND_ON_S = 0.25 // fingertip influence fades in/out (tracking flicker never pops the splats)

const FADE_IN_S = 0.45 // instant (tile-assembled) dreams fade in under the shrinking tiles
const SLIDE_IN_S = 0.55
const SLIDE_OUT_S = 0.4
const SLIDE_IN_DELAY_S = 0.25 // 12-11 perf: incoming dream starts when the outgoing one is mostly gone (2 splats ~ 2x frame time)
const SLIDE_FRAC = 0.55 // slide distance = this * patch depth (sideways, in the capture view)

const UP = vec3.up()

@component

export class WPSplatPatches extends BaseScriptComponent {
  @input
  @hint("Maximum number of patches kept in the world (oldest removed first)")
  maxPatches: number = 1

  private remoteMedia: RemoteMediaModule = require("LensStudio:RemoteMediaModule")
  private patches: Patch[] = []
  private audio: AudioComponent
  private tmpScale = new vec3(1, 1, 1)
  private tmpPos = new vec3(0, 0, 0)
  private counter = 0
  private hands = [HandInputData.getInstance().getHand("right"), HandInputData.getInstance().getHand("left")]
  private handW = [0, 0]
  private vel = new vec3(0, 0, 0) // hand-0 velocity, cm/s (shader param orbPos)
  private handV = [new vec4(0, 0, 0, 0), new vec4(0, 0, 0, 0)]
  private fxWarned = false
  private dbgT = 0
  /** Editor tests: fake fingertips (world cm, w = strength) instead of tracked hands. */
  debugHands: vec4[] = null
  /** Editor tests: freeze gather progress (0..1); -1 = normal. */
  holdGather = -1

  onAwake(): void {
    this.audio = this.sceneObject.createComponent("Component.AudioComponent") as AudioComponent
    this.audio.audioTrack = REVEAL_SFX
    this.audio.volume = 0.8
    this.createEvent("UpdateEvent").bind(() => this.onUpdate())
  }

  get count(): number {
    let n = 0
    for (const p of this.patches) if (!p.removing) n++
    return n
  }

  /** Decodes .spz/.ply bytes into a GaussianSplattingAsset. Resolves with the asset and the elapsed ms. */
  decodeSplat(bytes: Uint8Array, timeoutS: number = 30): Promise<{asset: GaussianSplattingAsset; ms: number}> {
    const t0 = getTime()
    return new Promise((resolve, reject) => {
      let done = false
      const to = this.createEvent("DelayedCallbackEvent") as DelayedCallbackEvent
      to.bind(() => {
        if (done) return
        done = true
        reject(new Error("Splat decode timed out after " + timeoutS + " s"))
      })
      to.reset(timeoutS)
      const finish = () => {
        done = true
        this.removeEvent(to)
      }
      try {
        const res = DynamicResource.createWithBuffer(bytes)
        this.remoteMedia.loadResourceAsGaussianSplattingAsset(
          res,
          (asset) => {
            if (done) return
            finish()
            resolve({asset, ms: (getTime() - t0) * 1000})
          },
          (err) => {
            if (done) return
            finish()
            reject(new Error("Splat decode failed: " + err))
          }
        )
      } catch (e) {
        finish()
        reject(new Error("Splat decode threw: " + e))
      }
    })
  }

  /**
   * Places a loaded splat at the capture pose.
   * @param kx,ky lateral rescale = (fx_splat/W_splat)/(fx_cam/W_cam); 1 when the server used our focal length.
   * @param depthCm approximate depth of the patch centre in front of the camera (reveal pivot).
   */
  addPatch(asset: GaussianSplattingAsset, pose: CapturePose, kx: number, ky: number, depthCm: number, instant: boolean = false, chime: boolean = true, slideFrom: number = 0): Patch {
    const id = ++this.counter
    const holder = global.scene.createSceneObject("Patch" + id)
    holder.setParent(this.sceneObject)
    const ht = holder.getTransform()
    ht.setWorldPosition(pose.position)
    ht.setWorldRotation(pose.rotation)
    ht.setWorldScale(vec3.one())

    const pivot = global.scene.createSceneObject("Bloom")
    pivot.setParent(holder)
    pivot.getTransform().setLocalPosition(new vec3(0, 0, -depthCm))
    pivot.getTransform().setLocalScale(new vec3(0.001, 0.001, 0.001))

    const splatObj = global.scene.createSceneObject("Splat")
    splatObj.setParent(pivot)
    const st = splatObj.getTransform()
    st.setLocalPosition(new vec3(0, 0, depthCm))
    st.setLocalRotation(quat.fromEulerAngles(Math.PI, 0, 0))
    st.setLocalScale(new vec3(100 * kx, 100 * ky, 100))
    const vis = splatObj.createComponent("Component.GaussianSplattingVisual") as GaussianSplattingVisual
    const mat = SPLAT_MAT.clone()
    vis.mainMaterial = mat
    vis.asset = asset

    // Glow burst at the bloom centre (faces back toward the capture camera).
    const burst = new Sprite(holder, "Burst", SpriteTextures.glow, 1, new vec4(0.85, 0.75, 1.0, 0), 0)
    burst.so.getTransform().setLocalPosition(new vec3(0, 0, -depthCm))

    const patch: Patch = {
      holder, pivot, splatObj, mat, vis: 1, appliedVis: 1, burst, t0: getTime(), removing: false, removeT0: 0, depthCm, settled: false, slide: 0, fadeIn: 0,
      fxT0: -1, fxOrigin: pose.position, gatherT0: -1, gatherS: 1, gatherDone: null, mini: null
    }
    this.setFx(patch, "reveal", 1)
    this.setFx(patch, "gather", 0)
    if (instant) {
      // the dream FX tiles already assembled it: appear at full size, no bloom
      pivot.getTransform().setLocalScale(vec3.one())
      burst.so.enabled = false
      patch.settled = true
      patch.appliedVis = -1
      patch.fadeIn = 1 // 12-11 polish: short fade-in while the tiles shrink away (no one-frame pop)
      this.setOpacity(patch, 0)
      this.startReveal(patch, burst.so.getTransform().getWorldPosition()) // square front from the middle of the dream wall out
    }
    if (!instant && slideFrom === 0) {
      // 12-11: no seed bloom; the wall appears SuperSplat-style (square front from its middle, see startReveal)
      pivot.getTransform().setLocalScale(vec3.one())
      patch.settled = true
      patch.appliedVis = -1
      this.startReveal(patch, burst.so.getTransform().getWorldPosition())
    }
    if (slideFrom !== 0) {
      // swipe: full size right away, slides in sideways while fading in (no bloom, no burst)
      pivot.getTransform().setLocalScale(vec3.one())
      burst.so.enabled = false
      patch.slide = slideFrom > 0 ? 1 : -1
      patch.settled = false
      patch.t0 = getTime() + SLIDE_IN_DELAY_S
      splatObj.enabled = false
      this.setOpacity(patch, 0)
    }
    this.patches.push(patch)
    if (chime) this.audio.play(1)
    return patch
  }

  /**
   * A second splat of the same dream, exactly on top of the original (same world pose). Used for the saved diorama:
   * the copy lifts off and flies into the miniature while the life-size dream stays put on its real-world spot.
   */
  copyPatch(p: Patch): Patch {
    const src = p.splatObj.getComponent("Component.GaussianSplattingVisual") as GaussianSplattingVisual
    const holder = global.scene.createSceneObject("PatchCopy" + ++this.counter)
    holder.setParent(this.sceneObject)
    const ht = holder.getTransform()
    const sh = p.holder.getTransform()
    ht.setWorldPosition(sh.getWorldPosition())
    ht.setWorldRotation(sh.getWorldRotation())
    ht.setWorldScale(sh.getWorldScale())
    const pivot = global.scene.createSceneObject("Bloom")
    pivot.setParent(holder)
    const pt = pivot.getTransform()
    const spt = p.pivot.getTransform()
    pt.setLocalPosition(spt.getLocalPosition())
    pt.setLocalScale(spt.getLocalScale())
    const splatObj = global.scene.createSceneObject("Splat")
    splatObj.setParent(pivot)
    const st = splatObj.getTransform()
    const sst = p.splatObj.getTransform()
    st.setLocalPosition(sst.getLocalPosition())
    st.setLocalRotation(sst.getLocalRotation())
    st.setLocalScale(sst.getLocalScale())
    const vis = splatObj.createComponent("Component.GaussianSplattingVisual") as GaussianSplattingVisual
    const mat = SPLAT_MAT.clone()
    vis.mainMaterial = mat
    vis.asset = src.asset
    const burst = new Sprite(holder, "Burst", SpriteTextures.glow, 1, new vec4(0.85, 0.75, 1.0, 0), 0)
    burst.so.enabled = false
    const c: Patch = {
      holder, pivot, splatObj, mat, vis: 1, appliedVis: -1, burst, t0: getTime(), removing: false, removeT0: 0, depthCm: p.depthCm, settled: true, slide: 0, fadeIn: 0,
      fxT0: -1, fxOrigin: p.fxOrigin, gatherT0: -1, gatherS: 1, gatherDone: null, mini: null
    }
    this.setFx(c, "reveal", 1)
    this.setFx(c, "gather", 0)
    this.patches.push(c)
    return c
  }

  /** GPU materialise: splats rise into place behind a glowing wavefront that grows from `origin`. */
  startReveal(p: Patch, origin: vec3): void {
    try {
      // middle of the dream = centre of the splat's real bounds (when the renderer already knows them)
      const gv = p.splatObj.getComponent("Component.GaussianSplattingVisual") as GaussianSplattingVisual
      const mn = gv.worldAabbMin()
      const mx = gv.worldAabbMax()
      const sz = mx.sub(mn).length
      if (sz > 1 && sz < 5000) origin = mn.add(mx).uniformScale(0.5)
    } catch (e) {
      // keep the given origin
    }
    p.fxT0 = getTime()
    p.fxOrigin = origin
    this.setFx(p, "revealOrigin", origin)
    this.setFx(p, "reveal", 0)
  }

  /** Save: every splat spirals into `orb` (world cm) and becomes light. Resolves when done; the patch is then hidden. */
  gather(p: Patch, orb: vec3, seconds: number = 2.2): Promise<void> {
    return new Promise((resolve) => {
      if (!p || p.removing) return resolve()
      this.setFx(p, "orbPos", orb)
      p.gatherT0 = getTime()
      p.gatherS = seconds
      p.gatherDone = resolve
    })
  }

  /**
   * "Save your dream": the life-size dream shrinks and arcs into a tabletop diorama at `target` (world cm),
   * on a glowing ring pedestal, then turns slowly like the intro's dream island. Transform-only (the splat
   * renderer scales the Gaussians itself), so it stays crisp and costs nothing extra on the GPU.
   */
  miniature(p: Patch, target: vec3, scale: number = 0.12, seconds: number = 2.4): Promise<void> {
    return new Promise((resolve) => {
      if (!p || p.removing) return resolve()
      const ht = p.holder.getTransform()
      const base = global.scene.createSceneObject("DioramaBase")
      base.setParent(this.sceneObject)
      base.getTransform().setWorldRotation(quat.fromEulerAngles(-Math.PI / 2, 0, 0)) // flat, facing up
      const rq = global.scene.createSceneObject("DioramaRing")
      rq.setParent(base)
      rq.getTransform().setLocalScale(new vec3(60, 60, 1))
      const rv = rq.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
      rv.mesh = getQuadMesh()
      const ringMat = PORTAL_RING_MAT.clone()
      const ringShow = new vec4(0, 0, 0, 4.2)
      ringMat.mainPass.show = ringShow
      ringMat.mainPass.live = 0.6
      rv.mainMaterial = ringMat
      rv.setRenderOrder(30)
      const gl = global.scene.createSceneObject("DioramaGlints")
      gl.setParent(base)
      gl.getTransform().setLocalRotation(quat.fromEulerAngles(Math.PI / 2, 0, 0)) // base lies flat: upright child
      const glints = new GpuParticles(gl, "DioramaGlints", PARTICLES_MAT, 16, 0, 40, 31)
      // centre + size from the splat's real world bounds (the reveal pivot is only a depth guess), ~40 cm wide
      let c0 = p.pivot.getTransform().getWorldPosition()
      let drop = scale * 160
      try {
        const gv = p.splatObj.getComponent("Component.GaussianSplattingVisual") as GaussianSplattingVisual
        const mn = gv.worldAabbMin()
        const mx = gv.worldAabbMax()
        const sz = mx.sub(mn)
        if (sz.length > 1 && sz.length < 5000) {
          c0 = mn.add(mx).uniformScale(0.5)
          // fit the real bounds (a demo room splat is ~7 m wide) to a ~55 cm tabletop diorama
          scale = Math.max(0.03, Math.min(0.25, 55 / Math.max(sz.x, sz.z, sz.y * 1.2)))
          drop = (sz.y * scale) / 2 + 2
          print("[WP] diorama bounds " + sz.x.toFixed(0) + "x" + sz.y.toFixed(0) + "x" + sz.z.toFixed(0) + " cm -> scale " + scale.toFixed(3))
        }
      } catch (e) {
        print("[WP] diorama bounds unavailable, using pivot: " + e)
      }
      p.mini = {
        t0: getTime(), secs: seconds, c0, h0: ht.getWorldPosition(), r0: ht.getWorldRotation(),
        target, scale, base, ringMat, ringShow, glints, shimmered: false, drop
      }
      p.vis = 1
      p.appliedVis = -1
      this.setOpacity(p, 1)
      p.splatObj.enabled = true
      this.miniDone = resolve
    })
  }

  private miniDone: () => void = null

  private mA = new vec3(0, 0, 0) // updateMini scratch (no per-frame allocations)
  private mB = new vec3(0, 0, 0)

  private updateMini(p: Patch, now: number): void {
    const m = p.mini
    const k = Math.min(1, (now - m.t0) / m.secs)
    const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2 // easeInOutCubic
    const s = 1 + (m.scale - 1) * e
    this.setFx(p, "gather", k < 1 ? Math.sin(Math.PI * Math.min(1, k * 1.15)) : 0) // particle flight, back to 0 on landing
    // centre arcs up a little on the way so it reads as "lifted out of the room"
    const c = this.mA
    c.x = m.c0.x + (m.target.x - m.c0.x) * e
    c.y = m.c0.y + (m.target.y - m.c0.y) * e + Math.sin(Math.PI * e) * 25
    c.z = m.c0.z + (m.target.z - m.c0.z) * e
    const yaw = Math.max(0, now - m.t0 - m.secs) * 0.35 // no turn while it hovers over; turns slowly once it is a diorama
    const R = quat.angleAxis(yaw, UP)
    const off = R.multiplyVec3(m.h0.sub(m.c0)).uniformScale(s)
    const ht = p.holder.getTransform()
    ht.setWorldPosition(c.add(off))
    ht.setWorldRotation(R.multiply(m.r0))
    this.mB.x = s
    this.mB.y = s
    this.mB.z = s
    ht.setWorldScale(this.mB)
    // pedestal fades in under the diorama, breathes softly
    const bt = m.base.getTransform()
    this.mB.x = m.target.x
    this.mB.y = m.target.y - m.drop
    this.mB.z = m.target.z
    bt.setWorldPosition(this.mB)
    const a = Math.max(0, Math.min(1, (k - 0.55) / 0.45))
    const breathe = 0.85 + 0.15 * Math.sin(now * 2.2)
    m.ringShow.x = 0.9 * a * breathe
    m.ringShow.z = a // ink stroke draws itself around as the pedestal appears
    m.ringShow.y = k >= 1 ? Math.max(0, 1 - (now - m.t0 - m.secs) * 2) : 0 // flash on landing
    m.ringShow.w = WPStyle.comic ? 4.2 : -4.2 // shader: w < 0 = classic glow ring
    m.ringMat.mainPass.show = m.ringShow
    m.glints.set(0.8 * a, 22, 30, 6.6)
    if (k >= 1 && !m.shimmered) {
      m.shimmered = true
      this.startReveal(p, m.target) // a glowing wave sweeps over the finished miniature
      const done = this.miniDone
      this.miniDone = null
      if (done) done()
    }
  }

  /** Moves the gather target while gathering (the orb floats). */
  setOrb(p: Patch, orb: vec3): void {
    if (p && p.gatherT0 >= 0) this.setFx(p, "orbPos", orb)
  }

  private setFx(p: Patch, name: string, v: any): void {
    if (name === "gather" && !WPStyle.comic) v = -v // shader: negative = classic sparkle burst, positive = leaf swirl
    try {
      ;(p.mat.mainPass as any)[name] = v
    } catch (e) {
      if (!this.fxWarned) print("[WP] splat FX param '" + name + "' not settable (old shader?): " + e)
      this.fxWarned = true
    }
  }

  /** Per frame, cheap: reveal/gather progress + 2 fingertip uniforms on the one visible dream. */
  private updateFx(now: number, dt: number): void {
    let active: Patch = null
    for (const p of this.patches) {
      if (p.fxT0 >= 0) {
        const k = Math.min(1, (now - p.fxT0) / FX_REVEAL_S)
        this.setFx(p, "reveal", k)
        if (k >= 1) p.fxT0 = -1
      }
      if (p.gatherT0 >= 0) {
        const k = this.holdGather >= 0 ? this.holdGather : Math.min(1, (now - p.gatherT0) / p.gatherS)
        this.setFx(p, "gather", k * k * (3 - 2 * k))
        if (k >= 1) {
          p.gatherT0 = -1
          p.splatObj.enabled = false
          const done = p.gatherDone
          p.gatherDone = null
          if (done) done()
        }
      }
      if (!p.removing && p.vis > 0.01 && p.splatObj.enabled && (!active || p.vis > active.vis)) active = p
    }
    if (!active) return
    for (let i = 0; i < 2; i++) {
      const h = this.hands[i]
      let on = false
      let pos: vec3 = null
      if (this.debugHands && this.debugHands[i]) {
        const d = this.debugHands[i]
        on = d.w > 0
        pos = new vec3(d.x, d.y, d.z)
      } else if (h && h.isTracked()) {
        on = true
        pos = h.indexTip.position
      } else if (i === 0) {
        // Preview: the mouse cursor is the fingertip (hover = rainbow, hold the button = stronger push)
        const m = PreviewMouse.peek()
        const mp = m ? m.point(m.down ? 55 : 40) : null
        if (mp) {
          on = true
          pos = mp
        }
      }
      this.handW[i] = Math.max(0, Math.min(1, this.handW[i] + (on ? dt : -dt) / HAND_ON_S))
      const v = this.handV[i]
      if (pos) {
        if (i === 0 && dt > 0 && v.w > 0.5) {
          // hand velocity (smoothed, clamped): the shader drags nearby splats along with the motion
          const k = Math.min(1, dt * 10)
          const vx = (pos.x - v.x) / dt
          const vy = (pos.y - v.y) / dt
          const vz = (pos.z - v.z) / dt
          this.vel.x += (vx - this.vel.x) * k
          this.vel.y += (vy - this.vel.y) * k
          this.vel.z += (vz - this.vel.z) * k
          const len = this.vel.length
          if (len > 220) this.vel = this.vel.uniformScale(220 / len)
        }
        v.x = pos.x
        v.y = pos.y
        v.z = pos.z
      }
      if (i === 0 && (!pos || v.w <= 0.5)) this.vel = this.vel.uniformScale(Math.max(0, 1 - dt * 6))
      v.w = this.handW[i]
      this.setFx(active, i === 0 ? "hand0" : "hand1", v)
      if (i === 0 && active.gatherT0 < 0) this.setFx(active, "orbPos", this.vel)
    }
  }

  /** Shrinks the patch away and destroys it. */
  removePatch(p: Patch, slideTo: number = 0): void {
    if (p && !p.removing) {
      p.slide = slideTo > 0 ? 1 : slideTo < 0 ? -1 : 0
      this.beginRemove(p)
    }
  }

  /** 0..1 visibility (applied smoothly by the caller; here only scale + enable). */
  setVisibility(p: Patch, v: number): void {
    if (p) p.vis = Math.max(0, Math.min(1, v))
  }

  clearAll(): number {
    let n = 0
    for (const p of this.patches) {
      if (!p.removing) {
        this.beginRemove(p)
        n++
      }
    }
    return n
  }

  private opacityWarned = false

  private setOpacity(p: Patch, a: number): void {
    try {
      p.mat.mainPass.opacity = Math.max(0, Math.min(1, a))
    } catch (e) {
      if (!this.opacityWarned) print("[WP] splat opacity not settable: " + e)
      this.opacityWarned = true
    }
  }

  private beginRemove(p: Patch): void {
    if (p.mini) {
      p.mini.base.destroy()
      p.mini = null
    }
    p.removing = true
    p.removeT0 = getTime()
  }

  private onUpdate(): void {
    if (this.patches.length === 0) return
    const now = getTime()
    this.updateFx(now, getDeltaTime())
    for (const p of this.patches) if (p.mini && !p.removing) this.updateMini(p, now)
    for (let i = this.patches.length - 1; i >= 0; i--) {
      const p = this.patches[i]
      let s: number
      if (p.slide !== 0) {
        // swipe transition: sideways slide + fade (two splats render together for ~0.5 s)
        const out = p.removing
        if (!out && now < p.t0) continue // waiting for the outgoing dream to clear
        if (!out && !p.splatObj.enabled) p.splatObj.enabled = true
        const k = Math.min(1, (now - (out ? p.removeT0 : p.t0)) / (out ? SLIDE_OUT_S : SLIDE_IN_S))
        const e = out ? k * k : 1 - Math.pow(1 - k, 3)
        const off = p.slide * p.depthCm * SLIDE_FRAC * (out ? e : 1 - e)
        this.tmpPos.x = off
        this.tmpPos.y = 0
        this.tmpPos.z = -p.depthCm
        p.pivot.getTransform().setLocalPosition(this.tmpPos)
        this.setOpacity(p, (out ? (1 - k) * (1 - k) : e) * p.vis)
        if (k >= 1) {
          if (out) {
            p.holder.destroy()
            this.patches.splice(i, 1)
          } else {
            p.slide = 0
            p.settled = true
            p.appliedVis = -1 // re-apply the distance fade next frame
          }
        }
        continue
      }
      if (p.removing) {
        const k = Math.min(1, (now - p.removeT0) / REMOVE_S)
        s = 1 - 0.15 * k * k // keep (almost) real size; the fade does the work
        this.setOpacity(p, (1 - k) * (1 - k) * p.vis)
        if (k >= 1) {
          p.holder.destroy()
          this.patches.splice(i, 1)
          continue
        }
      } else {
        if (p.settled) {
          if (p.fadeIn > 0) {
            const f = Math.min(1, (now - p.t0) / FADE_IN_S)
            const sv = p.vis * p.vis * (3 - 2 * p.vis)
            this.setOpacity(p, sv * f * f * (3 - 2 * f))
            p.splatObj.enabled = p.vis > 0.01
            if (f >= 1) {
              p.fadeIn = 0
              p.appliedVis = -1
            }
            continue
          }
          if (Math.abs(p.vis - p.appliedVis) < 0.002) continue
          p.appliedVis = p.vis
          p.splatObj.enabled = p.vis > 0.01 // fully faded: stop rendering/sorting it
          this.setOpacity(p, p.vis * p.vis * (3 - 2 * p.vis)) // smoothstep: soft start and end
          continue
        }
        const k = Math.min(1, (now - p.t0) / REVEAL_S)
        // easeOutBack-ish bloom from a seed at the patch centre
        const c1 = 1.4
        const c3 = c1 + 1
        s = Math.max(0.001, 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2))
        this.setOpacity(p, p.vis)
        // burst: grows to ~patch size, fades out
        const b = Math.min(1, (now - p.t0) / 1.2)
        if (b < 1) {
          const size = p.depthCm * (0.2 + 1.4 * b)
          this.tmpScale.x = size
          this.tmpScale.y = size
          this.tmpScale.z = 1
          p.burst.so.getTransform().setLocalScale(this.tmpScale)
          p.burst.setAlpha(0.9 * (1 - b) * (1 - b))
        } else if (p.burst.so.enabled) {
          p.burst.so.enabled = false
        }
        if (k >= 1 && !p.burst.so.enabled) {
          // settled: exact final scale once, then skip further work
          p.pivot.getTransform().setLocalScale(vec3.one())
          p.settled = true
          p.appliedVis = 1 // re-apply the current distance fade next frame
          continue
        }
      }
      this.tmpScale.x = s
      this.tmpScale.y = s
      this.tmpScale.z = s
      p.pivot.getTransform().setLocalScale(this.tmpScale)
    }
  }
}
