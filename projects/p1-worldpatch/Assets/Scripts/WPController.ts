// WorldPatch v1 controller (team Waffle Vision).
// Press #1: listen (on-device ASR). Press #2: stop; exactly 1.0 s later capture the camera frame + pose,
// POST it with the prompt to the WorldPatch server, download the .spz and anchor it at the captured pose.

import {SkipHold} from "./WPSkipHold"
import {VoiceOrb} from "./WPVoiceOrb"
import {PreviewMouse} from "./WPMouse"
import {Visitors} from "./WPVisitors"
import {StageFx} from "./WPStageFx"
import {HandInputData} from "InteractionKit.lspkg/Providers/HandInputData/HandInputData"
import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import {DreamFx, FxIntrinsics} from "./WPDreamFx"
import {DreamIntro} from "./WPIntro"
import {WORLDPATCH_KEY, WORLDPATCH_URL} from "./Secrets"
import {PatchClient, PatchResponse, buildMultipart} from "./WPPatchClient"
import {CapturePose, Patch, WPSplatPatches} from "./WPSplatPatches"
import {Portal, Portals} from "./WPPortals"
import {WPStatusCard} from "./WPStatusCard"
import {WristState, WPWristButton} from "./WPWristButton"

const SFX_PRESS: AudioTrackAsset = requireAsset("../GeneratedSFX/wp_press.wav") as AudioTrackAsset
const SFX_STOP: AudioTrackAsset = requireAsset("../GeneratedSFX/wp_listen_stop.wav") as AudioTrackAsset
const USE_STILL_FIRST = false // v2.9.1: the CaptureSession still crashed the lens natively on device (12-10); stream frame path is proven
const STILL_SMALLER_SIDE = 1512 // ~2016x1512: 4x the pixels of the 756 stream, still quick to encode/upload
const SFX_WHOOSH: AudioTrackAsset = requireAsset("../GeneratedSFX/wp_whoosh.wav") as AudioTrackAsset
const SFX_SHUTTER: AudioTrackAsset = requireAsset("../GeneratedSFX/wp_shutter.wav") as AudioTrackAsset
const SFX_ERROR: AudioTrackAsset = requireAsset("../GeneratedSFX/wp_error.wav") as AudioTrackAsset
const MUSIC: AudioTrackAsset = requireAsset("../GeneratedSFX/music_dreamy_ambient_80k.mp3") as AudioTrackAsset // Pixabay, see MUSIC-CREDITS.md
const MUSIC_VOL_TUTORIAL = 0.32
const SKIP_HOLD_S = 2 // hold the pinch this long to skip the intro
const MUSIC_VOL_BACKGROUND = 0.05 // 12-11: quieter, the echo canceller garbles speech over music
const SFX_SAVED: AudioTrackAsset = requireAsset("../GeneratedSFX/dream_saved.wav") as AudioTrackAsset
const SFX_GATHER: AudioTrackAsset = requireAsset("../GeneratedSFX/dream_gather.wav") as AudioTrackAsset
const SFX_TWEAK: AudioTrackAsset = requireAsset("../GeneratedSFX/tweak_open.wav") as AudioTrackAsset
const AMB_NATURE: AudioTrackAsset = requireAsset("../GeneratedSFX/amb_nature.wav") as AudioTrackAsset
const AMB_CITY: AudioTrackAsset = requireAsset("../GeneratedSFX/amb_city.wav") as AudioTrackAsset
const AMB_BAR: AudioTrackAsset = requireAsset("../GeneratedSFX/amb_bar.wav") as AudioTrackAsset
// night polish: background bed picked from the dream sentence (first match wins: bar > nature > city)
const AMB_WORDS: [string, string[]][] = [
  ["bar", ["bar", "pub", "cafe", "café", "party", "club", "beer", "cocktail", "restaurant", "disco", "festival", "concert", "friends", "dance"]],
  ["nature", ["park", "forest", "tree", "flower", "garden", "beach", "jungle", "lake", "river", "mountain", "snow", "nature", "field", "sea", "ocean", "rain", "grass", "bird", "island", "waterfall", "meadow"]],
  ["city", ["city", "street", "car", "building", "tower", "traffic", "neon", "skyline", "shop", "market", "train", "metro", "cyber", "bus", "bridge", "town", "square"]]
]
const AMB_VOL = 0.22
const SAVE_HOLD_S = 0.9 // pinch held this long saves the dream as a diorama
const SFX_TUTORIAL: AudioTrackAsset = requireAsset("../GeneratedSFX/tutorial_intro.mp3") as AudioTrackAsset
// Live mode: no watch. The mic streams to the server (Parakeet); saying "I dream of ..." starts a dream,
// a pause ends it, then a 5 s countdown takes the photo.
const LIVE_MODE = true
const DEMO_DREAM_S = 7 // editor demo: how long the waiting photo stays up (play with it)
const DEMO_SAVE_AFTER_S = 30 // editor demo autotest fallback (the auto diorama at AUTO_DIORAMA_S normally comes first)
const AUTO_DIORAMA_S = 20 // the miniature copy appears by itself this long after the dream is shown (pinch-hold = sooner)
// Splat performance benchmark (12-11 night): set true for ONE device run, then back to false.
const BENCH_MODE = false
// jobs = server /files/<job>.spz; nosort = GaussianSplattingVisual.skipSorting (files "-far" are pre-sorted back-to-front)
// bench v3 (12-11 night): old production thinning vs. server budget selection, same garden scene
const BENCH_STEPS: {jobs: string[]; nosort: boolean; label: string}[] = [
  {jobs: [], nosort: false, label: "empty"},
  {jobs: ["b3-prod300k"], nosort: false, label: "OLD method 182k (pred 285 ms)"},
  {jobs: ["b3-budget50"], nosort: false, label: "NEW 50 ms budget (234k)"},
  {jobs: ["b3-budget65"], nosort: false, label: "NEW 65 ms budget (371k)"},
  {jobs: ["b3-budget80"], nosort: false, label: "NEW 80 ms budget (507k)"},
  {jobs: ["b3-budget65", "b3-budget50"], nosort: false, label: "two dreams 65+50 ms"}
]
const LIVE_CHUNK_S = 0.5

const DEFAULT_PROMPT = "turn this room into a lush jungle with glowing flowers"
const CAPTURE_DELAY_S = 5.0 // countdown ring: lower your arms, look at the spot, hold still
const SERVER_TIMEOUT_S = 120
const MAX_SPLATS = 100000 // hard cap (12-11 day: was 600k; the 65 ms budget gave ~250-500k). Server keeps the best 100k by picture value per ms
// Predicted SPECS frame time budget for one dream in view (cost model from the 12-11 on-device bench:
// ms = 21.9 + 1.86 * overdraw + 78.7 * Msplats). 65 ms ~ 15 fps; old grid thinning was ~285 ms (3.5 fps).
// OFFLINE_DEMO: no server needed, also on the glasses. After the intro: a 5 s scripted voice moment (wake -> words ->
// "a summer garden with a fountain"), the countdown photo with the real camera, then the bundled demo splat to touch,
// swipe and pinch-save. Live ASR chunks still try the server and fail quietly. Set false for the real server flow.
const OFFLINE_DEMO = false
const PERF_BUDGET_MS = 40 // 12-11 day: was 65 (~15 fps); 40 ~ 25 fps predicted. With the 100k cap the count part is only ~8 ms
// Image edit model (12-11 A/B, see knowledge/IMAGE-EDIT-MODELS.md). "" = server default (gemini-2.5-flash-image).
// "google/gemini-nano-banana-3": edit ~5 s instead of ~8 s and great full indoor swaps, but outdoors it tends to replace
// the whole place; 2.5 keeps the street recognisable (docs/pitch/prompt_test_grid.jpg). Default stays 2.5.
const EDIT_MODEL = ""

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
  audio: Uint8Array // WAV of the spoken prompt (null = none); server transcribes it in English
  tPress2: number
  tShutter: number
  snapMs: number
  encodeMs: number
  path: string // "stream" | "captureSession" | "preCapture"
  note: string // shown on the card, e.g. "(photo from start)"
  portal?: Portal
}

interface PreCapture {
  snap: Texture
  pose: CapturePose
  source: string
  t: number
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

  @input
  @allowUndefined
  @hint("Editor-only demo: with a small splat here, Preview skips the dream server and 'dreams' this splat, so all 6 steps run on a laptop (mouse = fingertip). Ignored on device.")
  demoSplat: GaussianSplattingAsset

  @input
  @hint("Show the camera/ASR diagnostics line above the status card")
  showDebug: boolean = true

  @input
  @hint("Editor test: ignore fresh stream frames after press #2 so the photo-from-start fallback runs. Keep OFF.")
  testPreCaptureInEditor: boolean = false

  @input
  @allowUndefined
  @hint("Microphone Audio asset: records the spoken prompt so the server can transcribe it in English (Whisper)")
  micTrack: AudioTrackAsset

  private autoTestLeft = 0

  private asr: AsrModule = require("LensStudio:AsrModule")
  private cameraModule: CameraModule = require("LensStudio:CameraModule")
  private internet: InternetModule = require("LensStudio:InternetModule")
  private intro: DreamIntro = null
  private liveLevel = 0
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
  private lastFrameT = -1
  private frameTimes: number[] = []
  private framesAtPress1 = 0
  private framesAtPress2 = 0
  private lastCamError = ""
  private capPath = ""
  private preCapture: PreCapture = null
  private portals: Portals
  private flowPortal: Portal = null
  private stillToken = 0
  private asrState = "off"
  private dbgNextT = 0
  private pendingPrompt = ""
  private pendingDefault = false
  private tPress2 = 0
  private lastCapture: Capture = null

  // Microphone recording (server-side English ASR)
  private mic: MicrophoneAudioProvider = null
  private micOn = false
  private micChunks: Float32Array[] = []
  private micSamples = 0
  private micRate = 16000
  private micBuf: Float32Array = null
  private pendingAudio: Uint8Array = null

  private fx: DreamFx

