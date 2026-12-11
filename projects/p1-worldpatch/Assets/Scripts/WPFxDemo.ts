// Editor-only test bench for the GPU splat FX (reveal -> fingertip push + rainbow -> gather into the orb).
// Drop on a SceneObject, set `splat` to any small .ply/.spz, press play in the Preview. Does nothing on device
// or when `splat` is empty. Logs "[FXDEMO] <phase>" so tests can screenshot each phase.
import {WPSplatPatches} from "./WPSplatPatches"
import {Portals} from "./WPPortals"

@component
export class WPFxDemo extends BaseScriptComponent {
  @input
  @allowUndefined
  splat: GaussianSplattingAsset

  @input
  patches: WPSplatPatches

  @input
  camera: SceneObject

  @input
  loop: boolean = true

  @input
  @hint("0 = full cycle, 1 = hold reveal, 2 = hold touch, 3 = hold mid-gather, 4 = save as diorama, 5 = portal ring (for screenshots on a slow PC)")
  hold: number = 0

  private t0 = 0
  private phase = ""
  private patch: any = null
  private portals: Portals = null

  onAwake(): void {
    if (!global.deviceInfoSystem.isEditor() || !this.splat || !this.patches || !this.camera) return
    this.createEvent("UpdateEvent").bind(() => this.tick())
    this.t0 = getTime() + 1.0
  }

  private mark(p: string): void {
    if (this.phase === p) return
    this.phase = p
    print("[FXDEMO] " + p)
  }

  private tick(): void {
    const t = getTime() - this.t0
    if (t < 0) return
    const cam = this.camera.getTransform()
    if (this.hold === 5) {
      // portal shader check: open a portal ~2.4 m ahead so the floor ring is in view
      if (!this.portals) {
        this.portals = new Portals(this.getSceneObject())
        this.portals.create(cam.getWorldPosition().add(cam.back.uniformScale(260)).add(new vec3(0, 110, 0)))
        this.mark("portal")
      }
      this.portals.update(cam)
      return
    }
    if (!this.patch) {
      this.mark("reveal")
      this.patch = this.patches.addPatch(this.splat, {position: cam.getWorldPosition(), rotation: cam.getWorldRotation()}, 1, 1, 150, true, true)
      return
    }
    const fwd = cam.back // Lens camera looks down -Z: `back` is the view direction
    const eye = cam.getWorldPosition()
    if (this.hold === 1) return this.mark("hold-reveal")
    if (this.hold === 4) {
      if (t > 3.0 && this.phase === "reveal") {
        this.mark("diorama")
        const target = eye.add(fwd.uniformScale(62)).add(new vec3(0, -14, 0))
        this.patches.miniature(this.patch, target, 0.12, 2.4).then(() => this.mark("diorama-done"))
      }
      return
    }
    if (this.hold === 3) {
      if (this.phase !== "hold-gather") {
        this.mark("hold-gather")
        const orb = eye.add(fwd.uniformScale(55)).add(cam.up.uniformScale(-12))
        this.patches.gather(this.patch, orb, 1e6)
      }
      ;(this.patches as any).holdGather = 0.5
      return
    }
    const touching = this.hold === 2 ? t > 3.0 : t > 3.0 && t < 7.5
    if (touching) {
      this.mark("touch")
      const k = this.hold === 2 ? 0.5 + 0.5 * Math.sin(t * 0.8) : (t - 3.0) / 4.5
      const x = -45 + 90 * k
      const p = eye.add(fwd.uniformScale(85)).add(cam.right.uniformScale(x)).add(cam.up.uniformScale(-8 + 10 * Math.sin(k * 6.28)))
      this.patches.debugHands = [new vec4(p.x, p.y, p.z, 1), null]
    } else if (this.patches.debugHands) {
      this.patches.debugHands = [new vec4(0, 0, 0, 0), null]
    }
    if (this.hold === 0 && t > 8.0 && this.phase !== "gather" && this.phase !== "saved") {
      this.mark("gather")
      const orb = eye.add(fwd.uniformScale(55)).add(cam.up.uniformScale(-12))
      this.patches.gather(this.patch, orb, 2.2).then(() => this.mark("saved"))
    }
    if (this.loop && t > 12.0) {
      this.patches.clearAll()
      this.patch = null
      this.patches.debugHands = null
      this.phase = ""
      this.t0 = getTime() + 0.6
    }
  }
}
