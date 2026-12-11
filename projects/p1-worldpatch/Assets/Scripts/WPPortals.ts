// WorldPatch portals: every new dream spot gets a dreamy purple ~2.6 m circle on the floor (transparent middle).
// Inside the circle its dream is visible; walking out fades it away, walking back in fades it back.
// The ring is animated: glow + counter-rotating arcs + flickering crackles + rising sparkles, open burst.
// Inside a portal, a new prompt re-dreams the portal's original photo, and a pinch-and-drag sideways
// cycles through the portal's designs. Session-only (no persistence, no multiplayer).

import {WPStyle} from "./WPStyle"
import {HandInputData} from "InteractionKit.lspkg/Providers/HandInputData/HandInputData"
import {getQuadMesh, makeRadialTexture, Sprite} from "./WPSpriteKit"
import {GpuParticles} from "./WPGpuParticles"
import {CapturePose, Patch} from "./WPSplatPatches"

export const PORTAL_R = 98 // cm (~2.0 m diameter; 12-11 Nigel: another 10 % smaller)
const REACT_R = 85 // the dream starts fading once the viewer is this far from the centre (just inside the rim)
const FADE_CM = 36 // ... and is fully gone this much further out (~0.3 m outside the rim)
const FLOOR_DROP = 150 // floor ~1.5 m below the eyes
const MAX_DESIGNS = 4 // decoded splats kept per portal (memory)
const MAX_TOTAL_DESIGNS = 8 // 12-11: budget mode makes dreams 2-2.5x bigger (300-500k splats): cap all portals together

const TEX_RING: Texture = requireAsset("../Icons/portal_ring.png") as Texture
const TEX_ARCS1: Texture = requireAsset("../Icons/portal_arcs1.png") as Texture
const TEX_ARCS2: Texture = requireAsset("../Icons/portal_arcs2.png") as Texture
const TEX_CRACKLE: Texture = requireAsset("../Icons/portal_crackle.png") as Texture
const TEX_FLOOR: Texture = requireAsset("../Icons/portal_floor.png") as Texture
const TEX_SPARK: Texture = requireAsset("../Icons/portal_spark.png") as Texture
const BAND = 0.89 // bright band of the ring textures sits at r = 0.89 of the quad half-size
const SPARKS = 8 // night polish: 16 -> 8 (the procedural ring carries the magic now)
const PORTAL_MAT: Material = requireAsset("../WorldPatch/Materials/WP_Portal.mat") as Material
const PARTICLES_MAT: Material = requireAsset("../WorldPatch/Materials/WP_Particles.mat") as Material
const LEAVES_MAT: Material = requireAsset("../WorldPatch/Materials/WP_Leaves.mat") as Material
const N_LEAVES = 36 // GPU: one mesh, moved by WP_Leaves.graphShader
const N_GLINTS = 18
const CRACKLES = 3
const OPEN_S = 0.8 // open animation
const SPARK_RISE = 60 // cm
let haloTex: Texture = null
/** Soft violet halo ring around the rim (glow quad is 1.25x the ring quad: band at 0.89/1.25); centre is empty. */
function getHaloTex(): Texture {
  if (!haloTex) haloTex = makeRadialTexture(128, (r) => Math.exp(-Math.pow((r - BAND / 1.25) / 0.11, 2)))
  return haloTex
}

export interface PortalPhoto {
  jpeg: Uint8Array
  snapshot: Texture
  pose: CapturePose
  poseSource: string
  texW: number
  texH: number
  fxCam: number
}

export interface Design {
  asset: GaussianSplattingAsset
  kx: number
  ky: number
  depthCm: number
  prompt: string
}

export class Portal {
  readonly id: number
  readonly center: vec3 // on the floor
  photo: PortalPhoto = null
  designs: Design[] = []
  current = -1
  patch: Patch = null
  vis = 1
  ring: Sprite
  glow: Sprite
  root: SceneObject

