// Test 5: fetch https://httpbin.org/get via InternetModule.
@component
export class CapTestInternet extends BaseScriptComponent {
  private internetModule: InternetModule = require("LensStudio:InternetModule")

  onAwake() {
    print("[CAPTEST internet] isInternetAvailable=" + global.deviceInfoSystem.isInternetAvailable())
    this.run()
  }

  private async run() {
    const t0 = getTime()
    try {
      const res = await this.internetModule.fetch("https://httpbin.org/get", {method: "GET"})
      const body = await res.text()
      print("[CAPTEST internet] status=" + res.status + " ms=" + Math.round((getTime() - t0) * 1000) +
        " body=" + body.substring(0, 120).replace(/\n/g, " "))
    } catch (e) {
      print("[CAPTEST internet] ERROR " + e)
    }
  }
}
