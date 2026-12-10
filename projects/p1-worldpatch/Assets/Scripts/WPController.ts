// WorldPatch v1 controller (team Waffle Vision).
// Press #1: listen (on-device ASR). Press #2: stop; exactly 1.0 s later capture the camera frame + pose,
// POST it with the prompt to the WorldPatch server, download the .spz and anchor it at the captured pose.

import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import {WORLDPATCH_KEY, WORLDPATCH_URL} from "./Secrets"
import {PatchClient, PatchResponse} from "./WPPatchClient"
import {CapturePose, WPSplatPatches} from "./WPSplatPatches"
import {WPStatusCard} from "./WPStatusCard"
import {WristState, WPWristButton} from "./WPWristButton"

const SFX_PRESS: AudioTrackAsset = requireAsset("../GeneratedSFX/wp_press.wav") as AudioTrackAsset
const SFX_STOP: AudioTrackAsset = requireAsset("../GeneratedSFX/wp_listen_stop.wav") as AudioTrackAsset
const SFX_SHUTTER: AudioTrackAsset = requireAsset("../GeneratedSFX/wp_shutter.wav") as AudioTrackAsset
const SFX_ERROR: AudioTrackAsset = requireAsset("../GeneratedSFX/wp_error.wav") as AudioTrackAsset

const DEFAULT_PROMPT = "turn this room into a lush jungle with glowing flowers"
const CAPTURE_DELAY_S = 1.0
const SERVER_TIMEOUT_S = 120
const MAX_SPLATS = 150000

enum Phase {
  Idle,
  Listening,
  WaitingCapture,
  Uploading,
  Loading,
  Done,
  Error
}

interface Capture {
  jpeg: Uint8Array
  snapshot: Texture
  pose: CapturePose
  poseSource: string
  texW: number
  texH: number
  fxCam: number // focal length in px at texW (0 = unknown)
  prompt: string
  tPress2: number
  tShutter: number
  snapMs: number
  encodeMs: number
}

const TAG = "[WP]"

@component
export class WPController extends BaseScriptComponent {
  @ui.label('<span style="color:#7dd3fc">WorldPatch v1 controller</span>')
  @input
  wrist: WPWristButton

  @input
  card: WPStatusCard

  @input
  patches: WPSplatPatches

  @input
  @hint("Smaller camera image side requested from CameraModule (px)")
  cameraSmallerSide: number = 756

  @input
  @hint("Editor-only test driver: auto-press Dream at 2 s and again at 5 s (same code path as a click). Keep OFF for device builds.")
  autoTestInEditor: boolean = false

  @input
  @hint("Editor test driver: number of dream cycles to run back to back")
  autoTestCycles: number = 1

  private autoTestLeft = 0

  private asr: AsrModule = require("LensStudio:AsrModule")
  private cameraModule: CameraModule = require("LensStudio:CameraModule")
  private internet: InternetModule = require("LensStudio:InternetModule")
  private client: PatchClient
  private isEditor = global.deviceInfoSystem.isEditor()

  private phase: Phase = Phase.Idle
  private flowId = 0
  private camTr: Transform
  private renderCam: Camera

  // ASR
  private asrRunning = false
  private committed = ""
  private partial = ""

  // Camera
  private camId: CameraModule.CameraId
  private camTex: Texture = null
  private camProvider: CameraTextureProvider = null
  private frameCount = 0
  private camSwitched = false
  private captureArmed = false
  private pendingPrompt = ""
  private pendingDefault = false
  private tPress2 = 0
  private lastCapture: Capture = null

  // Audio
  private sfx: {[k: string]: AudioComponent} = {}

  onAwake(): void {
    this.client = new PatchClient(this.internet, WORLDPATCH_URL, WORLDPATCH_KEY)
    this.camId = CameraModule.CameraId.Default_Color // device: fall back to Right_Color if no frames arrive
    this.makeSfx("press", SFX_PRESS, 0.7)
    this.makeSfx("stop", SFX_STOP, 0.7)
    this.makeSfx("shutter", SFX_SHUTTER, 0.9)
    this.makeSfx("error", SFX_ERROR, 0.6)
    this.createEvent("OnStartEvent").bind(() => this.onStart())
    this.createEvent("OnDestroyEvent").bind(() => this.stopAsr())
  }

  private makeSfx(key: string, track: AudioTrackAsset, vol: number): void {
    const a = this.sceneObject.createComponent("Component.AudioComponent") as AudioComponent
    a.audioTrack = track
    a.volume = vol
    this.sfx[key] = a
  }

