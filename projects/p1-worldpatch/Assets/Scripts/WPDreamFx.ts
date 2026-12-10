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
const GHOST_MAT: Material = requireAsset("../WorldPatch/Materials/WP_Ghost.mat") as Material // opacity mask: soft fade to the edges

const N = 50 // tiles per side for the flight (device: 100x100 cost 105 ms/frame = ~10 fps; 50x50 is ~4x cheaper)
const PHOTO_W = 46 // cm, photo width
const PHOTO_D = 75 // cm in front of the capture pose
const PHOTO_DROP = 6 // cm below eye line
const FLOATS = 5 // position3 uv2 (no normals: less to upload per frame)
const FLY_S = 1.6 // per-tile flight time
const STAGGER_S = 0.7 // start delay: a wave from the centre outward
const SHRINK_S = 0.9 // tiles shrink after arrival
const GHOSTS: number[][] = [[0.55, 0.35], [-0.55, -0.35], [0.35, -0.6], [-0.35, 0.6]] // blur copies offset (cm)
const DREAM_BLUE = [0.62, 0.8, 1.0]
const GHOST_INSET = 0.9 // blur copies at 90 % size: max drift (~2 cm) stays inside the 46 cm photo
const M = 40 // continuous photo surface while waiting: (M+1)^2 = 1681 verts, no visible cuts
const CORNER_R = 3.2 // cm, rounded photo corners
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

