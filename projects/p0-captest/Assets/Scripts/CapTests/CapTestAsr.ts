// Test 9: ASR transcription start.
@component
export class CapTestAsr extends BaseScriptComponent {
  onAwake() {
    this.createEvent("OnStartEvent").bind(() => this.start())
  }

  private start() {
    try {
      const asrModule = require("LensStudio:AsrModule") as AsrModule
      const options = AsrModule.AsrTranscriptionOptions.create()
      options.silenceUntilTerminationMs = 1500
      options.mode = AsrModule.AsrMode.HighAccuracy
      options.onTranscriptionUpdateEvent.add((e: AsrModule.TranscriptionUpdateEvent) => {
        print("[CAPTEST asr] update final=" + e.isFinal + " text=" + e.text)
      })
      options.onTranscriptionErrorEvent.add((code: AsrModule.AsrStatusCode) => {
        print("[CAPTEST asr] ERROR code=" + code)
      })
      asrModule.startTranscribing(options)
      print("[CAPTEST asr] startTranscribing called (no throw)")
    } catch (e) {
      print("[CAPTEST asr] ERROR " + e)
    }
  }
}