  private play(key: string): void {
    const a = this.sfx[key]
    if (!a) return
    try {
      if (a.isPlaying()) a.stop(false)
      a.play(1)
    } catch (e) {
      print(TAG + " audio " + key + " failed: " + e)
    }
  }

  private onStart(): void {
    for (const k in this.sfx) this.sfx[k].playbackMode = Audio.PlaybackMode.LowLatency
    const finder = WorldCameraFinderProvider.getInstance()
    this.camTr = finder.getTransform()
    this.renderCam = finder.getComponent()
    this.wrist.onPress.add((src) => this.onPress("wrist/" + src))
    this.wrist.onLongPress.add(() => this.clearAll())
    this.card.onDream.add((src) => this.onPress("dock/" + src))
    this.card.onRetry.add(() => this.retry())
    if (this.isEditor && this.autoTestInEditor) {
      this.autoTestLeft = Math.max(1, this.autoTestCycles)
      this.autoTestCycle()
    }
    this.ensureCamera() // request the camera at lens start, before ASR/internet are used
    this.after(3.0, () => {
      print(TAG + " camera frames after 3 s: " + this.frameCount)
      if (this.frameCount === 0 && !this.isEditor) this.switchCamera()
    })
    print(TAG + " ready (editor=" + this.isEditor + ", server configured=" + (WORLDPATCH_URL.length > 8) + ")")
  }

  /** Editor-only: press, wait 3 s, press again (same path as a click). Re-armed after each Done/Error. */
  private autoTestCycle(): void {
    if (this.autoTestLeft <= 0) return
    this.autoTestLeft--
    print(TAG + " AUTOTEST cycle (" + this.autoTestLeft + " left): press #1 in 2 s, press #2 in 5 s")
    this.after(2.0, () => this.onPress("autotest"))
    this.after(5.0, () => this.onPress("autotest"))
  }

  // ---------------------------------------------------------------- input

  private onPress(src: string): void {
    print(TAG + " press via " + src + " in phase " + Phase[this.phase])
    switch (this.phase) {
      case Phase.Idle:
      case Phase.Done:
      case Phase.Error:
        this.startListening()
        break
      case Phase.Listening:
        this.stopListening()
        break
      default:
        // busy: ignore, but give feedback
        this.play("press")
        break
    }
  }

  private clearAll(): void {
    const n = this.patches.clearAll()
    print(TAG + " clear all (" + n + " patches)")
    this.play("stop")
    if (this.phase === Phase.Idle || this.phase === Phase.Done || this.phase === Phase.Error) {
      this.card.showInfo("Cleared", n > 0 ? "Removed " + n + " patch" + (n === 1 ? "" : "es") + "." : "Nothing to clear.")
    }
  }

  // ---------------------------------------------------------------- listening

  private startListening(): void {
    this.flowId++
    this.phase = Phase.Listening
    this.committed = ""
    this.partial = ""
    this.play("press")
    this.wrist.setState(WristState.Listening)
    this.card.showListening()
    this.card.setDockLabel("Stop")
    this.ensureCamera() // warm the camera so a frame is ready 1 s after press #2
    this.startAsr()
  }

  private startAsr(): void {
    try {
      const options = AsrModule.AsrTranscriptionOptions.create()
      options.silenceUntilTerminationMs = 1500
      options.mode = AsrModule.AsrMode.HighAccuracy
      options.onTranscriptionUpdateEvent.add((e) => {
        if (this.phase !== Phase.Listening) return
        if (e.isFinal) {
          const t = e.text.trim()
          if (t.length > 0) this.committed = (this.committed + " " + t).trim()
          this.partial = ""
        } else {
          this.partial = e.text.trim()
        }
        this.card.setTranscript(this.currentTranscript())
      })
      options.onTranscriptionErrorEvent.add((code) => {
        print(TAG + " ASR error code " + code)
      })
      this.asr.startTranscribing(options)
      this.asrRunning = true
      print(TAG + " ASR started")
    } catch (e) {
      this.asrRunning = false
      print(TAG + " ASR unavailable: " + e)
    }
  }

  private stopAsr(): void {
    if (!this.asrRunning) return
    this.asrRunning = false
    try {
      this.asr.stopTranscribing().then(
        () => print(TAG + " ASR stopped"),
        (e) => print(TAG + " ASR stop error: " + e)
      )
    } catch (e) {
      print(TAG + " ASR stop threw: " + e)
    }
  }

  private currentTranscript(): string {
    return (this.committed + " " + this.partial).trim()
  }