  // --- magic visuals (root is rotated so local +z = world up; quads lie flat on the floor) ---
  private floor: Sprite
  private arcs1: Sprite
  private arcs2: Sprite
  private crackles: Sprite[] = []
  private crackleT: number[] = [] // time left visible (s); < 0 = waiting
  private crackleWait: number[] = []
  private sparks: Sprite[] = []
  private sparkSeed: number[] = [] // per spark: angle, speed, phase (3 each)
  private t0 = getTime()
  private spin1 = 0
  private spin2 = 0
  private live = 0 // 0..1 smoothed "viewer is inside"
  showK = 1 // 0..1 outline fade (12-11: other portals fade out/in instead of popping)
  private tmpV = new vec3(0, 0, 0)
  private tmpS = new vec3(1, 1, 1)
  private tmpQ = quat.quatIdentity()
  // night polish: one procedural quad (WP_Portal.graphShader) = ink ring + glow + halftone + swirl
  private fxMat: Material = null
  private fxShow = new vec4(1, 0, 0, 0)
  private glints: GpuParticles = null
  private leaves: GpuParticles = null

  constructor(id: number, center: vec3, parent: SceneObject) {
    this.id = id
    this.center = center
    const root = global.scene.createSceneObject("Portal" + id)
    root.setParent(parent)
    const t = root.getTransform()
    t.setWorldPosition(center)
    t.setWorldRotation(quat.fromEulerAngles(-Math.PI / 2, 0, 0)) // quads lie flat, facing up
    const size = (2 * PORTAL_R) / BAND
    let ro = 20
    // palette (Dream Labs): violet halo, pink-white core line, lavender + pink arcs, cream star sparkles
    this.glow = new Sprite(root, "PortalGlow", getHaloTex(), size * 1.25, new vec4(0.55, 0.38, 1, 0.1), -0.3)
    this.floor = new Sprite(root, "PortalFloor", TEX_FLOOR, size, new vec4(1, 1, 1, 0.08), -0.2)
    this.ring = new Sprite(root, "PortalRing", TEX_RING, size, new vec4(1, 1, 1, 0), 0)
    this.arcs1 = new Sprite(root, "PortalArcs1", TEX_ARCS1, size, new vec4(0.78, 0.68, 1, 0.6), 0.2)
    this.arcs2 = new Sprite(root, "PortalArcs2", TEX_ARCS2, size, new vec4(1, 0.62, 0.88, 0.5), 0.3)
    for (const sp of [this.glow, this.floor, this.ring, this.arcs1, this.arcs2]) sp.visual.setRenderOrder(ro++)
    try {
      const q = global.scene.createSceneObject("PortalFx")
      q.setParent(root)
      q.getTransform().setLocalScale(new vec3(size, size, 1))
      const v = q.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
      v.mesh = getQuadMesh()
      this.fxMat = PORTAL_MAT.clone()
      v.mainMaterial = this.fxMat
      v.setRenderOrder(ro++)
      this.fxShow.w = id * 1.7
      this.glow.so.enabled = false
      this.floor.so.enabled = false
      this.ring.so.enabled = false
    } catch (e) {
      print("[WP] portal shader unavailable, sprite ring stays: " + e)
      this.fxMat = null
    }
    // 12-11 Nigel: the jagged arc rings read as thunder -> off (ring + glow + sparkles stay)
    this.arcs1.so.enabled = false
    this.arcs2.so.enabled = false
    for (let i = 0; i < CRACKLES; i++) {
      const c = new Sprite(root, "Crackle" + i, TEX_CRACKLE, 1, new vec4(1, 0.9, 1, 0), 0.5 + i * 0.05)
      c.visual.setRenderOrder(ro++)
      c.so.enabled = false
      this.crackles.push(c)
      this.crackleT.push(-1)
      this.crackleWait.push(0.3 + Math.random() * 1.5)
    }
    // GPU particles live under an upright child (the portal root lies flat: its local Y is world -Z)
    try {
      const up = global.scene.createSceneObject("PortalParticles")
      up.setParent(root)
      up.getTransform().setLocalRotation(quat.fromEulerAngles(Math.PI / 2, 0, 0))
      this.glints = new GpuParticles(up, "PortalGlints", PARTICLES_MAT, N_GLINTS, 0, PORTAL_R * 1.2, ro++)
      this.leaves = new GpuParticles(up, "PortalLeaves", LEAVES_MAT, N_LEAVES, 0, PORTAL_R * 1.6, ro++)
    } catch (e) {
      print("[WP] portal particles unavailable: " + e)
    }
    for (let i = 0; i < (this.glints ? 0 : SPARKS); i++) {
      const sp = new Sprite(root, "Spark" + i, TEX_SPARK, 4, new vec4(1, 1, 1, 0), 1)
      sp.visual.setRenderOrder(ro++)
      this.sparks.push(sp)
      // spread the start phase so they do not rise in sync; the open burst uses phase ~0 for half of them
      this.sparkSeed.push(Math.random() * Math.PI * 2, 0.18 + Math.random() * 0.22, i % 2 === 0 ? 0 : Math.random())
    }
    this.root = root
    t.setLocalScale(new vec3(0.3, 0.3, 0.3))
  }

