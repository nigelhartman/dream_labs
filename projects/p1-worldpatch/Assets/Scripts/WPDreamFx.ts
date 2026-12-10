// WorldPatch dream FX (plain class driven by WPController's UpdateEvent):
//  1. countdown(): head-locked 3-2-1 ring in front of the user before the photo is taken
//  2. showPhoto(): the captured photo appears in front of the capture pose as a 50x50 grid of tiles
//     and ripples ("waves") while the server dreams
//  3. setTexture(): swaps the tiles to the dreamed (edited) image
//  4. fly(): every tile flies back along its view ray to its 3D target (depth grid from the server)
//     and assembles where the splat appears; empty tiles fly away and dissolve; then all tiles shrink away.
// One RenderMeshVisual for all tiles (one draw call); vertices are rewritten while animating only.
import {CapturePose} from "./WPSplatPatches"
import {makeText, SpriteTextures} from "./WPSpriteKit"

const SPRITE_MAT: Material = requireAsset("../WorldPatch/Materials/WP_Sprite.mat") as Material

const N = 50 // tiles per side
const PHOTO_W = 46 // cm, photo width
const PHOTO_D = 75 // cm in front of the capture pose
const PHOTO_DROP = 6 // cm below eye line
const FLOATS = 8 // position3 normal3 uv2
const FLY_S = 1.25 // per-tile flight time
const STAGGER_S = 0.55 // max start delay
const SHRINK_S = 0.7 // tiles shrink after arrival
const COUNT_R_OUT = 5.2
const COUNT_R_IN = 4.4
const SEGS = 72

export interface FxIntrinsics {
  width: number
  height: number
  fx: number
  fy: number
  cx: number
  cy: number
}

enum Mode {
  Off,
  Appear,
  Waves,
  Fly
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

export class DreamFx {
  private root: SceneObject
  // tiles
  private holder: SceneObject
  private mb: MeshBuilder
  private visual: RenderMeshVisual
  private mat: Material
  private verts: number[] = new Array(N * N * 4 * FLOATS).fill(0)
  private start: Float32Array = new Float32Array(N * N * 3) // tile centre at the photo
  private startHalf = new vec2(1, 1)
  private target: Float32Array = new Float32Array(N * N * 3)
  private targetHalf: Float32Array = new Float32Array(N * N)
  private hasTarget: Uint8Array = new Uint8Array(N * N)
  private delay: Float32Array = new Float32Array(N * N)
  private bump: Float32Array = new Float32Array(N * N * 3)
  private mode = Mode.Off
  private t0 = 0
  private aspect = 0.75
  private flyResolve: () => void = null
  private frame = 0
  // countdown
  private cd: SceneObject = null
  private cdMb: MeshBuilder
  private cdText: Text
  private cdT0 = 0
  private cdDur = 3
  private cdResolve: () => void = null
  private cdCam: Transform = null
  private cdLastSegs = -1

  constructor(parent: SceneObject) {
    this.root = global.scene.createSceneObject("DreamFx")
    this.root.setParent(parent)
    for (let i = 0; i < N * N; i++) this.delay[i] = Math.random() * STAGGER_S
  }

  // ------------------------------------------------------------------ countdown

  /** Head-locked 3-2-1 ring; resolves after `seconds`. */
  countdown(cam: Transform, seconds: number): Promise<void> {
    this.ensureCountdown()
    this.cdCam = cam
    this.cdDur = seconds
    this.cdT0 = getTime()
    this.cdLastSegs = -1
    this.cd.enabled = true
    this.placeCountdown()
    return new Promise<void>((resolve) => (this.cdResolve = resolve))
  }

  cancelCountdown(): void {
    if (this.cd) this.cd.enabled = false
    if (this.cdResolve) {
      const r = this.cdResolve
      this.cdResolve = null
      r()
    }
  }

