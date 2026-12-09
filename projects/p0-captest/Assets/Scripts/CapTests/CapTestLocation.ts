require("LensStudio:RawLocationModule")

// Test 10: GeoLocation current position.
@component
export class CapTestLocation extends BaseScriptComponent {
  onAwake() {
    this.createEvent("OnStartEvent").bind(() => this.start())
  }

  private start() {
    try {
      const svc = GeoLocation.createLocationService()
      svc.accuracy = GeoLocationAccuracy.Navigation
      svc.getCurrentPosition(
        (p: GeoPosition) =>
          print("[CAPTEST location] lat=" + p.latitude + " lon=" + p.longitude + " acc=" + p.horizontalAccuracy),
        (err: string) => print("[CAPTEST location] ERROR " + err)
      )
      print("[CAPTEST location] getCurrentPosition requested")
    } catch (e) {
      print("[CAPTEST location] ERROR " + e)
    }
  }
}