  /**
   * Per-frame look. here = viewer stands inside; camRot faces the sparkles to the viewer.
   * Brighter, faster and with more energy while inside; calm outside.
   */
  animate(now: number, dt: number, here: boolean, camRot: quat): void {
    const age = now - this.t0
    this.live += ((here ? 1 : 0) - this.live) * Math.min(1, dt * 3)
    const L = this.live
    const V = this.showK * this.showK * (3 - 2 * this.showK)
    // open: easeOutBack 0.3 -> 1, white flash on the ring
    let flash = 0
    if (age < OPEN_S + 0.05) {
      const k = Math.min(1, age / OPEN_S)
      const c1 = 1.70158
      const e = 1 + (c1 + 1) * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2)
      const sc = 0.3 + 0.7 * e
      this.tmpS.x = sc
      this.tmpS.y = sc
      this.tmpS.z = sc
      this.root.getTransform().setLocalScale(this.tmpS)
      flash = 1 - k
    }
    const pulse = 0.5 + 0.5 * Math.sin(age * 1.8 + this.id)
    if (this.fxMat && this.fxMat.mainPass) {
      this.fxShow.x = V * (0.8 + 0.2 * pulse)
      this.fxShow.y = flash
      this.fxShow.z = Math.min(1, age / 1.1) // ink stroke draws itself around once
      this.fxShow.w = WPStyle.comic ? this.id * 1.7 : -(this.id * 1.7) - 0.01 // shader: w < 0 = classic glow ring
      this.fxMat.mainPass.show = this.fxShow
      this.fxMat.mainPass.live = L
    }
    // ring texture carries the colours; the tint only warms it towards peach while open/inside
    this.ring.setColor(1, 0.9 + 0.1 * flash - 0.05 * L * pulse, 1 - 0.12 * L * pulse, Math.min(1, 0.45 + 0.35 * L + 0.2 * pulse + flash) * V)
    this.glow.setAlpha((0.08 + 0.12 * L + 0.05 * pulse + 0.3 * flash) * V)
    this.floor.setAlpha((0.05 + 0.1 * L + 0.03 * pulse) * V)
    // counter-rotating arc rings (deg/s: 12-18 inside, ~6 outside)
    this.spin1 += dt * (0.1 + 0.2 * L)
    this.spin2 -= dt * (0.13 + 0.15 * L)
    this.tmpQ = quat.fromEulerAngles(0, 0, this.spin1)
    this.arcs1.so.getTransform().setLocalRotation(this.tmpQ)
    this.tmpQ = quat.fromEulerAngles(0, 0, this.spin2)
    this.arcs2.so.getTransform().setLocalRotation(this.tmpQ)
    this.arcs1.setAlpha(0.25 + 0.45 * L + 0.15 * pulse + 0.4 * flash)
    this.arcs2.setAlpha(0.2 + 0.35 * L + 0.15 * (1 - pulse) + 0.4 * flash)
    // crackles (lightning bits) removed 12-11 (Nigel: sparkles are enough)
    for (let i = 0; i < 0; i++) {
      const c = this.crackles[i]
      if (this.crackleT[i] > 0) {
        this.crackleT[i] -= dt
        const fl = Math.random() < 0.35 ? 0.3 : 1 // flicker
        c.setAlpha((0.35 + 0.4 * L) * fl)
        if (this.crackleT[i] <= 0) {
          c.so.enabled = false
          this.crackleWait[i] = (here ? 0.4 : 1.8) + Math.random() * (here ? 1.4 : 3.5)
        }
      } else {
        this.crackleWait[i] -= dt
        if (this.crackleWait[i] <= 0) {
          const a = Math.random() * Math.PI * 2
          const ct = c.so.getTransform()
          this.tmpV.x = Math.cos(a) * PORTAL_R
          this.tmpV.y = Math.sin(a) * PORTAL_R
          this.tmpV.z = 0.5 + i * 0.05
          ct.setLocalPosition(this.tmpV)
          // tangent to the circle, lying flat
          this.tmpQ = quat.fromEulerAngles(0, 0, a + Math.PI / 2)
          ct.setLocalRotation(this.tmpQ)
          const len = 35 + Math.random() * 30
          this.tmpS.x = len
          this.tmpS.y = len * 0.25
          this.tmpS.z = 1
          ct.setLocalScale(this.tmpS)
          c.so.enabled = true
          this.crackleT[i] = 0.1 + Math.random() * 0.15
        }
      }
    }
    // GPU: rim glints rise, leaves swirl around you (circular + diagonal), faster and brighter inside
    if (this.glints) this.glints.set((0.3 + 0.55 * L + 0.6 * flash) * V, PORTAL_R, -SPARK_RISE * 1.6, this.id * 3.1)
    if (this.leaves) {
      this.leaves.set(V * (0.55 + 0.45 * L), PORTAL_R * 1.05, 0, this.id * 1.7) // seed sign = Style (GpuParticles.set)
      this.leaves.setMode(L)
    }
    // sparkles rising from the rim (sprite fallback only)
    for (let i = 0; i < this.sparks.length; i++) {
      const k = i * 3
      const sp = this.sparks[i]
      const rate = this.sparkSeed[k + 1] * (0.6 + 0.8 * L)
      let ph = this.sparkSeed[k + 2] + dt * rate
      if (ph >= 1) {
        ph -= 1
        this.sparkSeed[k] = Math.random() * Math.PI * 2 // respawn somewhere else on the rim
      }
      this.sparkSeed[k + 2] = ph
      const a = this.sparkSeed[k] + ph * 0.6
      const r = PORTAL_R * (1 - 0.06 * ph)
      this.tmpV.x = Math.cos(a) * r
      this.tmpV.y = Math.sin(a) * r
      this.tmpV.z = 2 + SPARK_RISE * ph
      const st = sp.so.getTransform()
      st.setLocalPosition(this.tmpV)
      st.setWorldRotation(camRot)
      const fade = Math.sin(Math.PI * ph) // in and out
      sp.setAlpha(fade * (0.18 + 0.45 * L + 0.5 * flash) * V)
      const sz = 2.5 + 2.5 * fade
      this.tmpS.x = sz
      this.tmpS.y = sz
      this.tmpS.z = 1
      st.setLocalScale(this.tmpS)
    }
  }

  addDesign(d: Design): number {
    this.designs.push(d)
    if (this.designs.length > MAX_DESIGNS) this.designs.shift()
    this.current = this.designs.length - 1
    return this.current
  }

  destroy(): void {
    this.root.destroy()
  }
}

