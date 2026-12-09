import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"

const WorldQueryModule = require("LensStudio:WorldQueryModule") as WorldQueryModule

// Test 4: World Query hit test from camera into the preview room.
@component
export class CapTestWorldQuery extends BaseScriptComponent {
  private session: HitTestSession
  private frame = 0
  private logged = 0

  onAwake() {
    try {
      const options = HitTestSessionOptions.create()
      options.filter = true
      try {
        ;(options as any).classification = true
      } catch (e) {
        print("[CAPTEST worldquery] classification option failed: " + e)
      }
      this.session = WorldQueryModule.createHitTestSessionWithOptions(options)
      this.session.start()
      print("[CAPTEST worldquery] session started")
    } catch (e) {
      print("[CAPTEST worldquery] ERROR creating session: " + e)
      return
    }
    this.createEvent("UpdateEvent").bind(() => this.tick())
  }

  private tick() {
    this.frame++
    if (this.frame % 30 !== 0 || this.logged >= 6) return
    const cam = WorldCameraFinderProvider.getInstance().getTransform()
    const start = cam.getWorldPosition()
    const fwd = cam.back // camera looks down -Z; transform.back = -Z direction
    const dirs: [string, vec3][] = [
      ["forward", fwd],
      ["down", fwd.add(new vec3(0, -1.5, 0)).normalize()],
    ]
    for (const [name, d] of dirs) {
      const end = start.add(d.uniformScale(1000))
      this.session.hitTest(start, end, (r: WorldQueryHitTestResult) => {
        this.logged++
        if (!r) {
          print("[CAPTEST worldquery] " + name + " NO HIT (start=" + start + ")")
          return
        }
        print(
          "[CAPTEST worldquery] " + name + " HIT pos=" + r.position + " normal=" + r.normal +
            " class=" + (r as any).classification
        )
      })
    }
  }
}