  // Audio
  private sfx: {[k: string]: AudioComponent} = {}

  onAwake(): void {
    this.client = new PatchClient(this.internet, WORLDPATCH_URL, WORLDPATCH_KEY)
    this.camId = CameraModule.CameraId.Default_Color // device: fall back to Right_Color if no frames arrive
    this.makeSfx("press", SFX_PRESS, 0.7)
    this.makeSfx("stop", SFX_STOP, 0.7)
    this.makeSfx("shutter", SFX_SHUTTER, 0.9)
    this.makeSfx("whoosh", SFX_WHOOSH, 0.45) // 12-11: soft air swish, was too loud
    this.makeSfx("error", SFX_ERROR, 0.6)
    this.makeSfx("tutorial", SFX_TUTORIAL, 1.0)
    this.makeSfx("music", MUSIC, 0)
    this.makeSfx("saved", SFX_SAVED, 0.9)
    this.makeSfx("gather", SFX_GATHER, 0.7)
    this.makeSfx("tweak", SFX_TWEAK, 0.6)
    this.makeSfx("amb_nature", AMB_NATURE, 0)
    this.makeSfx("amb_city", AMB_CITY, 0)
    this.makeSfx("amb_bar", AMB_BAR, 0)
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
    for (const k in this.sfx) this.sfx[k].playbackMode = k === "tutorial" || k === "music" || k.indexOf("amb_") === 0 ? Audio.PlaybackMode.LowPower : Audio.PlaybackMode.LowLatency
    this.startMusic()
    const finder = WorldCameraFinderProvider.getInstance()
    this.camTr = finder.getTransform()
    this.renderCam = finder.getComponent()
    // Push-to-talk on the wrist: hold = listen, release = dream. A quick tap without words clears.
    this.wrist.onDown.add((src) => this.onWristDown(src))
    this.wrist.onUp.add((held) => this.onWristUp(held))
    this.card.getSceneObject().enabled = false // no floating window: wrist + head-locked caption only
    this.card.onDream.add((src) => this.onPress("dock/" + src))
    this.card.onRetry.add(() => this.retry())
    this.mouse = PreviewMouse.get(this)
    if (this.autoRun) {
      this.autoTestLeft = Math.max(1, this.autoTestCycles)
      if (!this.demo) this.autoTestCycle() // demo: the cycle starts when the intro ends (endTutorial)
    }
    this.ensureCamera() // request the camera at lens start, before ASR/internet are used
    this.after(3.0, () => {
      print(TAG + " camera frames after 3 s: " + this.frameCount)
      if (this.frameCount === 0 && !this.isEditor) {
        this.lastCamError = "0 frames after 3 s on " + this.camName(this.camId)
        this.switchCamera()
      }
    })
    this.fx = new DreamFx(this.sceneObject)
    if (this.camTex) this.fx.setCameraTexture(this.camTex)
    this.portals = new Portals(this.sceneObject)
    // from "I dream ..." until the new dream lands: older splats fade, only the target portal's outline shows
    this.portals.dreamFocus = () =>
      this.phase === Phase.Listening
        ? this.portals.inside(this.camTr.getWorldPosition())
        : this.phase === Phase.WaitingCapture || this.phase === Phase.Uploading || this.phase === Phase.Loading
          ? this.flowPortal
          : false
    this.portals.hideAllSplats = () => this.phase === Phase.Listening
    this.portals.applyVis = (p) => {
      if (p.patch) this.patches.setVisibility(p.patch, p.vis)
    }
    this.portals.onSwipe = (p, dir) => this.swipeDesign(p, dir)
    this.portals.blockSwipe = () => this.phase === Phase.Listening || this.wristHeld
    this.createEvent("UpdateEvent").bind(() => {
      this.guard("fx", () => this.fx.update())
      this.guard("portals", () => this.portals.update(this.camTr))
      this.guard("debug", () => this.updateDebug())
      this.guard("mic", () => this.pumpMic())
      this.guard("music", () => this.updateMusic())
      if (this.benchSampling) this.benchDts.push(getDeltaTime())
      if (this.isEditor) this.logFrameTimes()
      this.guard("pinchSkip", () => this.checkPinchSkip())
      this.guard("saveHold", () => this.checkSaveHold())
      this.guard("ambience", () => this.updateAmbience())
      this.guard("intro", () => {
        if (this.intro && this.intro.playing) this.intro.update()
        // step 4: comic visitors float around the waiting photo while the dream is cooking
        const dreaming = this.phase === Phase.Uploading
        if (dreaming && (!this.visitors || !this.visitors.alive)) {
          if (!this.visitors) {
            this.visitors = new Visitors(this.sceneObject)
            this.visitors.onPop = () => this.play("press")
          }
          this.visitors.start(this.camTr)
          if (this.isEditor && this.autoTestInEditor) this.after(2.5, () => this.visitors && this.visitors.debugPop(1))
        } else if (!dreaming && this.visitors && this.visitors.alive) this.visitors.stop()
        if (this.visitors && this.visitors.alive) this.visitors.update(this.camTr.getWorldRotation())
        if (this.stageFx && this.stageFx.alive) this.stageFx.update(this.camTr.getWorldRotation())
        if (this.orb && this.orb.alive) {
          if (!this.tutorialOn) this.orb.stop()
          this.orb.update()
          if (!this.orb.alive) this.orb = null
        }
        if (this.phase === Phase.Listening) this.fx.showListening(this.camTr, this.partial, this.liveLevel)
      })
      // watchdog (12-11): network drop after the wake phrase must not leave us "listening" forever (dreams hidden)
      if (this.phase === Phase.Listening && this.liveWakeT > 0) {
        const now = getTime()
        if (now - this.liveWakeT > 25 || now - Math.max(this.liveWakeT, this.livePartialT) > 10) {
          print(TAG + " live: listening watchdog")
          this.liveTryAgain()
        }
      }
    })
    if (this.micTrack) {
      try {
        this.mic = this.micTrack.control as MicrophoneAudioProvider
        this.mic.sampleRate = 16000
        this.micRate = this.mic.sampleRate
        print(TAG + " mic ready @" + this.micRate + " Hz")
      } catch (e) {
        this.mic = null
        print(TAG + " mic unavailable: " + e)
      }
    }
    print(TAG + " ready (editor=" + this.isEditor + ", server configured=" + (WORLDPATCH_URL.length > 8) + ")")
    if (LIVE_MODE) {
      this.wrist.getSceneObject().enabled = false // no watch in live mode: voice only
      this.startLive()
      if (BENCH_MODE) this.after(3, () => this.runBench().catch((e) => print(TAG + " BENCH failed: " + this.errText(e))))
      else if (!(this.autoRun && !this.demo)) this.after(1.5, () => this.playTutorial()) // demo keeps the intro
    }
  }

  // ---------------------------------------------------------------- live voice ("I dream of ...")

  private liveOn = false
  private liveSession = ""
  private liveQueue: Float32Array[] = []
  private liveSamples = 0
  private liveInFlight = false
  private liveErrors = 0
  private liveSeq = 0
  private liveWakeT = 0
  private livePartialT = 0

  private startLive(): void {
    if (!this.mic) {
      print(TAG + " live mode: no microphone")
      return
    }
    this.liveSession = "live-" + Math.floor(Math.random() * 1e9).toString(36) + Date.now().toString(36)
    try {
      this.mic.start()
      this.micOn = true
      this.liveOn = true
      print(TAG + " live listening on (session " + this.liveSession + ")")
    } catch (e) {
      print(TAG + " live mic start failed: " + e)
    }
  }

  /** Busy = a dream is being captured / generated: the server keeps quiet meanwhile. */
  private liveBusy(): boolean {
    // during the intro the server runs in mode=tutorial: no wake, only "skip"
    return this.phase === Phase.WaitingCapture || this.phase === Phase.Uploading || this.phase === Phase.Loading
  }