  private stopListening(): void {
    this.tPress2 = getTime()
    const transcript = this.currentTranscript()
    this.stopAsr()
    this.play("stop")
    this.pendingDefault = transcript.length === 0
    this.pendingPrompt = this.pendingDefault ? DEFAULT_PROMPT : transcript
    print(TAG + " prompt: \"" + this.pendingPrompt + "\"" + (this.pendingDefault ? " (default, no speech)" : ""))
    this.phase = Phase.WaitingCapture
    this.wrist.setState(WristState.Busy)
    this.card.showPrompt(this.pendingPrompt, this.pendingDefault)
    this.card.setDockLabel("…")

    const myFlow = this.flowId
    this.after(CAPTURE_DELAY_S, () => {
      if (myFlow !== this.flowId || this.phase !== Phase.WaitingCapture) return
      if (this.frameCount > 0) {
        // Camera is streaming: freeze the most recent frame right now (exactly 1.0 s after press #2).
        this.doCapture()
        return
      }
      this.captureArmed = true // camera not streaming yet: capture the first frame that arrives
      // Watchdog: no frame within 2 s -> error
      this.after(2.0, () => {
        if (myFlow === this.flowId && this.captureArmed) {
          this.captureArmed = false
          this.switchCamera()
          this.fail("No camera frames (" + this.frameCount + "). Turn on Extended Permissions in the SPECS app, then tap to retry.")
        }
      })
    })
  }

  // ---------------------------------------------------------------- camera

  private ensureCamera(): void {
    if (this.camTex) return
    try {
      const req = CameraModule.createCameraRequest()
      req.cameraId = this.camId
      // SPECS device max is 756 ("Requested dimension (1024) is larger than max supported (756)")
      req.imageSmallerDimension = Math.min(this.cameraSmallerSide, 756)
      try {
        this.camTex = this.cameraModule.requestCamera(req)
      } catch (e1) {
        print(TAG + " camera request with size failed (" + e1 + "), retrying with default size")
        const req2 = CameraModule.createCameraRequest()
        req2.cameraId = this.camId
        this.camTex = this.cameraModule.requestCamera(req2)
      }
      this.camProvider = this.camTex.control as CameraTextureProvider
      this.camProvider.onNewFrame.add(() => this.onCameraFrame())
      print(TAG + " camera requested (id " + this.camId + ")")
    } catch (e) {
      print(TAG + " camera request failed: " + e)
      this.camTex = null
    }
  }

  /** No frames from the current camera id: try the other colour camera once. */
  private switchCamera(): void {
    if (this.camSwitched) return
    this.camSwitched = true
    this.camId = this.camId === CameraModule.CameraId.Default_Color ? CameraModule.CameraId.Right_Color : CameraModule.CameraId.Default_Color
    this.camTex = null
    this.camProvider = null
    print(TAG + " no camera frames, switching to camera id " + this.camId)
    this.ensureCamera()
  }

  private onCameraFrame(): void {
    this.frameCount++
    if (!this.captureArmed) return
    this.captureArmed = false
    this.doCapture()
  }

  /** Camera pose at the shutter moment. On device, the colour camera's extrinsic offset is applied to the head pose. */
  private captureCameraPose(): {pose: CapturePose; source: string} {
    const headPos = this.camTr.getWorldPosition()
    const headRot = this.camTr.getWorldRotation()
    let pos = headPos
    let source = "render-camera (head) pose"
    if (!this.isEditor) {
      try {
        const dc = global.deviceInfoSystem.getTrackingCameraForId(this.camId)
        const off = dc.pose.multiplyPoint(vec3.zero())
        const axisZ = dc.pose.multiplyDirection(new vec3(0, 0, 1))
        print(TAG + " device cam extrinsic offset=" + off + " |off|=" + off.length.toFixed(2) + " camZ(dev)=" + axisZ)
        if (off.length > 0.01 && off.length < 20) {
          pos = this.camTr.getWorldTransform().multiplyPoint(off)
          source = "head rotation + colour-camera extrinsic position"
        }
      } catch (e) {
        print(TAG + " extrinsics unavailable: " + e)
      }
    }
    return {pose: {position: pos, rotation: headRot}, source}
  }