  private ensureCountdown(): void {
    if (this.cd) return
    this.cd = global.scene.createSceneObject("Countdown")
    this.cd.setParent(this.root)
    // track ring (dim)
    const bg = global.scene.createSceneObject("Track")
    bg.setParent(this.cd)
    const bgv = bg.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    bgv.mesh = this.ringMesh(SEGS, 1).getMesh()
    const bgm = SPRITE_MAT.clone()
    bgm.mainPass.baseTex = SpriteTextures.disc
    bgm.mainPass.baseColor = new vec4(0.35, 0.4, 0.55, 0.35)
    bgm.mainPass.depthTest = false
    bgv.mainMaterial = bgm
    // progress ring
    const pr = global.scene.createSceneObject("Progress")
    pr.setParent(this.cd)
    pr.getTransform().setLocalPosition(new vec3(0, 0, 0.05))
    this.cdMb = this.ringMesh(SEGS, 1)
    const prv = pr.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    prv.mesh = this.cdMb.getMesh()
    const prm = SPRITE_MAT.clone()
    prm.mainPass.baseTex = SpriteTextures.disc
    prm.mainPass.baseColor = new vec4(0.55, 0.85, 1.0, 1.0)
    prm.mainPass.depthTest = false
    prv.mainMaterial = prm
    this.cdText = makeText(this.cd, "Count", 140, new vec4(1, 1, 1, 1), Rect.create(-4, 4, -4, 4), 0.1)
    this.cdText.depthTest = false
    const hint = makeText(this.cd, "Hint", 40, new vec4(0.75, 0.88, 1, 0.9), Rect.create(-14, 14, -1.5, 1.5), 0.1)
    hint.depthTest = false
    hint.getSceneObject().getTransform().setLocalPosition(new vec3(0, -7.5, 0.1))
    hint.text = "look at the spot"
  }

  /** Ring of SEGS segments; vertices for the full ring, indices for `frac` of it. */
  private ringMesh(segs: number, frac: number): MeshBuilder {
    const mb = new MeshBuilder([
      {name: "position", components: 3},
      {name: "normal", components: 3},
      {name: "texture0", components: 2}
    ])
    mb.topology = MeshTopology.Triangles
    mb.indexType = MeshIndexType.UInt16
    const v: number[] = []
    for (let s = 0; s <= segs; s++) {
      // clockwise from 12 o'clock
      const a = Math.PI / 2 - (s / segs) * Math.PI * 2
      const c = Math.cos(a)
      const sn = Math.sin(a)
      v.push(c * COUNT_R_OUT, sn * COUNT_R_OUT, 0, 0, 0, 1, 0.5, 0.5)
      v.push(c * COUNT_R_IN, sn * COUNT_R_IN, 0, 0, 0, 1, 0.5, 0.5)
    }
    mb.appendVerticesInterleaved(v)
    mb.appendIndices(this.ringIndices(Math.round(segs * frac)))
    mb.updateMesh()
    return mb
  }

  private ringIndices(n: number): number[] {
    const idx: number[] = []
    for (let s = 0; s < n; s++) {
      const a = s * 2
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    }
    return idx
  }

  private placeCountdown(): void {
    if (!this.cdCam) return
    const p = this.cdCam.getWorldPosition()
    const fwd = this.cdCam.forward // camera looks along -forward in LS
    const t = this.cd.getTransform()
    t.setWorldPosition(p.sub(fwd.uniformScale(55)))
    t.setWorldRotation(this.cdCam.getWorldRotation())
  }

  private updateCountdown(now: number): void {
    if (!this.cd || !this.cd.enabled) return
    this.placeCountdown()
    const k = Math.min(1, (now - this.cdT0) / this.cdDur)
    const left = Math.max(1, Math.ceil(this.cdDur * (1 - k) - 1e-4))
    this.cdText.text = String(left)
    const segs = Math.round(SEGS * (1 - k))
    if (segs !== this.cdLastSegs) {
      this.cdLastSegs = segs
      const n = this.cdMb.getIndicesCount()
      if (n > 0) this.cdMb.eraseIndices(0, n)
      if (segs > 0) this.cdMb.appendIndices(this.ringIndices(segs))
      this.cdMb.updateMesh()
    }
    if (k >= 1) this.cancelCountdown()
  }

  // ------------------------------------------------------------------ photo tiles

