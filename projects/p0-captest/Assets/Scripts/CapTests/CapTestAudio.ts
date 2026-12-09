// Test 11: play a generated SFX via AudioComponent.
@component
export class CapTestAudio extends BaseScriptComponent {
  onAwake() {
    try {
      const track = requireAsset("../../GeneratedSFX/captest_ping.wav") as AudioTrackAsset
      const audio = this.sceneObject.createComponent("Component.AudioComponent") as AudioComponent
      audio.audioTrack = track
      audio.setOnFinish(() => print("[CAPTEST audio] onFinish fired"))
      audio.play(1)
      print("[CAPTEST audio] play() called, isPlaying=" + audio.isPlaying() + " duration=" + audio.duration)
    } catch (e) {
      print("[CAPTEST audio] ERROR " + e)
    }
  }
}
