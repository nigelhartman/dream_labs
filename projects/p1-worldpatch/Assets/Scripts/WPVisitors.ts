// Step 4 "visitors" (Figma mockup 04 Dreaming: tap the floating visitors while you wait). Two comic birds and a
// little helicopter, drawn procedurally by WP_Visitor.graphShader (hand-drawn outline boiling at 8 fps), drift
// around the waiting photo. Poke one with a fingertip (or click it in the Preview) -> burst + chime, it flies
// back in a moment later from somewhere else. Cost: 3 quads, a few vector ops per frame, only while dreaming.
import {HandInputData} from "InteractionKit.lspkg/Providers/HandInputData/HandInputData"
import {PreviewMouse} from "./WPMouse"
import {getQuadMesh} from "./WPSpriteKit"

const MAT: Material = requireAsset("../WorldPatch/Materials/WP_Visitor.mat") as Material
const KINDS = [0, 1, 0] // bird, helicopter, bird
const SIZE_CM = 17
const HIT_CM = 9
const POP_S = 0.45
const BACK_S = 2.2

interface Visitor {
  so: SceneObject
  tr: Transform
  mat: Material
  show: vec4
  kind: number
  ph: number
  rx: number
  ry: number
  sp: number
  popT: number
  backT: number
  pos: vec3
}

export class Visitors {
  private root: SceneObject
  private list: Visitor[] = []
  private hands = [HandInputData.getInstance().getHand("right"), HandInputData.getInstance().getHand("left")]
  private centre = new vec3(0, 0, 0)
  private right = new vec3(1, 0, 0)
  private t0 = 0
  private outT0 = -1
  private tips: vec3[] = [] // reused every frame
  private tmpS = new vec3(1, 1, 1)
  alive = false
  pops = 0
  onPop: (n: number) => void = null

  constructor(parent: SceneObject) {
    this.root = global.scene.createSceneObject("Visitors")
    this.root.setParent(parent)
    for (let i = 0; i < KINDS.length; i++) {
      const so = global.scene.createSceneObject("Visitor" + i)
      so.setParent(this.root)
      const v = so.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
      v.mesh = getQuadMesh()
      const mat = MAT.clone()
      v.mainMaterial = mat
      v.setRenderOrder(60 + i)
      const show = new vec4(0, 0, KINDS[i] === 1 ? 1 : 0.8 + 0.3 * i, i * 2.3)
      mat.mainPass.live = KINDS[i]
      mat.mainPass.show = show
      this.list.push({so, tr: so.getTransform(), mat, show, kind: KINDS[i], ph: i * 2.1, rx: 30 + 6 * i, ry: 14 + 4 * i, sp: 0.35 + 0.08 * i, popT: -1, backT: -1, pos: new vec3(0, 0, 0)})
    }
    this.root.enabled = false
  }

  /** Visitors gather around the waiting photo (which sits ~80 cm ahead of the capture pose). */
  start(cam: Transform): void {
    const f = cam.back
    this.centre = cam.getWorldPosition().add(f.uniformScale(72)).add(new vec3(0, 4, 0))
    const flat = new vec3(f.x, 0, f.z).normalize()
    this.right = new vec3(-flat.z, 0, flat.x)
    this.t0 = getTime()
    this.outT0 = -1
    this.pops = 0
    for (const v of this.list) {
      v.popT = -1
      v.backT = -1
    }
    this.root.enabled = true
    this.alive = true
  }

  stop(): void {
    if (this.alive && this.outT0 < 0) this.outT0 = getTime()
  }

  update(camRot: quat): void {
    if (!this.alive) return
    const now = getTime()
    const t = now - this.t0
    let fade = Math.min(1, t / 0.8)
    if (this.outT0 >= 0) {
      fade *= 1 - Math.min(1, (now - this.outT0) / 0.5)
      if (now - this.outT0 > 0.5) {
        this.alive = false
        this.root.enabled = false
        return
      }
    }
    // pokers: fingertips, or the Preview mouse while the button is down
    const tips = this.tips
    tips.length = 0
    for (const h of this.hands) if (h && h.isTracked()) tips.push(h.indexTip.position)
    const m = PreviewMouse.peek()
    const ray = m && m.down ? m.ray() : null
    for (const v of this.list) {
      // drift: a lazy figure-eight around the photo, birds faster than the helicopter
      const a = v.ph + t * v.sp * (v.kind === 1 ? 0.7 : 1)
      const x = Math.sin(a) * v.rx
      const y = Math.sin(a * 2) * v.ry * 0.5 + (v.kind === 1 ? 10 : 0)
      const z = Math.cos(a) * 8
      const r = this.right
      if (!v.pos) v.pos = new vec3(0, 0, 0)
      v.pos.x = this.centre.x + r.x * x + r.z * z
      v.pos.y = this.centre.y + r.y * x + y
      v.pos.z = this.centre.z + r.z * x - r.x * z
      v.tr.setWorldPosition(v.pos)
      v.tr.setWorldRotation(camRot)
      let scale = SIZE_CM
      let alpha = fade
      if (v.popT >= 0) {
        const k = (now - v.popT) / POP_S
        v.show.y = Math.min(1, k)
        scale *= 1 + 0.6 * Math.min(1, k)
        if (k >= 1) {
          v.popT = -1
          v.backT = now
          v.show.y = 0
          v.ph += 2.4 // comes back from elsewhere on its path
        }
      } else if (v.backT >= 0) {
        const k = (now - v.backT) / BACK_S
        alpha *= k < 0.6 ? 0 : (k - 0.6) / 0.4
        if (k >= 1) v.backT = -1
      } else if (fade > 0.5 && this.hit(v.pos, tips, ray)) {
        v.popT = now
        this.pops++
        if (this.onPop) this.onPop(this.pops)
        print("[WP] visitor popped (" + this.pops + ")")
      }
      v.show.x = alpha
      v.mat.mainPass.show = v.show
      this.tmpS.x = scale
      this.tmpS.y = scale
      this.tmpS.z = 1
      v.tr.setLocalScale(this.tmpS)
    }
  }

  private hit(p: vec3, tips: vec3[], ray: {start: vec3; dir: vec3}): boolean {
    for (const tp of tips) if (tp.distance(p) < HIT_CM) return true
    if (ray) {
      const w = p.sub(ray.start)
      const along = w.dot(ray.dir)
      if (along > 0 && w.sub(ray.dir.uniformScale(along)).length < HIT_CM) return true
    }
    return false
  }

  /** Editor/test: pop one visitor as if it was poked. */
  debugPop(i: number = 0): void {
    const v = this.list[i % this.list.length]
    if (v && v.popT < 0 && v.backT < 0) {
      v.popT = getTime()
      this.pops++
      if (this.onPop) this.onPop(this.pops)
    }
  }
}