  /** Shows the photo in front of the capture pose (pops in, then ripples until fly()). */
  showPhoto(tex: Texture, pose: CapturePose, aspect: number): void {
    this.clear()
    this.aspect = aspect > 0 ? aspect : 0.75
    this.holder = global.scene.createSceneObject("DreamPhoto")
    this.holder.setParent(this.root)
    const ht = this.holder.getTransform()
    ht.setWorldPosition(pose.position)
    ht.setWorldRotation(pose.rotation)
    ht.setWorldScale(vec3.one())

    const w = PHOTO_W
    const h = PHOTO_W * this.aspect
    this.startHalf = new vec2(w / N / 2, h / N / 2)
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const k = (j * N + i) * 3
        this.start[k] = -w / 2 + (i + 0.5) * (w / N)
        this.start[k + 1] = -PHOTO_DROP + h / 2 - (j + 0.5) * (h / N)
        this.start[k + 2] = -PHOTO_D
      }
    }
    this.mb = new MeshBuilder([
      {name: "position", components: 3},
      {name: "normal", components: 3},
      {name: "texture0", components: 2}
    ])
    this.mb.topology = MeshTopology.Triangles
    this.mb.indexType = MeshIndexType.UInt16
    this.writeStatic()
    this.writeTiles(0, 0.001)
    this.mb.appendVerticesInterleaved(this.verts)
    const idx: number[] = []
    for (let q = 0; q < N * N; q++) {
      const a = q * 4
      idx.push(a, a + 1, a + 2, a, a + 2, a + 3)
    }
    this.mb.appendIndices(idx)
    this.mb.updateMesh()
    this.visual = this.holder.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    this.visual.mesh = this.mb.getMesh()
    this.mat = SPRITE_MAT.clone()
    this.mat.mainPass.baseTex = tex
    this.mat.mainPass.baseColor = new vec4(1, 1, 1, 1)
    this.mat.mainPass.depthTest = true
    this.mat.mainPass.depthWrite = false
    this.visual.mainMaterial = this.mat
    this.mode = Mode.Appear
    this.t0 = getTime()
  }

  setTexture(tex: Texture): void {
    if (this.mat && tex) this.mat.mainPass.baseTex = tex
  }

  /**
   * Fly the tiles to their 3D targets. Coordinates follow the splat holder (capture pose, LS camera frame):
   * opencv (x, y, z) metres -> local (100*kx*x, -100*ky*y, -100*z) cm. Resolves when the tiles have
   * assembled (show the splat then); the tiles keep shrinking away afterwards.
   */
  fly(intr: FxIntrinsics, grid: number[], gridN: number, kx: number, ky: number): Promise<void> {
    if (!this.holder || !intr || !grid || gridN <= 0) return Promise.resolve()
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const q = j * N + i
        const k = q * 3
        const gi = Math.min(gridN - 1, Math.floor(((i + 0.5) / N) * gridN))
        const gj = Math.min(gridN - 1, Math.floor(((j + 0.5) / N) * gridN))
        const z = grid[gj * gridN + gi] || 0
        if (z > 0.05) {
          const u = ((i + 0.5) / N) * intr.width
          const v = ((j + 0.5) / N) * intr.height
          this.target[k] = 100 * kx * ((u - intr.cx) / intr.fx) * z
          this.target[k + 1] = -100 * ky * ((v - intr.cy) / intr.fy) * z
          this.target[k + 2] = -100 * z
          this.targetHalf[q] = (100 * kx * (intr.width / N / 2) * z) / intr.fx
          this.hasTarget[q] = 1
        } else {
          // no splat here: fly away backwards along the view ray and dissolve
          const s = 2.6 + Math.random() * 1.5
          this.target[k] = this.start[k] * s
          this.target[k + 1] = this.start[k + 1] * s
          this.target[k + 2] = this.start[k + 2] * s
          this.targetHalf[q] = 0
          this.hasTarget[q] = 0
        }
        // sideways arc so the flight reads as a swarm
        this.bump[k] = (Math.random() - 0.5) * 30
        this.bump[k + 1] = 6 + Math.random() * 18
        this.bump[k + 2] = (Math.random() - 0.5) * 20
      }
    }
    this.mode = Mode.Fly
    this.t0 = getTime()
    return new Promise<void>((resolve) => (this.flyResolve = resolve))
  }

  /** Removes everything (e.g. on error or a new dream). */
  clear(): void {
    if (this.holder) this.holder.destroy()
    this.holder = null
    this.mb = null
    this.visual = null
    this.mat = null
    this.mode = Mode.Off
    if (this.flyResolve) {
      const r = this.flyResolve
      this.flyResolve = null
      r()
    }
  }

  get busy(): boolean {
    return this.mode !== Mode.Off
  }

  // ------------------------------------------------------------------ per frame

  update(): void {
    const now = getTime()
    this.updateCountdown(now)
    if (this.mode === Mode.Off || !this.mb) return
    this.frame++
    const t = now - this.t0
    if (this.mode === Mode.Appear) {
      const k = Math.min(1, t / 0.45)
      const s = 1 - Math.pow(1 - k, 3)
      this.writeTiles(0, s)
      if (k >= 1) {
        this.mode = Mode.Waves
        this.t0 = now
      }
    } else if (this.mode === Mode.Waves) {
      if (this.frame % 2 === 0) return // ripple at half rate: plenty smooth, half the cost
      this.writeTiles(t, 1)
    } else if (this.mode === Mode.Fly) {
      const done = this.writeFly(t)
      if (t >= STAGGER_S + FLY_S && this.flyResolve) {
        const r = this.flyResolve
        this.flyResolve = null
        r()
      }
      if (done) {
        this.clear()
        return
      }
    }
    this.flush()
  }

  private flush(): void {
    const n = this.mb.getVerticesCount()
    if (n > 0) this.mb.eraseVertices(0, n)
    this.mb.appendVerticesInterleaved(this.verts)
    this.mb.updateMesh()
  }

  /** Normals + uvs never change: write them once. */
  private writeStatic(): void {
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const q = j * N + i
        const u0 = i / N
        const u1 = (i + 1) / N
        const v0 = 1 - (j + 1) / N
        const v1 = 1 - j / N
        const uv = [u0, v0, u1, v0, u1, v1, u0, v1]
        for (let c = 0; c < 4; c++) {
          const o = (q * 4 + c) * FLOATS
          this.verts[o + 3] = 0
          this.verts[o + 4] = 0
          this.verts[o + 5] = 1
          this.verts[o + 6] = uv[c * 2]
          this.verts[o + 7] = uv[c * 2 + 1]
        }
      }
    }
  }

  private setQuad(q: number, x: number, y: number, z: number, hx: number, hy: number): void {
    const o = q * 4 * FLOATS
    const v = this.verts
    v[o] = x - hx
    v[o + 1] = y - hy
    v[o + 2] = z
    v[o + FLOATS] = x + hx
    v[o + FLOATS + 1] = y - hy
    v[o + FLOATS + 2] = z
    v[o + 2 * FLOATS] = x + hx
    v[o + 2 * FLOATS + 1] = y + hy
    v[o + 2 * FLOATS + 2] = z
    v[o + 3 * FLOATS] = x - hx
    v[o + 3 * FLOATS + 1] = y + hy
    v[o + 3 * FLOATS + 2] = z
  }

  /** Photo with travelling ripples (t = seconds of waving, scale = pop-in). */
  private writeTiles(t: number, scale: number): void {
    const hx = this.startHalf.x * scale
    const hy = this.startHalf.y * scale
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const q = j * N + i
        const k = q * 3
        const x = this.start[k] * scale
        const y = (this.start[k + 1] + PHOTO_DROP) * scale - PHOTO_DROP
        let z = this.start[k + 2]
        let s = 1
        if (t > 0) {
          const dx = this.start[k]
          const dy = this.start[k + 1] + PHOTO_DROP
          const r = Math.sqrt(dx * dx + dy * dy)
          const w = Math.sin(r * 0.42 - t * 4.2) // concentric waves from the centre
          const w2 = Math.sin(dx * 0.18 + t * 2.1) * Math.cos(dy * 0.21 - t * 1.7)
          z += 1.6 * w + 0.8 * w2
          s = 0.9 + 0.1 * (0.5 + 0.5 * w) // gaps breathe with the wave = "shimmer"
        }
        this.setQuad(q, x, y, z, hx * s, hy * s)
      }
    }
  }

  /** Returns true when all tiles are gone. */
  private writeFly(t: number): boolean {
    let alive = false
    for (let q = 0; q < N * N; q++) {
      const k = q * 3
      const lt = (t - this.delay[q]) / FLY_S
      const p = Math.max(0, Math.min(1, lt))
      const e = easeInOutCubic(p)
      const arc = Math.sin(Math.PI * e)
      let x = this.start[k] + (this.target[k] - this.start[k]) * e + this.bump[k] * arc
      let y = this.start[k + 1] + (this.target[k + 1] - this.start[k + 1]) * e + this.bump[k + 1] * arc
      let z = this.start[k + 2] + (this.target[k + 2] - this.start[k + 2]) * e + this.bump[k + 2] * arc
      let hx: number
      let hy: number
      if (this.hasTarget[q]) {
        const th = this.targetHalf[q]
        hx = this.startHalf.x + (th - this.startHalf.x) * e
        hy = this.startHalf.y + (th * (this.startHalf.y / this.startHalf.x) - this.startHalf.y) * e
        // after arrival (global): shrink away to reveal the splat
        const shrink = (t - (STAGGER_S + FLY_S)) / SHRINK_S
        if (shrink > 0) {
          const f = Math.max(0, 1 - shrink)
          hx *= f
          hy *= f
        }
      } else {
        const f = 1 - e
        hx = this.startHalf.x * f
        hy = this.startHalf.y * f
      }
      if (hx > 0.001) alive = true
      this.setQuad(q, x, y, z, hx, hy)
    }
    return !alive && t > STAGGER_S + FLY_S
  }
}