  /** Focal length (px) of the captured image at its own width; 0 if unknown. */
  private estimateFocalPx(w: number, h: number): number {
    try {
      const dc = global.deviceInfoSystem.getTrackingCameraForId(this.camId)
      const fx = dc.focalLength.x * (w / Math.max(1, dc.resolution.x))
      print(
        TAG + " device cam intrinsics f=" + dc.focalLength + " c=" + dc.principalPoint + " res=" + dc.resolution +
          " -> fx@" + w + "=" + fx.toFixed(1)
      )
      if (fx > 0.3 * w && fx < 2.5 * w) return fx
    } catch (e) {
      print(TAG + " intrinsics unavailable: " + e)
    }
    // Fallback (Preview): assume the frame matches the render camera's vertical FOV.
    const fov = this.renderCam.fov
    const fy = (h * 0.5) / Math.tan(fov * 0.5)
    print(TAG + " render cam fov=" + ((fov * 180) / Math.PI).toFixed(1) + "deg -> f=" + fy.toFixed(1) + "px (fallback)")
    return fy
  }

  private doCapture(): void {
    const myFlow = this.flowId
    const tShutter = getTime()
    const {pose, source} = this.captureCameraPose()
    this.play("shutter")
    this.card.flashNow()

    // Freeze this exact frame (the camera texture keeps updating in place).
    const tSnap = getTime()
    let snap: Texture = this.camTex
    try {
      snap = ProceduralTextureProvider.createFromTexture(this.camTex)
    } catch (e) {
      print(TAG + " snapshot copy failed, encoding live texture: " + e)
    }
    const snapMs = (getTime() - tSnap) * 1000
    const w = snap.getWidth()
    const h = snap.getHeight()
    this.card.setThumbnail(snap)
    this.card.setStage("Capturing")
    print(
      TAG + " shutter " + ((tShutter - this.tPress2) * 1000).toFixed(0) + " ms after press #2, frame " + w + "x" + h +
        ", pose " + pose.position + " (" + source + ")"
    )

    const tEnc = getTime()
    Base64.encodeTextureAsync(
      snap,
      (b64) => {
        if (myFlow !== this.flowId) return
        const jpeg = Base64.decode(b64)
        const cap: Capture = {
          jpeg,
          snapshot: snap,
          pose,
          poseSource: source,
          texW: w,
          texH: h,
          fxCam: this.estimateFocalPx(w, h),
          prompt: this.pendingPrompt,
          tPress2: this.tPress2,
          tShutter,
          snapMs,
          encodeMs: (getTime() - tEnc) * 1000
        }
        this.lastCapture = cap
        print(TAG + " jpeg " + (jpeg.length / 1024).toFixed(0) + " KB, snapshot " + snapMs.toFixed(0) + " ms, encode " + cap.encodeMs.toFixed(0) + " ms")
        this.upload(cap)
      },
      () => {
        if (myFlow !== this.flowId) return
        this.fail("Could not encode the camera frame to JPEG.")
      },
      CompressionQuality.HighQuality,
      EncodingType.Jpg
    )
  }

  // ---------------------------------------------------------------- server + splat

  private retry(): void {
    if (this.phase !== Phase.Error) return
    if (!this.lastCapture) {
      this.startListening()
      return
    }
    this.flowId++
    print(TAG + " retry with the same capture")
    this.play("press")
    this.wrist.setState(WristState.Busy)
    this.card.showPrompt(this.lastCapture.prompt, false)
    this.card.setThumbnail(this.lastCapture.snapshot)
    this.upload(this.lastCapture)
  }