  /** Called every frame: sends ~0.5 s PCM chunks, one request at a time. */
  private pumpLive(): void {
    if (!this.liveOn || this.liveInFlight) return
    if (this.liveSamples < this.micRate * LIVE_CHUNK_S) return
    // after a slow round trip, send at most the last 3 s
    while (this.liveSamples > this.micRate * 3 && this.liveQueue.length > 1) this.liveSamples -= this.liveQueue.shift().length
    const n = this.liveSamples
    const pcm = new Uint8Array(n * 2)
    const dv = new DataView(pcm.buffer)
    let o = 0
    for (const c of this.liveQueue) {
      for (let i = 0; i < c.length; i++) {
        const v = Math.max(-1, Math.min(1, c[i]))
        dv.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true)
        o += 2
      }
    }
    this.liveQueue = []
    this.liveSamples = 0
    this.liveInFlight = true
    this.sendLive(pcm)
      .catch((e) => {
        this.liveErrors++
        if (this.liveErrors <= 3 || this.liveErrors % 20 === 0) print(TAG + " live chunk failed (" + this.liveErrors + "): " + e)
      })
      .then(() => (this.liveInFlight = false))
  }

  private async sendLive(pcm: Uint8Array): Promise<void> {
    const mp = buildMultipart(
      [
        {name: "live_session", value: this.liveSession},
        {name: "busy", value: this.liveBusy() ? "1" : "0"},
        {name: "mode", value: this.tutorialOn ? "tutorial" : "normal"},
        {name: "seq", value: String(this.liveSeq++)}
      ],
      [{name: "audio", filename: "chunk.pcm", contentType: "application/octet-stream", data: pcm}]
    )
    const resp = await this.internet.fetch(this.client.resolve("/transcribe"), {
      method: "POST",
      body: mp.body,
      headers: {"Content-Type": mp.contentType, "X-API-Key": WORLDPATCH_KEY, Accept: "application/json"}
    })
    const text = await resp.text()
    if (resp.status !== 200) throw new Error("HTTP " + resp.status + ": " + text.substring(0, 120))
    this.liveErrors = 0
    this.onLive(JSON.parse(text))
  }

  private onLive(j: {state: string; partial: string; event: string; text: string}): void {
    if (this.liveBusy()) return
    if (j.event && j.event.indexOf("music_") === 0) {
      this.onMusicCommand(j.event)
      return
    }
    if (j.event === "restart" || j.event === "full_restart") {
      this.onRestart(j.event === "full_restart")
      return
    }
    if (this.tutorialOn) {
      if (j.event === "skip") {
        print(TAG + " live: skip intro")
        this.play("press")
        this.stopTutorial()
      }
      return
    }
    if (j.event === "wake") {
      print(TAG + " live: wake")
      this.liveWakeT = getTime()
      this.flowId++
      this.phase = Phase.Listening
      this.committed = ""
      this.partial = ""
      this.play("press")
      this.stopTutorial()
      this.ensureCamera()
      this.capPath = ""
      this.framesAtPress1 = this.frameCount
      this.fx.hideCaption()
      this.fx.showListening(this.camTr, "", this.liveLevel)
      return
    }
    if (this.phase === Phase.Listening && j.state === "dream" && j.partial) {
      this.livePartialT = getTime()
      this.partial = j.partial
      this.fx.showListening(this.camTr, j.partial, this.liveLevel)
    }
    if (j.event === "dream" && this.phase === Phase.Listening) {
      const t = (j.text || "").trim()
      this.guard("stageFx", () => this.stage().voiceBurst(this.camTr, Math.max(0.4, Math.min(1, this.liveLevel * 4)))) // step 2: comic "heard you" burst
      print(TAG + " live: dream \"" + t + "\" (" + (getTime() - this.liveWakeT).toFixed(1) + " s after wake)")
      if (t.length < 2) {
        this.liveTryAgain()
        return
      }
      this.tPress2 = getTime()
      this.framesAtPress2 = this.frameCount
      this.pendingAudio = null
      this.play("stop")
      this.fx.hideListening()
      this.guard("prompt", () => this.beginDream(t, Promise.resolve()))
      return
    }
    if (j.event === "cancel" && this.phase === Phase.Listening) this.liveTryAgain()
  }

  private liveTryAgain(): void {
    print(TAG + " live: nothing understood after wake")
    this.phase = Phase.Idle
    this.play("error")
    this.fx.hideListening()
    this.fx.caption(this.camTr, "I didn\u2019t catch that \u2014 say \u201cI dream of \u2026\u201d and your dream", 4)
  }

  // ---------------------------------------------------------------- splat benchmark

  private benchSampling = false
  private benchDts: number[] = []

  private wait(s: number): Promise<void> {
    return new Promise<void>((res) => this.after(s, () => res()))
  }

  /** Loads the same dream at growing splat counts in front of you and logs frame times (BENCH lines). */
  private async runBench(): Promise<void> {
    this.musicOn = false
    const cache: {[k: string]: {asset: GaussianSplattingAsset; n: number}} = {}
    print(TAG + " BENCH start: " + BENCH_STEPS.length + " steps, 8 s each. Look straight ahead.")
    let live: Patch[] = []
    for (let si = 0; si < BENCH_STEPS.length; si++) {
      const stepDef = BENCH_STEPS[si]
      const step = stepDef.jobs
      for (const p of live) this.patches.removePatch(p)
      live = []
      await this.wait(2.5)
      let total = 0
      let dlMs = 0
      let decMs = 0
      for (const job of step) {
        if (!cache[job]) {
          this.fx.caption(this.camTr, "Benchmark " + (si + 1) + "/" + BENCH_STEPS.length + ": loading " + job + "…", 30)
          const t0 = getTime()
          const bytes = await this.client.downloadBytes("/files/" + job + ".spz")
          dlMs += (getTime() - t0) * 1000
          const r = await this.patches.decodeSplat(bytes, 60)
          decMs += r.ms
          cache[job] = {asset: r.asset, n: r.asset.getSplatCount()}
          print(TAG + " BENCH loaded " + job + " " + (bytes.length / 1048576).toFixed(1) + " MB, download " + ((getTime() - t0) * 1000 - r.ms).toFixed(0) + " ms, decode " + r.ms.toFixed(0) + " ms")
        }
      }
      const pos = this.camTr.getWorldPosition()
      const fwd = this.camTr.back // camera looks along -z: back = view direction
      const yaw = Math.atan2(-fwd.x, -fwd.z)
      const pose = {position: pos, rotation: quat.angleAxis(yaw, vec3.up())}
      let off = 0
      for (const job of step) {
        const shifted = {position: pose.position.add(new vec3(off, 0, 0)), rotation: pose.rotation}
        const pt = this.patches.addPatch(cache[job].asset, shifted, 1, 1, 250, true, false)
        const gv = pt.splatObj.getComponent("Component.GaussianSplattingVisual") as GaussianSplattingVisual
        if (gv) gv.skipSorting = stepDef.nosort
        live.push(pt)
        off += 30
      }
      let nSplats = 0
      for (const job of step) nSplats += cache[job].n
      const label = stepDef.label + " (" + nSplats + " splats; " + (step.join(" + ") || "-") + ")"
      this.fx.caption(this.camTr, "Benchmark " + (si + 1) + "/" + BENCH_STEPS.length + ": " + stepDef.label + "\nLook at it, hold still", 10.5)
      await this.wait(2)
      this.benchDts = []
      this.benchSampling = true
      await this.wait(8)
      this.benchSampling = false
      const d = this.benchDts.slice().sort((a, b) => a - b)
      if (d.length === 0) continue
      let sum = 0
      let over = 0
      for (const x of d) {
        sum += x
        if (x > 1 / 45) over++
      }
      const avg = (sum / d.length) * 1000
      const p95 = d[Math.min(d.length - 1, Math.floor(d.length * 0.95))] * 1000
      const mx = d[d.length - 1] * 1000
      print(
        TAG + " BENCH step=" + (si + 1) + " jobs=" + label + " frames=" + d.length + " avg=" + avg.toFixed(1) + "ms (" + (1000 / avg).toFixed(0) +
          " fps) p95=" + p95.toFixed(1) + "ms max=" + mx.toFixed(1) + "ms over22ms=" + over
      )
    }
    for (const p of live) this.patches.removePatch(p)
    this.fx.caption(this.camTr, "Benchmark done — thank you! You can take the glasses off.", 8)
    print(TAG + " BENCH done")
  }

  // ---------------------------------------------------------------- background music

  private musicVol = 0
  private musicTarget = MUSIC_VOL_BACKGROUND
  private musicOn = true
  private musicGain = 1 // "louder" / "quieter" voice commands scale both levels

  private onMusicCommand(ev: string): void {
    print(TAG + " live: " + ev)
    let msg = ""
    if (ev === "music_off") {
      this.musicOn = false
      msg = "\u266a Music off \u2014 say \u201cmusic on\u201d to bring it back"
    } else if (ev === "music_on") {
      this.musicOn = true
      msg = "\u266a Music on"
    } else if (ev === "music_up") {
      this.musicOn = true
      this.musicGain = Math.min(3, this.musicGain * 1.6)
      msg = "\u266a Music louder"
    } else if (ev === "music_down") {
      this.musicGain = Math.max(0.3, this.musicGain / 1.6)
      msg = "\u266a Music quieter"
    } else return
    this.play("press")
    if (this.phase !== Phase.Listening && this.phase !== Phase.WaitingCapture) this.fx.caption(this.camTr, msg, 2.5)
  }

  private startMusic(): void {
    const a = this.sfx["music"]
    if (!a) return
    try {
      a.volume = 0
      a.play(-1) // loop forever
    } catch (e) {
      print(TAG + " music failed: " + e)
    }
  }

  /** Smooth volume: louder during the tutorial, very quiet in the background afterwards. */
  private updateMusic(): void {
    const a = this.sfx["music"]
    if (!a) return
    this.musicTarget = !this.musicOn ? 0 : Math.min(1, (this.tutorialOn ? MUSIC_VOL_TUTORIAL : MUSIC_VOL_BACKGROUND) * this.musicGain)
    if (this.phase === Phase.Listening) this.musicTarget *= 0.15 // duck while you tell the dream: cleaner mic (echo cancellation)
    const duck = this.phase === Phase.Listening && this.musicTarget < this.musicVol
    const k = Math.min(1, getDeltaTime() * (duck ? 6 : this.musicTarget > this.musicVol ? 0.8 : 0.5)) // quick duck, ~1-2 s fades
    this.musicVol += (this.musicTarget - this.musicVol) * k
    if (Math.abs(a.volume - this.musicVol) > 0.002) a.volume = this.musicVol
  }

  // ---------------------------------------------------------------- ending: tweak once, save as diorama, ambience

  private orb: VoiceOrb = null
  private mouse: PreviewMouse = null
  private stage(): StageFx {
    if (!this.stageFx) this.stageFx = new StageFx(this.sceneObject)
    return this.stageFx
  }

  /** Runs an effect call inside Promise.all without ever rejecting the capture flow. */
  private guardP(fn: () => void): Promise<void> {
    try {
      fn()
    } catch (e) {
      print(TAG + " stage fx failed: " + e)
    }
    return Promise.resolve()
  }

  /** Editor demo only when a demo splat is set AND no real server is configured (Secrets.ts offline placeholder). */
  private get demo(): boolean {
    return !!this.demoSplat && (OFFLINE_DEMO || (this.isEditor && WORLDPATCH_URL.indexOf("offline.invalid") >= 0))
  }

  /** Scripted run: the editor auto-test, or the offline demo on the glasses. */
  private get autoRun(): boolean {
    return (this.isEditor && this.autoTestInEditor) || (OFFLINE_DEMO && !!this.demoSplat)
  }
  private visitors: Visitors = null
  private stageFx: StageFx = null
  private ftDts: number[] = []
  private ftT0 = 0

  /** Editor-only: every 5 s print fps / p95 / worst frame (laptop Preview, NOT device numbers). */
  private logFrameTimes(): void {
    const now = getTime()
    if (this.ftT0 === 0) this.ftT0 = now
    this.ftDts.push(getDeltaTime())
    if (now - this.ftT0 < 5) return
    const d = this.ftDts.sort((x, y) => x - y)
    let sum = 0
    for (const v of d) sum += v
    const p95 = d[Math.min(d.length - 1, Math.floor(d.length * 0.95))] * 1000
    const worst = d[d.length - 1] * 1000
    const over40 = d.filter((v) => v > 0.04).length
    print(TAG + " FRAMES phase=" + Phase[this.phase] + (this.tutorialOn ? "/intro" : "") + " fps=" + (d.length / sum).toFixed(1) +
      " p95=" + p95.toFixed(1) + "ms worst=" + worst.toFixed(1) + "ms over40ms=" + over40 + "/" + d.length)
    this.ftDts = []
    this.ftT0 = now
  }
  private endStage = 0 // 0 none, 1 dream shown (tweak offered), 2 tweak used (save only), 3 saving, 4 saved
  private tweakUsed = false
  private saveT = 0
  private saveLost = 0
  private endT0 = -1 // when the dream was first offered for saving (auto diorama after AUTO_DIORAMA_S)
  private saveLostN = 0
  private saveUi: SkipHold = null
  private savedPatch: Patch = null
  private ambKey = ""
  private ambGain: {[k: string]: number} = {}

  /** Dream is visible: offer exactly one voice tweak, then saving. */
  private offerEnd(): void {
    if (this.phase !== Phase.Done || this.endStage >= 3) return
    if (this.endT0 < 0) this.endT0 = getTime()
    if (!this.tweakUsed) {
      this.endStage = 1
      this.play("tweak")
      this.fx.caption(this.camTr, "Want one change? Say \u201cI dream of \u2026\u201d once more.\nLove it? Pinch & hold to save it.", 7)
    } else {
      this.endStage = 2
      this.play("tweak")
      this.fx.caption(this.camTr, "Pinch & hold to save your dream", 6)
    }
  }

  /** Pinch and hold (either hand) while a dream is shown: progress ring at the fingers, then save. */
  private checkSaveHold(): void {
    const armed = this.phase === Phase.Done && (this.endStage === 1 || this.endStage === 2) && !this.tutorialOn
    if (armed && this.endT0 >= 0 && getTime() - this.endT0 > AUTO_DIORAMA_S) {
      this.saveDream() // no gesture needed: the miniature copy appears by itself
      return
    }
    let hand = null
    if (armed) for (const h of this.skipHands) if (h && h.isTracked() && h.isPinching()) hand = h
    const dt = getDeltaTime()
    const mouseAt = armed && !hand && this.mouse && this.mouse.down ? this.mouse.point(45) : null // Preview: hold the mouse button
    if (!hand && !mouseAt) {
      this.saveLost += dt
      this.saveLostN++
      // grace: 0.15 s AND 3+ frames, so one long frame (or a 1-frame tracking blip) does not reset the hold
      if (!armed || (this.saveLost > 0.15 && this.saveLostN >= 3)) {
        this.saveT = 0
        if (this.saveUi) this.saveUi.hide()
      }
      return
    }
    this.saveLost = 0
    this.saveLostN = 0
    this.saveT += Math.min(dt, 0.1)
    if (!this.saveUi) this.saveUi = new SkipHold(this.sceneObject)
    const pos = hand ? hand.thumbTip.position.add(hand.indexTip.position).uniformScale(0.5) : mouseAt
    const toCam = this.camTr.getWorldPosition().sub(pos).normalize()
    this.saveUi.show(pos.add(toCam.uniformScale(2)), this.camTr.getWorldRotation(), Math.min(1, this.saveT / SAVE_HOLD_S), this.saveT)
    if (this.saveT >= SAVE_HOLD_S) {
      this.saveT = 0
      this.saveUi.hide()
      this.saveDream()
    }
  }

  /** The life-size dream lifts out of the room and becomes a slowly turning diorama in front of you. */
  saveDream(): void {
    const portal = this.portals.inside(this.camTr.getWorldPosition()) || this.flowPortal
    const patch = portal ? portal.patch : null
    if (!patch) return
    this.endStage = 3
    // 12-11: the dream itself hovers over into the miniature diorama in front of you (one splat, no copy = no extra cost)
    portal.patch = null // the portal keeps the design; the diorama is no longer tied to standing inside
    this.savedPatch = patch
    const cam = this.camTr
    const target = cam.getWorldPosition().add(cam.back.uniformScale(55)).add(new vec3(0, -6, 0)) // inside the narrow Specs FOV
    print(TAG + " save: dream -> diorama")
    this.play("gather")
    this.fx.hideCaption()
    const scale = Math.max(0.08, Math.min(0.22, 48 / (2 * Math.max(60, patch.depthCm)))) // ~48 cm wide diorama
    this.patches.miniature(patch, target, scale, 3.2).then(() => {
      this.endStage = 4
      this.play("saved")
      this.fx.caption(this.camTr, "\u2728 Dream saved \u2728\nSay \u201cI dream of \u2026\u201d to make a new one", 9)
    })
  }

  private pickAmbience(prompt: string): void {
    const p = " " + (prompt || "").toLowerCase() + " "
    let key = ""
    for (const [k, words] of AMB_WORDS) {
      for (const w of words) if (p.indexOf(w) >= 0) { key = k; break }
      if (key) break
    }
    if (key) print(TAG + " ambience: " + key)
    this.ambKey = key ? "amb_" + key : ""
  }

  /** Crossfades the chosen bed in while a dream is visible (and during the save), out otherwise. */
  private updateAmbience(): void {
    const dt = getDeltaTime()
    const show = this.phase === Phase.Done || this.endStage >= 3
    for (const k of ["amb_nature", "amb_city", "amb_bar"]) {
      const a = this.sfx[k]
      if (!a) continue
      const target = show && k === this.ambKey && this.musicOn ? AMB_VOL : 0
      const g = (this.ambGain[k] || 0) + Math.sign(target - (this.ambGain[k] || 0)) * Math.min(Math.abs(target - (this.ambGain[k] || 0)), dt * 0.25)
      this.ambGain[k] = g
      if (g > 0.001 && !a.isPlaying()) a.play(-1)
      if (g <= 0.001 && a.isPlaying()) a.stop(false)
      a.volume = g
    }
  }

  // ---------------------------------------------------------------- tutorial

  private tutorialOn = false

  private playTutorial(): void {
    if (this.phase !== Phase.Idle) return
    this.tutorialOn = true
    this.tutorialT0 = getTime()
    try {
      this.intro = new DreamIntro(this.sceneObject)
      this.intro.play(this.camTr, () => this.endTutorial())
      this.guard("orb", () => {
        if (!this.orb) this.orb = new VoiceOrb(this.sceneObject)
        this.orb.start(this.camTr)
      })
    } catch (e) {
      print(TAG + " intro failed, falling back to voice: " + e)
      this.intro = null
      this.play("tutorial")
      this.after(26.5, () => this.endTutorial())
    }
    this.fx.caption(this.camTr, "Pinch and hold to skip the intro", 5)
  }

  // the mic is nearly silent while the intro voice plays (Specs echo cancellation), so voice "skip" can't work
  // there: a pinch (either hand, held ~0.2 s, after the first 1.5 s of the intro) skips instead
  private skipHands = [HandInputData.getInstance().getHand("right"), HandInputData.getInstance().getHand("left")]
  private pinchT = 0
  private tutorialT0 = 0

  private skipUi: SkipHold = null
  private pinchLost = 0

  /** Hold a pinch for SKIP_HOLD_S during the intro: a progress ring with a skip icon follows the pinch point. */
  private checkPinchSkip(): void {
    if (!this.tutorialOn || getTime() - this.tutorialT0 < 1.5) {
      this.pinchT = 0
      if (this.skipUi) this.skipUi.hide()
      return
    }
    let hand = null
    for (const h of this.skipHands) if (h && h.isTracked() && h.isPinching()) hand = h
    const dt = getDeltaTime()
    if (!hand) {
      // short tracking dropouts (< 0.15 s) don't reset the hold
      this.pinchLost += dt
      if (this.pinchLost > 0.15) {
        this.pinchT = 0
        if (this.skipUi) this.skipUi.hide()
      }
      return
    }
    this.pinchLost = 0
    this.pinchT += dt
    if (!this.skipUi) this.skipUi = new SkipHold(this.sceneObject)
    const pos = hand.thumbTip.position.add(hand.indexTip.position).uniformScale(0.5)
    const toCam = this.camTr.getWorldPosition().sub(pos).normalize()
    this.skipUi.show(pos.add(toCam.uniformScale(2)), this.camTr.getWorldRotation(), Math.min(1, this.pinchT / SKIP_HOLD_S), this.pinchT)
    if (this.pinchT >= SKIP_HOLD_S) {
      this.pinchT = 0
      this.skipUi.hide()
      print(TAG + " pinch held: skip intro")
      this.play("press")
      this.stopTutorial()
    }
  }

  /** Voice "restart": tutorial again, dreams stay anchored. "full restart": dreams and portals are cleared too. */
  private onRestart(full: boolean): void {
    print(TAG + " live: " + (full ? "FULL restart (dreams cleared)" : "restart (dreams kept)"))
    this.play("press")
    if (full) {
      for (const p of this.portals.list) p.patch = null
      this.portals.clear()
      this.patches.clearAll()
      this.flowPortal = null
    }
    this.flowId++ // drop any capture still in flight
    this.fx.hideCaption()
    this.fx.hideListening()
    this.phase = Phase.Idle
    this.tutorialOn = false
    const a = this.sfx["tutorial"]
    try {
      if (a && a.isPlaying()) a.stop(true)
    } catch (e) {}
    this.playTutorial() // DreamIntro.play() tears down a running intro first
  }

  private endTutorial(): void {
    if (!this.tutorialOn) return
    this.tutorialOn = false
    print(TAG + " intro done -> say \u201cI dream of \u2026\u201d")
    if (this.demo && this.autoTestLeft > 0) this.after(1.0, () => this.autoTestCycle())
  }

  private stopTutorial(): void {
    if (!this.tutorialOn) return
    const a = this.sfx["tutorial"]
    try {
      if (a && a.isPlaying()) a.stop(true)
    } catch (e) {}
    this.fx.hideCaption()
    if (this.intro && this.intro.playing) this.intro.skip() // dream-fade, then onDone -> endTutorial
    else this.tutorialOn = false
  }

  /** Editor-only: press, wait 3 s, press again (same path as a click). Re-armed after each Done/Error. */
  private autoTestCycle(): void {
    if (this.autoTestLeft <= 0) return
    this.autoTestLeft--
    print(TAG + " AUTOTEST cycle (" + this.autoTestLeft + " left): press #1 in 2 s, press #2 in 5 s")
    if (LIVE_MODE) {
      // simulate the server's live events (editor mic is often muted): wake -> partials -> dream
      const ev = (e: string, partial: string, text = "") => () => this.onLive({state: "dream", partial, event: e, text})
      // ~5 s voice moment: the listening panel shows the words arriving
      this.after(2.0, ev("wake", ""))
      this.after(3.4, ev("", "a summer"))
      this.after(4.6, ev("", "a summer garden"))
      this.after(5.8, ev("", "a summer garden with a"))
      this.after(6.6, ev("", "a summer garden with a fountain"))
      this.after(7.2, ev("dream", "a summer garden with a fountain", "a summer garden with a fountain"))
      return
    }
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

  private wristHeld = false

  private onWristDown(src: string): void {
    this.wristHeld = true
    print(TAG + " wrist down via " + src + " in phase " + Phase[this.phase])
    if (this.phase === Phase.Idle || this.phase === Phase.Done || this.phase === Phase.Error) this.startListening()
    else this.play("press") // busy
  }

  private onWristUp(held: number): void {
    this.wristHeld = false
    print(TAG + " wrist up after " + held.toFixed(2) + " s in phase " + Phase[this.phase])
    if (this.phase !== Phase.Listening) return
    if (held < 0.35 && this.currentTranscript().length === 0) {
      // quick (often accidental) tap: just cancel listening. Never clears dreams/portals any more.
      print(TAG + " quick tap -> cancel listening")
      this.flowId++
      this.stopAsr()
      this.stopMic()
      this.phase = Phase.Idle
      this.wrist.setState(WristState.Idle)
      this.fx.caption(this.camTr, "Say \u201cI dream of \u2026\u201d and your dream", 2.5)
      return
    }
    this.stopListening()
  }

  private clearAll(): void {
    this.endStage = 0
    this.endT0 = -1
    this.tweakUsed = false
    this.savedPatch = null // patches.clearAll below removes it
    const n = this.patches.clearAll()
    if (this.fx) this.fx.clear()
    if (this.portals) this.portals.clear()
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
    this.fx.caption(this.camTr, "Listening… speak your dream")
    this.card.setDockLabel("Stop")
    this.ensureCamera() // warm the camera so a frame is ready 1 s after press #2
    this.capPath = ""
    this.framesAtPress1 = this.frameCount
    if (this.fx) this.fx.clear()
    this.freezePreCapture() // BEFORE ASR starts: on SPECS, ASR can cut camera frame access
    this.startMic()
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
        this.fx.caption(this.camTr, "\u201c" + this.currentTranscript() + "\u201d")
      })
      options.onTranscriptionErrorEvent.add((code) => {
        print(TAG + " ASR error code " + code)
      })
      this.asr.startTranscribing(options)
      this.asrRunning = true
      this.asrState = "on"
      print(TAG + " ASR started")
    } catch (e) {
      this.asrRunning = false
      this.asrState = "unavailable"
      print(TAG + " ASR unavailable: " + e)
    }
  }

  /** Resolves once ASR has fully stopped (never rejects). */
  private stopAsr(): Promise<void> {
    if (!this.asrRunning) return Promise.resolve()
    this.asrRunning = false
    this.asrState = "stopping"
    try {
      return this.asr.stopTranscribing().then(
        () => {
          this.asrState = "off"
          print(TAG + " ASR stopped")
        },
        (e) => {
          this.asrState = "off (stop err)"
          print(TAG + " ASR stop error: " + e)
        }
      )
    } catch (e) {
      this.asrState = "off (stop threw)"
      print(TAG + " ASR stop threw: " + e)
      return Promise.resolve()
    }
  }

  // ---------------------------------------------------------------- microphone

  private startMic(): void {
    this.micChunks = []
    this.micSamples = 0
    if (!this.mic) return
    try {
      this.mic.start()
      this.micOn = true
    } catch (e) {
      this.micOn = false
      print(TAG + " mic start failed: " + e)
    }
  }

  private pumpMic(): void {
    if (!this.micOn || !this.mic) return
    const n = this.mic.maxFrameSize
    if (!this.micBuf || this.micBuf.length !== n) this.micBuf = new Float32Array(n)
    // drain everything buffered since the last frame: one getAudioFrame per frame lost audio whenever fps dropped
    // (heavy intro -> server heard chopped "epepep" instead of "skip", 12-11)
    for (let guard = 0; guard < 32; guard++) {
      const shape = this.mic.getAudioFrame(this.micBuf)
      const got = Math.floor(shape.x)
      if (got <= 0) break
      this.micStatSamples += got
      this.takeMic(got)
    }
    this.micCalls++
    const now = getTime()
    if (this.liveOn && now - this.micStatT > 5) {
      const dtS = now - this.micStatT
      if (this.micStatT > 0) print(TAG + " mic " + (this.micStatSamples / dtS).toFixed(0) + " samples/s (want " + this.micRate + "), fps " + ((this.micCalls - this.micStatFrames) / dtS).toFixed(0) + (this.tutorialOn ? " [intro]" : ""))
      this.micStatT = now
      this.micStatSamples = 0
      this.micStatFrames = this.micCalls
    }
  }

  private micStatT = 0
  private micStatSamples = 0
  private micStatFrames = 0
  private micCalls = 0

  private takeMic(got: number): void {
    if (this.liveOn) {
      this.liveQueue.push(this.micBuf.slice(0, got))
      this.liveSamples += got
      let lq = 0
      for (let i = 0; i < got; i++) lq += this.micBuf[i] * this.micBuf[i]
      const lv = Math.min(1, Math.sqrt(lq / got) * 12)
      this.liveLevel += (lv - this.liveLevel) * (lv > this.liveLevel ? 0.6 : 0.15)
      this.pumpLive()
      return
    }
    if (this.micSamples > this.micRate * 30) return
    this.micChunks.push(this.micBuf.slice(0, got))
    this.micSamples += got
    let sq = 0
    for (let i = 0; i < got; i++) sq += this.micBuf[i] * this.micBuf[i]
    this.wrist.setLevel(Math.min(1, Math.sqrt(sq / got) * 12)) // speech rms ~0.02-0.08 -> 0.25-1
  }

  /** Stops recording and returns a 16-bit mono WAV, or null if nothing usable was recorded. */
  private stopMic(): Uint8Array {
    if (!this.micOn || !this.mic || this.liveOn) return null
    this.pumpMic()
    try {
      this.mic.stop()
    } catch (e) {
      print(TAG + " mic stop failed: " + e)
    }
    this.micOn = false
    const n = this.micSamples
    let sumSq = 0
    for (const c of this.micChunks) for (let i = 0; i < c.length; i++) sumSq += c[i] * c[i]
    const rms = n > 0 ? Math.sqrt(sumSq / n) : 0
    print(TAG + " mic recorded " + (n / this.micRate).toFixed(1) + " s, rms " + rms.toFixed(4))
    if (n < this.micRate * 0.3 || rms < 1e-4) return null
    const wav = new Uint8Array(44 + n * 2)
    const dv = new DataView(wav.buffer)
    const str = (o: number, t: string) => {
      for (let i = 0; i < t.length; i++) wav[o + i] = t.charCodeAt(i)
    }
    str(0, "RIFF")
    dv.setUint32(4, 36 + n * 2, true)
    str(8, "WAVE")
    str(12, "fmt ")
    dv.setUint32(16, 16, true)
    dv.setUint16(20, 1, true)
    dv.setUint16(22, 1, true)
    dv.setUint32(24, this.micRate, true)
    dv.setUint32(28, this.micRate * 2, true)
    dv.setUint16(32, 2, true)
    dv.setUint16(34, 16, true)
    str(36, "data")
    dv.setUint32(40, n * 2, true)
    let o = 44
    for (const c of this.micChunks) {
      for (let i = 0; i < c.length; i++) {
        const v = Math.max(-1, Math.min(1, c[i]))
        dv.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true)
        o += 2
      }
    }
    this.micChunks = []
    return wav
  }

  private currentTranscript(): string {
    return (this.committed + " " + this.partial).trim()
  }

  private stopListening(): void {
    this.tPress2 = getTime()
    this.framesAtPress2 = this.frameCount
    const asrStopped = this.stopAsr()
    this.pendingAudio = this.stopMic()
    this.play("stop")
    const flow = this.flowId
    const go = () => this.guard("prompt", goInner)
    const goInner = () => {
      if (flow !== this.flowId) return
      let transcript = this.currentTranscript()
      if (transcript.length < 2 && this.autoRun) transcript = DEFAULT_PROMPT // Preview test has no speech
      if (transcript.length < 2 && this.pendingAudio) {
        // the glasses' ASR heard nothing (offline / noisy), but we recorded the voice: let the server's Whisper try
        print(TAG + " device ASR empty, sending the recording to the server ASR")
        transcript = ""
      } else if (transcript.length < 2) {
        // nothing understood: don't dream anything, keep the current dream, ask again
        print(TAG + " no words understood -> try again")
        this.phase = Phase.Error
        this.wrist.setState(WristState.Error)
        this.fx.caption(this.camTr, "I didn\u2019t catch that \u2014 say \u201cI dream of \u2026\u201d and try again", 4)
        return
      }
      this.beginDream(transcript, asrStopped)
    }
    if (this.currentTranscript().length >= 2) go()
    else {
      // the final ASR result can arrive just after release: wait for it briefly
      this.phase = Phase.WaitingCapture
      this.wrist.setState(WristState.Busy)
      this.withTimeout(asrStopped, 1.5, "asr").catch(() => {}).then(() => go())
    }
  }

  /** Shared dream start (push-to-talk or live "I dream of ..."): portal choice, caption, capture or portal photo. */
  private beginDream(transcript: string, asrStopped: Promise<void>): void {
    // night polish ending: the one allowed tweak, or "dream again" after a saved diorama
    if (this.endStage === 1) {
      this.tweakUsed = true
      print(TAG + " tweak (one-time) \"" + transcript + "\"")
    } else if (this.endStage >= 3 || this.endStage === 2) {
      this.tweakUsed = false
    }
    this.endStage = 0
    this.endT0 = -1
    if (this.savedPatch) {
      this.patches.removePatch(this.savedPatch)
      this.savedPatch = null
    }
    this.pickAmbience(transcript)
    // Standing in a portal: re-dream its original photo. Otherwise: open a new portal here.
    const camPos = this.camTr.getWorldPosition()
    const inPortal = this.portals.inside(camPos)
    const reuse = inPortal && inPortal.photo ? inPortal : null
    print(TAG + " portals: " + this.portals.describe(camPos) + " -> " + (reuse ? "reuse #" + reuse.id : inPortal ? "in #" + inPortal.id + " but no photo yet -> new" : "new portal"))
    this.flowPortal = reuse ? reuse : this.portals.create(camPos)
    if (this.flowPortal.patch) {
      // the portal's current dream makes room right away for the new one
      this.patches.removePatch(this.flowPortal.patch)
      this.flowPortal.patch = null
    }
    this.pendingDefault = false
    this.pendingPrompt = transcript
    print(TAG + " prompt: \"" + this.pendingPrompt + "\"")
    this.phase = Phase.WaitingCapture
    this.wrist.setState(WristState.Busy)
    this.card.showPrompt(this.pendingPrompt, false)
    this.card.setDockLabel("\u2026")
    const said = this.pendingPrompt ? "\u201c" + this.pendingPrompt + "\u201d" : "\u2026listening to your recording"
    // the countdown panel itself says "lower your arms · look at the spot · hold still"
    this.fx.caption(this.camTr, said, reuse ? 4 : 2.5)
    if (reuse) {
      print(TAG + " re-dreaming portal #" + reuse.id + " photo (" + reuse.designs.length + " designs so far)")
      this.reusePortalPhoto(reuse)
    } else this.runCapture(this.flowId, asrStopped)
  }

  /** New prompt inside a portal: same photo and pose as the portal's first dream, no countdown. */
  private reusePortalPhoto(p: Portal): void {
    const ph = p.photo
    this.fx.hideCaption()
    this.play("shutter")
    try {
      if (ph.snapshot) this.fx.showPhoto(ph.snapshot, ph.pose, ph.texH / Math.max(1, ph.texW))
    } catch (e) {
      print(TAG + " portal photo unavailable, dreaming without the photo animation: " + e)
      this.fx.clear()
    }
    const now = getTime()
    const cap: Capture = {
      jpeg: ph.jpeg,
      snapshot: ph.snapshot,
      pose: ph.pose,
      poseSource: ph.poseSource + " (portal #" + p.id + ")",
      texW: ph.texW,
      texH: ph.texH,
      fxCam: ph.fxCam,
      prompt: this.pendingPrompt,
      audio: this.pendingAudio,
      tPress2: this.tPress2,
      tShutter: now,
      snapMs: 0,
      encodeMs: 0,
      path: "portal",
      note: "",
      portal: p
    }
    this.lastCapture = cap
    this.upload(cap).catch((e) => this.showErr("dream", e))
  }

  /** Pinch-drag inside a portal: dir -1 (left) = next design, +1 (right) = previous. */
  private swipeDesign(p: Portal, dir: number): void {
    const busy = this.phase === Phase.Listening || this.phase === Phase.WaitingCapture || this.phase === Phase.Uploading || this.phase === Phase.Loading
    if (busy || p.designs.length < 2 || !p.photo) return
    // drag left = next design (content slides in from the right), drag right = previous
    p.current = (p.current + (dir < 0 ? 1 : -1) + p.designs.length) % p.designs.length
    const d = p.designs[p.current]
    // swipe transition: old dream slides out the way you dragged, the new one slides in from the other side
    if (p.patch) this.patches.removePatch(p.patch, dir)
    p.patch = this.patches.addPatch(d.asset, p.photo.pose, d.kx, d.ky, d.depthCm, true, false, -dir)
    this.patches.setVisibility(p.patch, p.vis)
    this.play("whoosh")
    this.fx.caption(this.camTr, (p.current + 1) + "/" + p.designs.length + "  \u201c" + d.prompt + "\u201d", 2.5)
    print(TAG + " portal #" + p.id + " -> design " + (p.current + 1) + "/" + p.designs.length)
  }

  private stillWaiting(flow: number): boolean {
    return flow === this.flowId && this.phase === Phase.WaitingCapture
  }

  /**
   * Capture chain after press #2: wait for ASR to be fully stopped and for 1.0 s, then
   * (1) a fresh streaming frame, (2) device only: a CaptureSession still, (3) the frame frozen at press #1.
   */
  private runCapture(flow: number, asrStopped: Promise<void>): void {
    this.runCaptureInner(flow, asrStopped).catch((e) => this.showErr("capture", e))
  }

  private async runCaptureInner(flow: number, asrStopped: Promise<void>): Promise<void> {
    await Promise.all([
      this.fx.countdown(this.camTr, CAPTURE_DELAY_S),
      this.guardP(() => this.stage().captureFlash(this.camTr, CAPTURE_DELAY_S)), // step 3: viewfinder brackets + shutter flash
      this.withTimeout(asrStopped, 2.0, "ASR stop timed out").catch((e) => {
        this.lastCamError = this.errText(e)
      })
    ])
    if (!this.stillWaiting(flow)) return
    const tried: string[] = []

    // 0) Device: sharp still photo first (CaptureSession, ~2016x1512 vs 1008x756 stream); falls back below.
    if (!this.isEditor && USE_STILL_FIRST) {
      tried.push("still")
      this.capPath = "still…"
      const token = ++this.stillToken
      const ok = await this.withTimeout(this.tryCaptureSession(flow, STILL_SMALLER_SIDE, true, token), 4.5, "still timed out").catch((e) => {
        print(TAG + " still path: " + e)
        this.stillToken++ // abandon: a late still must not upload too
        return false
      })
      if (ok || !this.stillWaiting(flow)) return
    }

    // 1) Fresh streaming frame (arrived after press #2); wait up to 1 s more for one.
    tried.push("stream")
    const fresh = await this.waitFreshFrame(this.tPress2, 1.0)
    if (!this.stillWaiting(flow)) return
    const ignoreStream = this.isEditor && this.testPreCaptureInEditor
    if (fresh && !ignoreStream) {
      this.capPath = "stream"
      this.doCapture()
      return
    }
    print(TAG + " no fresh stream frame (total " + this.frameCount + ", since press #2 " + (this.frameCount - this.framesAtPress2) + ")" + (ignoreStream ? " [editor test]" : ""))

    // 2) Device only: still capture via CaptureSession.
    if (!this.isEditor) {
      tried.push("captureSession")
      this.capPath = "captureSession…"
      const ok = await this.tryCaptureSession(flow)
      if (ok || !this.stillWaiting(flow)) return
    }

    // 3) The frame frozen at press #1 (before ASR started).
    if (this.preCapture) {
      tried.push("preCapture")
      this.usePreCapture()
      return
    }
    tried.push("preCapture (none)")
    this.capPath = "none"
    this.switchCamera()
    this.fail(
      "No camera image. Tried: " + tried.join(" → ") + ". Frames: total " + this.frameCount + ", at press 1 " + this.framesAtPress1 +
        ", after press 2 " + (this.frameCount - this.framesAtPress2) + "." + (this.lastCamError ? " Last error: " + this.lastCamError + "." : "") +
        " Turn on Extended Permissions in the SPECS app, then tap to retry."
    )
  }

  private waitFreshFrame(since: number, maxWaitS: number): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const deadline = getTime() + maxWaitS
      const check = () => {
        if (this.lastFrameT >= since) resolve(true)
        else if (getTime() >= deadline) resolve(false)
        else this.after(0.1, check)
      }
      check()
    })
  }

  private delay(s: number): Promise<void> {
    return new Promise<void>((resolve) => this.after(s, () => resolve()))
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
        this.lastCamError = "size req: " + this.errText(e1)
        const req2 = CameraModule.createCameraRequest()
        req2.cameraId = this.camId
        this.camTex = this.cameraModule.requestCamera(req2)
      }
      this.camProvider = this.camTex.control as CameraTextureProvider
      if (this.fx) this.fx.setCameraTexture(this.camTex)
      this.camProvider.onNewFrame.add(() => this.onCameraFrame())
      print(TAG + " camera requested (" + this.camName(this.camId) + ")")
    } catch (e) {
      print(TAG + " camera request failed: " + e)
      this.lastCamError = "requestCamera: " + this.errText(e)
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
    const now = getTime()
    this.lastFrameT = now
    this.frameTimes.push(now)
    while (this.frameTimes.length > 0 && this.frameTimes[0] < now - 1) this.frameTimes.shift()
  }

  private camName(id: CameraModule.CameraId): string {
    if (id === CameraModule.CameraId.Default_Color) return "Default_Color"
    if (id === CameraModule.CameraId.Right_Color) return "Right_Color"
    if (id === CameraModule.CameraId.Left_Color) return "Left_Color"
    return "id " + id
  }

  /** On-card diagnostics (device logs are hard to read). Refreshed 4x per second. */
  private updateDebug(): void {
    const now = getTime()
    if (now < this.dbgNextT) return
    this.dbgNextT = now + 0.25
    if (!this.showDebug) {
      this.card.setDebug("")
      return
    }
    while (this.frameTimes.length > 0 && this.frameTimes[0] < now - 1) this.frameTimes.shift()
    this.card.setDebug(
      "cam " + this.camName(this.camId) + (this.camTex ? "" : " (no tex)") + " · frames " + this.frameCount + " (" + this.frameTimes.length +
        "/s) · ASR " + this.asrState + " · path " + (this.capPath || "-") + (this.preCapture ? " · pre ✓" : "") +
        (this.lastCamError ? " · err: " + this.lastCamError : "")
    )
  }

  /** Press #1, before ASR starts: freeze the latest streaming frame + pose as a fallback. */
  private freezePreCapture(): void {
    this.preCapture = null
    if (this.frameCount === 0 || !this.camTex) {
      print(TAG + " preCapture: no camera frame yet")
      return
    }
    try {
      const snap = ProceduralTextureProvider.createFromTexture(this.camTex)
      const {pose, source} = this.captureCameraPose()
      this.preCapture = {snap, pose, source, t: getTime()}
      print(TAG + " preCapture frozen " + snap.getWidth() + "x" + snap.getHeight() + " (frame #" + this.frameCount + ")")
    } catch (e) {
      this.lastCamError = "preCapture: " + this.errText(e)
      print(TAG + " preCapture failed: " + e)
    }
  }

  private usePreCapture(): void {
    const pc = this.preCapture
    this.capPath = "preCapture"
    print(TAG + " using preCapture from " + (getTime() - pc.t).toFixed(1) + " s ago")
    this.play("shutter")
    this.card.flashNow()
    this.encodeAndUpload(pc.snap, pc.snap.getWidth(), pc.snap.getHeight(), pc.pose, pc.source, pc.t, 0, null, "preCapture", "(photo from start)")
  }

  /** Device-only fallback: one still from a CaptureSession on a world-facing RGB camera. */
  private async tryCaptureSession(flow: number, smallerSide: number = 0, checkAspect: boolean = false, token: number = -1): Promise<boolean> {
    let session: CameraModule.CaptureSession = null
    const stop = () => {
      if (!session) return
      try {
        session.stop()
      } catch (e) {
        print(TAG + " capSession stop threw: " + e)
      }
      session = null
    }
    try {
      const cams = this.cameraModule.getCameras()
      print(TAG + " capSession: " + cams.length + " cameras")
      let pick: CameraModule.StreamInfo = null
      for (const c of cams) {
        print(TAG + "   cam '" + c.name + "' type=" + c.type + " loc=" + c.location + " facing=" + c.facing)
        if (c.type !== CameraModule.CameraType.Rgb || c.facing === CameraModule.CameraFacing.User) continue
        for (const st of c.getStreams()) {
          if (st.operation !== CameraModule.Operation.Capture) continue
          print(TAG + "     capture stream " + st.description + " " + st.width + "x" + st.height + " fmt=" + st.imageFormat)
          // streams are sorted largest-first; prefer the largest JPEG one
          if (!pick || (st.imageFormat === CameraModule.ImageFormat.Jpeg && pick.imageFormat !== CameraModule.ImageFormat.Jpeg)) pick = st
        }
      }
      if (!pick) throw new Error("no RGB capture stream (" + cams.length + " cams)")
      const cfg = new CameraModule.StreamConfig()
      cfg.stream = pick
      const k = (smallerSide > 0 ? smallerSide : this.cameraSmallerSide) / Math.max(1, Math.min(pick.width, pick.height))
      if (k < 1) {
        cfg.outputWidth = Math.max(2, 2 * Math.round((pick.width * k) / 2))
        cfg.outputHeight = Math.max(2, 2 * Math.round((pick.height * k) / 2))
      }
      session = this.cameraModule.createCaptureSession()
      session.onStatusChanged.add((st) => print(TAG + " capSession status " + st))
      const r = session.start(cfg)
      if (r !== CameraModule.Result.Success) throw new Error("start() result " + r)
      const {pose, source} = this.captureCameraPose()
      const tShutter = getTime()
      this.play("shutter")
      this.card.flashNow()
      const frame = await this.withTimeout(session.capture(), 6, "capture() timed out")
      if (!this.stillWaiting(flow)) {
        stop()
        return true
      }
      const tex = frame.texture
      let jpeg: Uint8Array = null
      if (pick.imageFormat === CameraModule.ImageFormat.Jpeg && frame.imageData) jpeg = new Uint8Array(frame.imageData)
      print(TAG + " capSession frame " + frame.width + "x" + frame.height + " tex=" + (tex ? "yes" : "no") + " jpeg=" + (jpeg ? jpeg.length + " B" : "no"))
      if (token >= 0 && token !== this.stillToken) {
        stop()
        return false
      }
      if (!tex && !jpeg) throw new Error("frame has no image data")
      if (checkAspect) {
        // intrinsics are scaled from the stream camera: only valid if the still has the same aspect (same FOV)
        const dc = global.deviceInfoSystem.getTrackingCameraForId(this.camId)
        const want = dc.resolution.x / Math.max(1, dc.resolution.y)
        const got = frame.width / Math.max(1, frame.height)
        if (Math.abs(got / want - 1) > 0.03) throw new Error("still aspect " + got.toFixed(3) + " != stream " + want.toFixed(3))
      }
      this.capPath = "captureSession"
      this.encodeAndUpload(tex, frame.width, frame.height, pose, source, tShutter, 0, jpeg, "captureSession", "(still capture)", stop)
      return true
    } catch (e) {
      this.lastCamError = "capSession: " + this.errText(e)
      print(TAG + " capSession failed: " + e)
      stop()
      return false
    }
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

  /** Streaming path: freeze the current camera texture and upload it. */
  private doCapture(): void {
    this.guard("snapshot", () => this.doCaptureInner())
  }

  private doCaptureInner(): void {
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
    this.encodeAndUpload(snap, snap.getWidth(), snap.getHeight(), pose, source, tShutter, snapMs, null, "stream", "")
  }

  /** Shared tail of all capture paths: thumbnail, JPEG encode (unless already JPEG), upload. */
  private encodeAndUpload(
    snap: Texture,
    w: number,
    h: number,
    pose: CapturePose,
    source: string,
    tShutter: number,
    snapMs: number,
    jpegIn: Uint8Array,
    path: string,
    note: string,
    cleanup?: () => void
  ): void {
    this.guard("photo", () => this.encodeAndUploadInner(snap, w, h, pose, source, tShutter, snapMs, jpegIn, path, note, cleanup))
  }

  /** Runs f; on an exception shows the error in the glasses (throttled) instead of dying silently. */
  private guard(where: string, f: () => void): void {
    try {
      f()
    } catch (e) {
      this.showErr(where, e)
    }
  }

  private lastErrT = -10

  private showErr(where: string, e: any): void {
    const msg = this.errText(e)
    print(TAG + " ERROR in " + where + ": " + msg + (e && e.stack ? "\n" + e.stack : ""))
    if (getTime() - this.lastErrT < 2) return
    this.lastErrT = getTime()
    // 12-11: friendly words on screen (details stay in the log)
    if (this.fx) this.fx.caption(this.camTr, "Something went wrong \u2014 say \u201cI dream of \u2026\u201d to try again", 5)
  }

  private encodeAndUploadInner(
    snap: Texture,
    w: number,
    h: number,
    pose: CapturePose,
    source: string,
    tShutter: number,
    snapMs: number,
    jpegIn: Uint8Array,
    path: string,
    note: string,
    cleanup?: () => void
  ): void {
    const myFlow = this.flowId
    this.fx.hideCaption()
    // Own copy right away: a capture-session texture is released when the session stops (cleanup),
    // and the photo animation + the portal keep using it long after that.
    if (snap && path === "captureSession") {
      try {
        snap = ProceduralTextureProvider.createFromTexture(snap)
      } catch (e) {
        print(TAG + " still copy failed: " + e)
      }
    }
    if (snap) {
      this.card.setThumbnail(snap)
      this.fx.showPhoto(snap, pose, h / Math.max(1, w))
    }
    this.card.setStage("Capturing")
    if (note) this.card.appendBody(note)
    print(
      TAG + " shutter [" + path + "] " + ((tShutter - this.tPress2) * 1000).toFixed(0) + " ms after press #2, frame " + w + "x" + h +
        ", pose " + pose.position + " (" + source + ")"
    )
    const tEnc = getTime()
    const finish = (jpeg: Uint8Array) => {
      if (cleanup) cleanup()
      if (myFlow !== this.flowId) return
      const cap: Capture = {
        jpeg,
        snapshot: snap,
        pose,
        poseSource: source,
        texW: w,
        texH: h,
        fxCam: this.estimateFocalPx(w, h),
        prompt: this.pendingPrompt,
        audio: this.pendingAudio,
        tPress2: this.tPress2,
        tShutter,
        snapMs,
        encodeMs: (getTime() - tEnc) * 1000,
        path,
        note,
        portal: this.flowPortal
      }
      if (this.flowPortal && !this.flowPortal.photo) {
        this.flowPortal.photo = {jpeg, snapshot: snap, pose, poseSource: source, texW: w, texH: h, fxCam: cap.fxCam}
      }
      this.lastCapture = cap
      print(TAG + " jpeg " + (jpeg.length / 1024).toFixed(0) + " KB, snapshot " + snapMs.toFixed(0) + " ms, encode " + cap.encodeMs.toFixed(0) + " ms")
      this.upload(cap).catch((e) => this.showErr("dream", e))
    }
    if (jpegIn) {
      finish(jpegIn)
      return
    }
    Base64.encodeTextureAsync(
      snap,
      (b64) => finish(Base64.decode(b64)),
      () => {
        if (cleanup) cleanup()
        if (myFlow !== this.flowId) return
        this.fail("Could not encode the camera frame (" + path + ") to JPEG.")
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
    if (this.lastCapture.snapshot) this.card.setThumbnail(this.lastCapture.snapshot)
    if (this.lastCapture.note) this.card.appendBody(this.lastCapture.note)
    this.upload(this.lastCapture)
  }

  private async upload(cap: Capture): Promise<void> {
    if (this.demo) return this.uploadDemo(cap)
    const myFlow = this.flowId
    this.phase = Phase.Uploading
    this.card.setStage("Dreaming")
    const tPost = getTime()
    let json: PatchResponse
    let uploadBytes = 0
    const jobId = "wp" + Date.now().toString(36) + "-" + Math.floor(Math.random() * 1e9).toString(36)
    let gotEarly = false
    // Gemini finishes well before the splat: poll for the edited image and show it in the waves right away.
    const poll = async () => {
      const t0 = getTime()
      while (!gotEarly && myFlow === this.flowId && this.phase === Phase.Uploading && getTime() - t0 < SERVER_TIMEOUT_S) {
        await this.delay(0.8)
        if (myFlow !== this.flowId || this.phase !== Phase.Uploading) return
        try {
          const tex = await this.loadRemoteTexture("/files/" + jobId + "_edited.jpg")
          if (tex && myFlow === this.flowId && this.fx.busy) {
            this.fx.setTexture(tex)
            gotEarly = true
            this.play("press")
            print(TAG + " edited image shown early after " + (getTime() - tPost).toFixed(1) + " s")
          }
        } catch (e) {
          // not there yet (404) -> keep polling
        }
      }
    }
    poll()
    try {
      const r = await this.withTimeout(
        this.client.postPatch({jpeg: cap.jpeg, prompt: cap.prompt, audio: cap.audio, maxSplats: MAX_SPLATS, perfBudgetMs: PERF_BUDGET_MS, editModel: EDIT_MODEL, focalPx: cap.fxCam, jobId}),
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
    const editedTexP: Promise<Texture> = json.edited_jpg_url && !gotEarly ? this.loadRemoteTexture(json.edited_jpg_url) : Promise.resolve(null)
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
    // Dream FX: photo tiles turn into the dreamed image and fly to their 3D spots, then the splat appears.
    let instant = false
    const grid = json.depth_grid
    if (grid && grid.n > 0 && grid.z && intr && this.fx.busy) {
      try {
        const tex = await this.withTimeout(editedTexP, 4, "edited image timeout")
        if (tex) this.fx.setTexture(tex)
      } catch (e) {
        print(TAG + " edited image for FX unavailable: " + this.errText(e))
      }
      if (myFlow !== this.flowId) return
      const fi: FxIntrinsics = {width: intr.width, height: intr.height, fx: intr.fx, fy: intr.fy, cx: intr.cx, cy: intr.cy}
      await this.fx.fly(fi, grid.z, grid.n, kx, ky)
      if (myFlow !== this.flowId) return
      instant = true
    } else {
      this.fx.clear()
    }
    const patch = this.patches.addPatch(asset, cap.pose, kx, ky, depthCm, instant)
    if (cap.portal) {
      const pt = cap.portal
      if (pt.patch) this.patches.removePatch(pt.patch)
      pt.patch = patch
      pt.addDesign({asset, kx, ky, depthCm, prompt: json.prompt || cap.prompt})
      this.portals.trimMemory(pt)
      this.patches.setVisibility(patch, pt.vis)
      print(TAG + " portal #" + pt.id + " now has " + pt.designs.length + " design(s)")
    }
    if (json.prompt && json.prompt !== cap.prompt) {
      print(TAG + " server heard (en): \"" + json.prompt + "\" (device: \"" + cap.prompt + "\")")
      cap.prompt = json.prompt
    }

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
      (cap.note ? cap.note + " · " : "") + "server " + serverS.toFixed(0) + " s · total " + total.toFixed(0) + " s · " + this.patches.count + "/3 patches"
    )
    this.card.setDockLabel("Dream")
    print(TAG + " live patches: " + this.patches.count)
    this.after(1.6, () => this.offerEnd())
    if (this.autoTestLeft > 0) this.after(2.0, () => this.autoTestCycle())
    else if (this.isEditor && this.autoTestInEditor && this.autoTestCycles === 1) {
      // fade test: walk out of the circle (vis -> ~0.4, then 0) and back in
      this.after(4.0, () => { this.portals.debugWalkCm = 205; print(TAG + " AUTOTEST walk out 205 cm") })
      this.after(12.0, () => { this.portals.debugWalkCm = 400; print(TAG + " AUTOTEST walk out 400 cm") })
      this.after(22.0, () => { this.portals.debugWalkCm = 0; print(TAG + " AUTOTEST back inside") })
    } else if (this.isEditor && this.autoTestInEditor && this.autoTestCycles >= 2) {
      // Preview has no real hands: exercise the pinch-drag design flip through the same callback
      const p = this.portals.inside(this.camTr.getWorldPosition())
      print(TAG + " AUTOTEST swipe: portal=" + (p ? "#" + p.id + " designs=" + p.designs.length : "none"))
      if (p) {
        this.after(3.0, () => this.portals.onSwipe(p, -1))
        this.after(6.0, () => this.portals.onSwipe(p, 1))
      }
    }
  }

  /**
   * Editor-only stand-in for the dream server: the waiting photo stays up (and playable) for a few seconds,
   * then the local demo splat unfolds through the same patch/portal/ending path as a real dream.
   */
  private async uploadDemo(cap: Capture): Promise<void> {
    const myFlow = this.flowId
    this.phase = Phase.Uploading
    this.card.setStage("Dreaming")
    print(TAG + " DEMO dreaming (no server): \"" + cap.prompt + "\"")
    await this.delay(DEMO_DREAM_S)
    if (myFlow !== this.flowId) return
    this.phase = Phase.Loading
    this.fx.clear()
    const asset = this.demoSplat
    const depthCm = 150
    const patch = this.patches.addPatch(asset, cap.pose, 1, 1, depthCm, false)
    if (cap.portal) {
      const pt = cap.portal
      if (pt.patch) this.patches.removePatch(pt.patch)
      pt.patch = patch
      pt.addDesign({asset, kx: 1, ky: 1, depthCm, prompt: cap.prompt})
      this.patches.setVisibility(patch, pt.vis)
    }
    this.phase = Phase.Done
    this.wrist.setState(WristState.Done)
    this.card.showDone(cap.prompt, "preview demo · " + this.patches.count + "/3 patches")
    this.card.setDockLabel("Dream")
    print(TAG + " DEMO dream shown")
    this.after(1.6, () => this.offerEnd())
    if (this.isEditor && this.autoTestInEditor) { // on the glasses you touch and pinch-save it yourself
      // unattended demo: point at the dream for a while (rainbow), then save it as a diorama
      this.after(3.0, () => print(TAG + " DEMO touch"))
      // headless Preview has no mouse: sweep a virtual fingertip across the dream so the rainbow shows
      for (let k = 0; k <= 24; k++) {
        this.after(3.0 + k * 0.2, () => {
          const c = this.camTr
          const r = c.right
          const pt = c.getWorldPosition().add(c.back.uniformScale(45)).add(r.uniformScale(-14 + 1.2 * k)).add(new vec3(0, -4 + 3 * Math.sin(k * 0.5), 0))
          this.patches.debugHands = [new vec4(pt.x, pt.y, pt.z, 1)]
        })
      }
      this.after(8.2, () => (this.patches.debugHands = null))
      this.after(DEMO_SAVE_AFTER_S, () => {
        if (myFlow === this.flowId && this.phase === Phase.Done && (this.endStage === 1 || this.endStage === 2)) this.saveDream()
      })
    }
  }

  /** Downloads an image with the API key header and decodes it to a texture. */
  private async loadRemoteTexture(url: string): Promise<Texture> {
    const bytes = await this.client.downloadBytes(url)
    return new Promise<Texture>((resolve, reject) => {
      Base64.decodeTextureAsync(Base64.encode(bytes), (t) => resolve(t), () => reject(new Error("texture decode failed")))
    })
  }

  /** A re-dream failed: bring the portal's previous dream back (beginDream removed it to make room). */
  private restorePortalDream(): void {
    const p = this.flowPortal
    if (!p || p.patch || !p.photo || p.designs.length === 0) return
    p.current = Math.max(0, Math.min(p.current, p.designs.length - 1))
    const d = p.designs[p.current]
    p.patch = this.patches.addPatch(d.asset, p.photo.pose, d.kx, d.ky, d.depthCm, true, false)
    this.patches.setVisibility(p.patch, p.vis)
    print(TAG + " restored portal #" + p.id + " design " + (p.current + 1))
  }

  private fail(msg: string): void {
    this.restorePortalDream()
    if (/no speech understood|HTTP 422/i.test(msg)) {
      // server Whisper heard nothing either: same friendly "try again", keep the current dream
      if (this.flowPortal && this.flowPortal.designs.length === 0 && this.portals) this.portals.remove(this.flowPortal)
      this.flowPortal = null
      if (this.fx) {
        this.fx.cancelCountdown()
        this.fx.clear()
        this.fx.caption(this.camTr, "I didn\u2019t catch that \u2014 say \u201cI dream of \u2026\u201d and try again", 4)
      }
      this.phase = Phase.Error
      this.wrist.setState(WristState.Error)
      return
    }
    if (this.flowPortal && this.flowPortal.designs.length === 0 && this.portals) {
      this.portals.remove(this.flowPortal) // nothing was dreamed here: no empty circle
      this.flowPortal = null
    }
    if (this.fx) {
      this.fx.cancelCountdown()
      this.fx.clear()
      const why = /402|credit|balance/i.test(msg) ? "the dream server is out of credits" : /timed? ?out|network|fetch|HTTP 5/i.test(msg) ? "the connection dropped" : "it didn\u2019t come through"
      this.fx.caption(this.camTr, "Sorry \u2014 " + why + ". Say \u201cI dream of \u2026\u201d to try again", 6)
    }
    print(TAG + " ERROR " + msg)
    this.phase = Phase.Error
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
