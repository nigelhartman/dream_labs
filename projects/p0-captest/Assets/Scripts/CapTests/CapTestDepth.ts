// Test 8: DepthModule frames (Experimental API).
@component
export class CapTestDepth extends BaseScriptComponent {
  private frames = 0

  onAwake() {
    this.createEvent("OnStartEvent").bind(() => this.start())
  }

  private start() {
    try {
      const depthModule = require("LensStudio:DepthModule") as DepthModule
      const session = depthModule.createDepthFrameSession()
      session.onNewFrame.add((data: DepthFrameData) => {
        this.frames++
        if (this.frames === 1) print("[CAPTEST depth] onNewFrame #1 fired")
      })
      session.start()
      print("[CAPTEST depth] session started")
    } catch (e) {
      print("[CAPTEST depth] ERROR " + e)
    }
    const d = this.createEvent("DelayedCallbackEvent") as DelayedCallbackEvent
    d.bind(() => print("[CAPTEST depth] frames after 3s=" + this.frames))
    d.reset(3)
  }
}
