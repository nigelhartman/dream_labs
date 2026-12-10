// WorldPatch portals: every new dream spot gets a glowing blue 3 m circle on the floor.
// Inside the circle its dream is visible; walking out shrinks it away, walking back in blooms it back.
// Inside a portal, a new prompt re-dreams the portal's original photo, and a pinch-and-drag sideways
// cycles through the portal's designs. Session-only (no persistence, no multiplayer).

import {HandInputData} from "InteractionKit.lspkg/Providers/HandInputData/HandInputData"
import {Sprite, SpriteTextures} from "./WPSpriteKit"
import {CapturePose, Patch} from "./WPSplatPatches"

export const PORTAL_R = 150 // cm (3 m diameter)
const FADE_CM = 90 // fully gone this far outside the circle
const FLOOR_DROP = 150 // floor ~1.5 m below the eyes
const MAX_DESIGNS = 5 // decoded splats kept per portal (memory)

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

  constructor(id: number, center: vec3, parent: SceneObject) {
    this.id = id
    this.center = center
    const root = global.scene.createSceneObject("Portal" + id)
    root.setParent(parent)
    const t = root.getTransform()
    t.setWorldPosition(center)
    t.setWorldRotation(quat.fromEulerAngles(-Math.PI / 2, 0, 0)) // quads lie flat, facing up
    // ring texture's bright band sits at r~0.89 of the quad half-size
    const size = (2 * PORTAL_R) / 0.89
    this.glow = new Sprite(root, "PortalGlow", SpriteTextures.glow, size * 1.05, new vec4(0.25, 0.5, 1, 0.1), -0.1)
    this.ring = new Sprite(root, "PortalRing", SpriteTextures.ring, size, new vec4(0.35, 0.65, 1, 0), 0)
    this.root = root
  }

  root: SceneObject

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
  private drag: {active: boolean; ok: boolean; x0: number; y0: number}[] = [
    {active: false, ok: false, x0: 0, y0: 0},
    {active: false, ok: false, x0: 0, y0: 0}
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

  update(cam: Transform): void {
    const now = getTime()
    const dt = getDeltaTime()
    let camPos = cam.getWorldPosition()
    if (this.debugWalkCm !== 0) camPos = camPos.add(new vec3(this.debugWalkCm, 0, 0))
    const here = this.inside(camPos)
    for (const p of this.list) {
      const d = this.horiz(camPos, p.center)
      // target: 1 inside, fading out over FADE_CM outside; smoothed over time (~0.6 s)
      const target = Math.max(0, Math.min(1, 1 - (d - PORTAL_R) / FADE_CM))
      p.vis += (target - p.vis) * Math.min(1, dt * 2.5)
      if (this.applyVis) this.applyVis(p)
      const pulse = 0.5 + 0.5 * Math.sin((now - this.t0) * 1.8 + p.id)
      const isHere = p === here
      p.ring.setColor(0.35, 0.65, 1, (isHere ? 0.75 : 0.45) + 0.2 * pulse)
      p.glow.setAlpha(isHere ? 0.12 + 0.05 * pulse : 0.05)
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
    const blocked = this.blockSwipe ? this.blockSwipe() : false
    for (let i = 0; i < this.hands.length; i++) {
      const h = this.hands[i]
      const st = this.drag[i]
      if (!h.isTracked() || !h.isPinching()) {
        st.active = false
        continue
      }
      const rel = h.indexTip.position.sub(cam.getWorldPosition())
      const x = rel.dot(cam.right)
      const y = rel.dot(cam.up)
      if (!st.active) {
        // pinch just started: only counts as a design drag if nothing else owns it
        st.active = true
        st.ok = !blocked && !!here
        st.x0 = x
        st.y0 = y
        continue
      }
      if (!st.ok || !here) continue
      const dx = x - st.x0
      const dy = y - st.y0
      if (Math.abs(dx) >= DRAG_STEP_CM && Math.abs(dy) < Math.abs(dx) * 0.8) {
        const dir = dx < 0 ? -1 : 1
        st.x0 = x // re-anchor: keep dragging to flip further
        st.y0 = y
        print("[WP] pinch-drag " + (dir < 0 ? "left" : "right") + " in portal #" + here.id)
        if (this.onSwipe) this.onSwipe(here, dir)
      }
    }
  }

  private horiz(a: vec3, b: vec3): number {
    const dx = a.x - b.x
    const dz = a.z - b.z
    return Math.sqrt(dx * dx + dz * dz)
  }
}