export class Portals {
  /** Drops the oldest stored (not shown) designs across all portals until at most MAX_TOTAL_DESIGNS remain. */
  trimMemory(keep: Portal): void {
    let total = 0
    for (const p of this.list) total += p.designs.length
    while (total > MAX_TOTAL_DESIGNS) {
      let victim: Portal = null
      for (const p of this.list) {
        if (p.designs.length < 2) continue
        if (!victim || (p !== keep && (victim === keep || p.designs.length > victim.designs.length))) victim = p
      }
      if (!victim) return // every portal is down to its one visible dream
      const drop = victim.current === 0 ? 1 : 0
      victim.designs.splice(drop, 1)
      if (victim.current > drop) victim.current--
      total--
      print("[WP] memory: dropped an old design of portal #" + victim.id + " (" + total + " stored)")
    }
  }

  readonly list: Portal[] = []
  /** Pinch-and-drag inside a portal: dir -1 = dragged left (next design), +1 = dragged right (previous). */
  onSwipe: (p: Portal, dir: number) => void = null
  /** Return true while pinches belong to something else (e.g. the wrist watch is held). */
  blockSwipe: () => boolean = null
  /** Applies a portal's visibility to its dream (set by the controller). */
  applyVis: (p: Portal) => void = null

  private parent: SceneObject
  private counter = 0
  private t0 = getTime()
  private hands = [HandInputData.getInstance().getHand("right"), HandInputData.getInstance().getHand("left")]
  private drag: {active: boolean; ok: boolean; x0: number; y0: number; offT: number}[] = [
    {active: false, ok: false, x0: 0, y0: 0, offT: 0},
    {active: false, ok: false, x0: 0, y0: 0, offT: 0}
  ]