  private async upload(cap: Capture): Promise<void> {
    const myFlow = this.flowId
    this.phase = Phase.Uploading
    this.card.setStage("Dreaming")
    const tPost = getTime()
    let json: PatchResponse
    let uploadBytes = 0
    try {
      const r = await this.withTimeout(
        this.client.postPatch({jpeg: cap.jpeg, prompt: cap.prompt, maxSplats: MAX_SPLATS, focalPx: cap.fxCam}),
        SERVER_TIMEOUT_S,
        "The dream server did not answer within " + SERVER_TIMEOUT_S + " s."
      )
      json = r.json
      uploadBytes = r.uploadBytes
    } catch (e) {
      if (myFlow === this.flowId) this.fail(this.errText(e))
      return
    }
    if (myFlow !== this.flowId) return
    const roundtripS = getTime() - tPost
    const serverS = json.timings_s && json.timings_s.total ? json.timings_s.total : 0

    // Download + decode
    this.phase = Phase.Loading
    this.card.setStage("Downloading")
    const tDl = getTime()
    let bytes: Uint8Array
    try {
      bytes = await this.withTimeout(this.client.downloadBytes(json.spz_url), 45, "Splat download timed out.")
    } catch (e) {
      if (myFlow === this.flowId) this.fail(this.errText(e))
      return
    }
    if (myFlow !== this.flowId) return
    const dlMs = (getTime() - tDl) * 1000
    this.card.setStage("Unfolding")
    let asset: GaussianSplattingAsset
    let decodeMs = 0
    try {
      const r = await this.patches.decodeSplat(bytes)
      asset = r.asset
      decodeMs = r.ms
    } catch (e) {
      if (myFlow === this.flowId) this.fail(this.errText(e))
      return
    }
    if (myFlow !== this.flowId) return

    // Placement: lateral rescale if the server's focal differs from the capture's; reveal pivot at the bounds' depth centre.
    let kx = 1
    let ky = 1
    const intr = json.intrinsics
    if (intr && cap.fxCam > 0 && intr.width > 0 && intr.height > 0) {
      // k = (f_splat / size_splat) / (f_cam / size_cam), per axis (square pixels: fy_cam = fx_cam)
      kx = intr.fx / intr.width / (cap.fxCam / cap.texW)
      ky = intr.fy / intr.height / (cap.fxCam / cap.texH)
    }
    let depthCm = 250
    if (json.bounds_m && json.bounds_m.min && json.bounds_m.max) {
      depthCm = Math.max(50, Math.min(800, ((json.bounds_m.min[2] + json.bounds_m.max[2]) / 2) * 100))
    }
    this.patches.addPatch(asset, cap.pose, kx, ky, depthCm)

    const total = getTime() - cap.tPress2
    const t = json.timings_s || {}
    const timingLine =
      "capture " + ((cap.tShutter - cap.tPress2) * 1000).toFixed(0) + "ms (snap " + cap.snapMs.toFixed(0) + " + enc " + cap.encodeMs.toFixed(0) +
      "ms, " + (cap.jpeg.length / 1024).toFixed(0) + "KB) | post roundtrip " + roundtripS.toFixed(1) + "s = server " + serverS.toFixed(1) +
      "s (edit " + (t.edit || 0).toFixed(1) + " sharp " + (t.sharp || 0).toFixed(1) + ") + upload/net ~" + Math.max(0, roundtripS - serverS).toFixed(1) +
      "s (" + (uploadBytes / 1024).toFixed(0) + "KB) | download " + dlMs.toFixed(0) + "ms (" + (bytes.length / 1024).toFixed(0) + "KB) | decode " +
      decodeMs.toFixed(0) + "ms | total " + total.toFixed(1) + "s"
    print(TAG + " TIMINGS " + timingLine)
    print(
      TAG + " patch " + json.id + " splats=" + (json.splat_count || "?") + " k=(" + kx.toFixed(3) + "," + ky.toFixed(3) + ") depth=" +
        depthCm.toFixed(0) + "cm pose=" + cap.poseSource + " effective_prompt=\"" + (json.effective_prompt || "") + "\""
    )

    this.phase = Phase.Done
    this.wrist.setState(WristState.Done)
    this.card.showDone(
      cap.prompt,
      "server " + serverS.toFixed(0) + " s · total " + total.toFixed(0) + " s · " + this.patches.count + "/3 patches"
    )
    this.card.setDockLabel("Dream")
    print(TAG + " live patches: " + this.patches.count)
    if (this.autoTestLeft > 0) this.after(2.0, () => this.autoTestCycle())
  }

  private fail(msg: string): void {
    print(TAG + " ERROR " + msg)
    this.phase = Phase.Error
    this.captureArmed = false
    this.stopAsr()
    this.play("error")
    this.wrist.setState(WristState.Error)
    this.card.showError(msg)
    this.card.setDockLabel("Dream")
    if (this.autoTestLeft > 0) this.after(3.0, () => this.autoTestCycle())
  }

  private errText(e: any): string {
    const s = e && e.message ? e.message : String(e)
    return s.length > 180 ? s.substring(0, 180) + "…" : s
  }

  // ---------------------------------------------------------------- utils

  private after(seconds: number, fn: () => void): void {
    const ev = this.createEvent("DelayedCallbackEvent") as DelayedCallbackEvent
    ev.bind(() => {
      this.removeEvent(ev)
      fn()
    })
    ev.reset(seconds)
  }

  private withTimeout<T>(p: Promise<T>, seconds: number, msg: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      let done = false
      const ev = this.createEvent("DelayedCallbackEvent") as DelayedCallbackEvent
      ev.bind(() => {
        if (done) return
        done = true
        reject(new Error(msg))
      })
      ev.reset(seconds)
      p.then(
        (v) => {
          if (done) return
          done = true
          this.removeEvent(ev)
          resolve(v)
        },
        (e) => {
          if (done) return
          done = true
          this.removeEvent(ev)
          reject(e)
        }
      )
    })
  }
}
