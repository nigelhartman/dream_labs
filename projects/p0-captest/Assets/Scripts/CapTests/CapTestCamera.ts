// Test 7: CameraModule frames.
@component
export class CapTestCamera extends BaseScriptComponent {
  private cameraModule: CameraModule = require("LensStudio:CameraModule")
  private frames = 0

  onAwake() {
    this.createEvent("OnStartEvent").bind(() => this.start())
  }

  private start() {
    try {
      const req = CameraModule.createCameraRequest()
      req.cameraId = CameraModule.CameraId.Default_Color
      const tex = this.cameraModule.requestCamera(req)
      print("[CAPTEST camera] requestCamera ok tex=" + tex + " w=" + tex.getWidth() + " h=" + tex.getHeight())
      const provider = tex.control as CameraTextureProvider
      provider.onNewFrame.add(() => {
        this.frames++
        if (this.frames === 1 || this.frames === 30) {
          print("[CAPTEST camera] onNewFrame #" + this.frames + " " + tex.getWidth() + "x" + tex.getHeight())
        }
      })
    } catch (e) {
      print("[CAPTEST camera] ERROR " + e)
    }
    const d = this.createEvent("DelayedCallbackEvent") as DelayedCallbackEvent
    d.bind(() => print("[CAPTEST camera] frames after 3s=" + this.frames))
    d.reset(3)
  }
}