  constructor(parent: SceneObject) {
    this.parent = parent
  }

  create(camPos: vec3): Portal {
    const c = new vec3(camPos.x, camPos.y - FLOOR_DROP, camPos.z)
    const p = new Portal(++this.counter, c, this.parent)
    this.list.push(p)
    print("[WP] portal #" + p.id + " opened at " + c)
    return p
  }

  /** The portal the viewer is standing in (closest centre), or null. */
  inside(camPos: vec3): Portal {
    let best: Portal = null
    let bestD = PORTAL_R
    for (const p of this.list) {
      const d = this.horiz(camPos, p.center)
      if (d < bestD) {
        bestD = d
        best = p
      }
    }
    return best
  }

  /** Debug: "#1 d=83cm(2 designs, photo) #2 d=410cm(...)" */
  describe(camPos: vec3): string {
    if (this.list.length === 0) return "none"
    return this.list
      .map((p) => "#" + p.id + " d=" + this.horiz(camPos, p.center).toFixed(0) + "cm(" + p.designs.length + " designs" + (p.photo ? ", photo" : ", NO photo") + ")")
      .join(" ")
  }

  remove(p: Portal): void {
    const i = this.list.indexOf(p)
    if (i >= 0) this.list.splice(i, 1)
    p.destroy()
  }

  clear(): void {
    for (const p of this.list) p.destroy()
    this.list.length = 0
  }

  /** Editor autotest only: pretend the viewer walked this far sideways (cm). */
  debugWalkCm = 0

  /** While a new dream is being made: returns the portal it goes into (or null); false = normal. */
  dreamFocus: () => Portal | null | false = null
  /** true right after "I dream ...": even the focus portal's old splat fades (the new one replaces it). */
  hideAllSplats: () => boolean = null