function easeInOutSine(t: number): number {
  return -(Math.cos(Math.PI * t) - 1) / 2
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
  private ghosts: {so: SceneObject; mat: Material; vis: RenderMeshVisual}[] = []
  private tint = new vec4(1, 1, 1, 1)
  private ghostPos = new vec3(0, 0, 0)
  private ghostScale = new vec3(GHOST_INSET, GHOST_INSET, GHOST_INSET)
  private waveMb: MeshBuilder = null
  private waveVis: RenderMeshVisual = null
  private waveVerts: number[] = new Array((M + 1) * (M + 1) * FLOATS).fill(0)
  private waveBase: number[] = new Array((M + 1) * (M + 1) * 2).fill(0)
  private inside: Uint8Array = new Uint8Array(N * N)
  private holderPos = new vec3(0, 0, 0)
  private holderBase = new vec3(0, 0, 0)
  private perfAcc = 0
  private perfN = 0
  private radial: Float32Array = new Float32Array(N * N) // 0 centre .. 1 corner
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
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const dx = (i + 0.5) / N - 0.5
        const dy = (j + 0.5) / N - 0.5
        const r = Math.min(1, Math.sqrt(dx * dx + dy * dy) / 0.7071)
        this.radial[j * N + i] = r
        this.delay[j * N + i] = STAGGER_S * (0.8 * r + 0.2 * Math.random())
      }
    }
  }

  // ------------------------------------------------------------------ caption (head-locked status line)
  private cap: SceneObject = null
  private capText: Text
  private capCam: Transform = null
  private capUntil = -1

  /** Small head-locked line below the view centre. secs > 0: hides after that many seconds. */
  caption(cam: Transform, text: string, secs: number = 0): void {
    if (!this.cap) {
      this.cap = global.scene.createSceneObject("Caption")
      this.cap.setParent(this.root)
      this.capText = makeText(this.cap, "CaptionText", 46, new vec4(0.85, 0.93, 1, 1), Rect.create(-22, 22, -3, 3), 0)
      this.capText.depthTest = false
    }
    this.capCam = cam
    this.capText.text = text
    this.cap.enabled = true
    this.capUntil = secs > 0 ? getTime() + secs : -1
    this.placeCaption()
  }

  hideCaption(): void {
    if (this.cap) this.cap.enabled = false
    this.capUntil = -1
  }

  private placeCaption(): void {
    if (!this.cap || !this.capCam) return
    const p = this.capCam.getWorldPosition()
    const t = this.cap.getTransform()
    t.setWorldPosition(p.sub(this.capCam.forward.uniformScale(60)).sub(this.capCam.up.uniformScale(15)))
    t.setWorldRotation(this.capCam.getWorldRotation())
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
    this.holderBase = ht.getLocalPosition()

    const w = PHOTO_W
    const h = PHOTO_W * this.aspect
    this.startHalf = new vec2(w / N / 2, h / N / 2)
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const k = (j * N + i) * 3
        this.start[k] = -w / 2 + (i + 0.5) * (w / N)
        this.start[k + 1] = -PHOTO_DROP + h / 2 - (j + 0.5) * (h / N)
        this.start[k + 2] = -PHOTO_D
        const c = roundClamp(this.start[k], this.start[k + 1] + PHOTO_DROP, w, h)
        this.inside[j * N + i] = Math.abs(c[0] - this.start[k]) < 0.01 && Math.abs(c[1] - (this.start[k + 1] + PHOTO_DROP)) < 0.01 ? 1 : 0
      }
    }
    this.mb = new MeshBuilder([
      {name: "position", components: 3},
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
    this.visual.enabled = false // tiles appear at take-off; while waiting the photo is a waving surface
    this.buildWave()
    // dreamy blur/glow: faint blue copies of the same mesh, slightly offset (no extra CPU: the mesh is shared)
    this.ghosts = []
    for (const g of GHOSTS) {
      const so = global.scene.createSceneObject("Ghost")
      so.setParent(this.holder)
      so.getTransform().setLocalPosition(new vec3(g[0], -PHOTO_DROP * (1 - GHOST_INSET) + g[1], -PHOTO_D * (1 - GHOST_INSET) - 0.3))
      so.getTransform().setLocalScale(new vec3(GHOST_INSET, GHOST_INSET, GHOST_INSET))
      const v = so.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
      v.mesh = this.waveVis.mesh
      const m = GHOST_MAT.clone()
      m.mainPass.baseTex = tex
      m.mainPass.baseColor = new vec4(DREAM_BLUE[0], DREAM_BLUE[1], DREAM_BLUE[2], 0.28)
      m.mainPass.depthTest = true
      m.mainPass.depthWrite = false
      v.mainMaterial = m
      this.ghosts.push({so, mat: m, vis: v})
    }
    this.mode = Mode.Appear
    this.t0 = getTime()
  }

  setTexture(tex: Texture): void {
    if (!tex) return
    if (this.mat) this.mat.mainPass.baseTex = tex
    for (const g of this.ghosts) g.mat.mainPass.baseTex = tex
  }

  /** Main tint: dream blue (k=1) .. true colours (k=0); ghosts fade with `ghost`. */
  private setLook(k: number, ghost: number): void {
    if (!this.mat) return
    this.tint.x = 1 + (DREAM_BLUE[0] - 1) * k
    this.tint.y = 1 + (DREAM_BLUE[1] - 1) * k
    this.tint.z = 1
    this.tint.w = 1
    this.mat.mainPass.baseColor = this.tint
    for (const g of this.ghosts) {
      const c = g.mat.mainPass.baseColor
      c.w = 0.36 * ghost
      g.mat.mainPass.baseColor = c
    }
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
        // gentle swirl: sideways around the centre plus a lift, varying smoothly over the image
        const q2 = this.radial[q]
        const ang = Math.atan2(this.start[k + 1] + PHOTO_DROP, this.start[k])
        this.bump[k] = -Math.sin(ang) * (8 + 14 * q2) + (Math.random() - 0.5) * 4
        this.bump[k + 1] = Math.cos(ang) * (8 + 14 * q2) + 6 + (Math.random() - 0.5) * 4
        this.bump[k + 2] = (Math.random() - 0.5) * 6
      }
    }
    if (this.holder) this.holder.getTransform().setLocalPosition(this.holderBase) // exact capture pose for the targets
    // swap the waving surface for the flat 100x100 tiles (same image, same frame)
    this.writeTiles(0, 1)
    this.flush()
    this.visual.enabled = true
    if (this.waveVis) this.waveVis.enabled = false
    for (const g of this.ghosts) {
      g.vis.mesh = this.visual.mesh
      g.so.getTransform().setLocalScale(vec3.one())
      g.so.getTransform().setLocalPosition(vec3.zero())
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
    this.waveMb = null
    this.waveVis = null
    this.visual = null
    this.mat = null
    this.ghosts = []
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
    if (this.cap && this.cap.enabled) {
      if (this.capUntil > 0 && now > this.capUntil) this.hideCaption()
      else this.placeCaption()
    }
    if (this.mode === Mode.Off || !this.mb) return
    this.frame++
    const t = now - this.t0
    const p0 = Date.now()
    if (this.mode === Mode.Appear) {
      const k = Math.min(1, t / 0.6)
      const s = 1 - Math.pow(1 - k, 3)
      this.writeWave(t, s, k)
      this.setLook(k, k)
      if (k >= 1) {
        this.mode = Mode.Waves
        this.t0 = now
      }
      return
    } else if (this.mode === Mode.Waves) {
      // waves run through the photo surface; the blue blur copies drift in slow circles and breathe
      this.writeWave(t + 0.6, 1, 1)
      this.setLook(0.85 + 0.15 * Math.sin(t * 1.6), 0.7 + 0.3 * Math.sin(t * 2.3))
      for (let g = 0; g < this.ghosts.length; g++) {
        const ph = t * (1.1 + 0.25 * g) + g * 1.57
        const rad = 0.9 + 0.5 * Math.sin(t * 0.9 + g)
        // shrunk about the photo centre (0, -DROP, -D) so the drifting copies stay inside the border:
        // only one clean image edge is visible, the blur lives inside
        const gs = GHOST_INSET
        this.ghostPos.x = GHOSTS[g][0] + Math.cos(ph) * rad
        this.ghostPos.y = -PHOTO_DROP * (1 - gs) + GHOSTS[g][1] + Math.sin(ph) * rad
        this.ghostPos.z = -PHOTO_D * (1 - gs) - 0.3 - 0.6 * (0.5 + 0.5 * Math.sin(ph * 0.7))
        const gt = this.ghosts[g].so.getTransform()
        gt.setLocalPosition(this.ghostPos)
        gt.setLocalScale(this.ghostScale)
      }
      this.holderPos.x = this.holderBase.x
      this.holderPos.y = this.holderBase.y + 0.6 * Math.sin(t * 1.2) // gentle float
      this.holderPos.z = this.holderBase.z
      this.holder.getTransform().setLocalPosition(this.holderPos)
      return
    } else if (this.mode === Mode.Fly) {
      // blue dream fades to true colours as the tiles land; ghosts trail as motion blur, then fade
      const k = Math.max(0, Math.min(1, t / (STAGGER_S + FLY_S)))
      this.setLook(1 - k, 1 - k * k)
      const done = this.writeFly(t)
      if (t >= STAGGER_S + FLY_S && this.flyResolve) {
        const r = this.flyResolve
        this.flyResolve = null
        r()
      }
      if (done) {
        if (this.perfN > 0) print("[WP] fx fly " + N + "x" + N + ": " + (this.perfAcc / this.perfN).toFixed(2) + " ms/frame over " + this.perfN + " frames")
        this.perfAcc = 0
        this.perfN = 0
        this.clear()
        return
      }
    }
    this.flush()
    this.perfAcc += Date.now() - p0
    this.perfN++
    if (this.perfN >= 180) {
      print("[WP] fx tiles " + N + "x" + N + ": " + (this.perfAcc / this.perfN).toFixed(2) + " ms/frame (cpu write+upload)")
      this.perfAcc = 0
      this.perfN = 0
    }
  }

  private flush(): void {
    const n = this.mb.getVerticesCount()
    if (n > 0) this.mb.eraseVertices(0, n)
    this.mb.appendVerticesInterleaved(this.verts)
    this.mb.updateMesh()
  }

  /** One continuous photo surface with rounded corners, used while waiting (pop-in + waves). */
  private buildWave(): void {
    this.waveMb = new MeshBuilder([
      {name: "position", components: 3},
      {name: "texture0", components: 2}
    ])
    this.waveMb.topology = MeshTopology.Triangles
    this.waveMb.indexType = MeshIndexType.UInt16
    const w = PHOTO_W
    const h = PHOTO_W * this.aspect
    for (let b = 0; b <= M; b++) {
      for (let a = 0; a <= M; a++) {
        const c = roundClamp(-w / 2 + (a / M) * w, h / 2 - (b / M) * h, w, h)
        const n = b * (M + 1) + a
        this.waveBase[n * 2] = c[0]
        this.waveBase[n * 2 + 1] = c[1]
        // uv follows the clamped position: corners are cropped, not squashed
        this.waveVerts[n * FLOATS + 3] = (c[0] + w / 2) / w
        this.waveVerts[n * FLOATS + 4] = (c[1] + h / 2) / h
      }
    }
    this.writeWaveVerts(0, 0.001, 0)
    this.waveMb.appendVerticesInterleaved(this.waveVerts)
    const idx: number[] = []
    for (let b = 0; b < M; b++) {
      for (let a = 0; a < M; a++) {
        const i0 = b * (M + 1) + a
        const i1 = i0 + 1
        const i2 = i0 + M + 1
        const i3 = i2 + 1
        idx.push(i2, i3, i1, i2, i1, i0)
      }
    }
    this.waveMb.appendIndices(idx)
    this.waveMb.updateMesh()
    this.waveVis = this.holder.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    this.waveVis.mesh = this.waveMb.getMesh()
    this.waveVis.mainMaterial = this.mat
  }

  /** Gentle concentric rings from the centre outward, like a drop in water (t s, pop-in scale, amp 0..1). */
  private writeWaveVerts(t: number, scale: number, amp: number): void {
    const v = this.waveVerts
    const n = (M + 1) * (M + 1)
    for (let i = 0; i < n; i++) {
      const x0 = this.waveBase[i * 2]
      const y0 = this.waveBase[i * 2 + 1]
      const r = Math.sqrt(x0 * x0 + y0 * y0) + 0.0001
      const ph = r * 0.38 - t * 2.6
      const wave = Math.sin(ph)
      const fade = Math.min(1, r / 6) // calm centre, rings grow outward
      const push = amp * fade * 0.35 * Math.cos(ph) // in-plane ripple: the image refracts along the rings
      const o = i * FLOATS
      v[o] = (x0 + (x0 / r) * push) * scale
      v[o + 1] = (y0 + (y0 / r) * push) * scale - PHOTO_DROP
      v[o + 2] = -PHOTO_D + amp * fade * 1.2 * wave
    }
  }

  private writeWave(t: number, scale: number, amp: number): void {
    if (!this.waveMb) return
    this.writeWaveVerts(t, scale, amp)
    const n = this.waveMb.getVerticesCount()
    if (n > 0) this.waveMb.eraseVertices(0, n)
    this.waveMb.appendVerticesInterleaved(this.waveVerts)
    this.waveMb.updateMesh()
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
          this.verts[o + 3] = uv[c * 2]
          this.verts[o + 4] = uv[c * 2 + 1]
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
          const w = Math.sin(r * 0.3 - t * 2.6) // slow concentric waves from the centre
          const w2 = Math.sin(dx * 0.12 + t * 1.3) * Math.cos(dy * 0.14 - t * 1.1)
          z += 1.8 * w + 1.0 * w2
          s = 0.94 + 0.06 * (0.5 + 0.5 * w) // tiny gaps breathe with the wave = "shimmer"
        }
        const vis = this.inside[q]
        this.setQuad(q, x, y, z, hx * s * vis, hy * s * vis)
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
      const e = easeInOutSine(p)
      const arc = Math.sin(Math.PI * p) * (1 - 0.3 * p)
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
      if (!this.inside[q]) {
        hx = 0
        hy = 0
      }
      if (hx > 0.001) alive = true
      this.setQuad(q, x, y, z, hx, hy)
    }
    return !alive && t > STAGGER_S + FLY_S
  }
}

/** Clamp a point of a w x h rectangle (centred) into the same rectangle with rounded corners. */
function roundClamp(x: number, y: number, w: number, h: number): number[] {
  const R = Math.min(CORNER_R, w / 2, h / 2)
  const cx = Math.max(-w / 2 + R, Math.min(w / 2 - R, x))
  const cy = Math.max(-h / 2 + R, Math.min(h / 2 - R, y))
  const dx = x - cx
  const dy = y - cy
  const d = Math.sqrt(dx * dx + dy * dy)
  if (d <= R) return [x, y]
  return [cx + (dx / d) * R, cy + (dy / d) * R]
}