  update(cam: Transform): void {
    const now = getTime()
    const dt = getDeltaTime()
    let camPos = cam.getWorldPosition()
    if (this.debugWalkCm !== 0) camPos = camPos.add(new vec3(this.debugWalkCm, 0, 0))
    const here = this.inside(camPos)
    const camRot = cam.getWorldRotation()
    const focus = this.dreamFocus ? this.dreamFocus() : false
    // the active portal = the one you stand in, else the one whose dream is still clearly visible (fading out)
    let active: Portal = here
    if (!active) {
      let bv = 0.12
      for (const p of this.list) {
        if (p.vis > bv) {
          bv = p.vis
          active = p
        }
      }
    }
    if (focus !== false) active = focus // dreaming: only the portal being dreamed into
    const dreaming = focus !== false
    for (const p of this.list) {
      const d = this.horiz(camPos, p.center)
      // target: 1 well inside, fades from REACT_R (just inside the rim) to REACT_R + FADE_CM; smoothed ~0.25 s
      let target = Math.max(0, Math.min(1, 1 - (d - REACT_R) / FADE_CM))
      if (dreaming && (p !== focus || (this.hideAllSplats && this.hideAllSplats()))) target = 0 // a new dream is coming: older splats get out of the way
      if (!dreaming && active && p !== active) target = 0 // 12-11 perf: never two dreams at once (~2x frame cost)
      p.vis += (target - p.vis) * Math.min(1, dt * (dreaming ? 6 : 4))
      if (this.applyVis) this.applyVis(p)
      // inside (or near) a portal: only its own outline shows; step away and all come back
      const show = (!active && !dreaming) || p === active
      p.showK = Math.max(0, Math.min(1, p.showK + (show ? 1 : -1) * dt * 3.5)) // ~0.3 s fade
      const on = p.showK > 0.005
      if (p.root.enabled !== on) p.root.enabled = on
      if (on) p.animate(now, dt, p === here, camRot)
    }
    this.detectSwipe(cam, now, dt, here)
  }

  /**
   * Pinch and drag sideways to flip designs: every DRAG_STEP_CM of horizontal travel (in view space) while
   * pinching steps one design; keep dragging to step again. Pinches that start while the watch is held,
   * outside a portal, or that move mostly vertically are ignored.
   */
  private detectSwipe(cam: Transform, now: number, dt: number, here: Portal): void {
    const DRAG_STEP_CM = 12
    const RELEASE_S = 0.2 // pinch must be off this long to count as released (tracking flicker != new pinch)
    const blocked = this.blockSwipe ? this.blockSwipe() : false
    for (let i = 0; i < this.hands.length; i++) {
      const h = this.hands[i]
      const st = this.drag[i]
      if (!h.isTracked() || !h.isPinching()) {
        if (st.active) {
          st.offT += dt
          if (st.offT > RELEASE_S) st.active = false
        }
        continue
      }
      st.offT = 0
      const rel = h.indexTip.position.sub(cam.getWorldPosition())
      const x = rel.dot(cam.right)
      const y = rel.dot(cam.up)
      if (!st.active) {
        // pinch just started: only counts as a design drag if nothing else owns it
        st.active = true
        st.ok = !blocked && !!here && now - this.lastSwipeT > 0.4
        st.x0 = x
        st.y0 = y
        continue
      }
      if (!st.ok || !here) continue
      const dx = x - st.x0
      const dy = y - st.y0
      if (Math.abs(dx) >= DRAG_STEP_CM && Math.abs(dy) < Math.abs(dx) * 0.8) {
        const dir = dx < 0 ? -1 : 1
        st.ok = false // exactly one switch per pinch: release and pinch again for the next
        this.lastSwipeT = now
        print("[WP] pinch-drag " + (dir < 0 ? "left" : "right") + " in portal #" + here.id)
        if (this.onSwipe) this.onSwipe(here, dir)
      }
    }
  }

  private lastSwipeT = 0

  private horiz(a: vec3, b: vec3): number {
    const dx = a.x - b.x
    const dz = a.z - b.z
    return Math.sqrt(dx * dx + dz * dz)
  }
}
