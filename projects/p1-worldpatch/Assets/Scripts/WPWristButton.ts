// WorldPatch wrist button: a small glowing round button that rides on the left wrist,
// faces the user, and is poked / pinched with the right hand (mouse-click in Preview).
// Hold for 1 s = long press (clear all patches).

import {Interactable} from "InteractionKit.lspkg/Components/Interaction/Interactable/Interactable"
import {HandInputData} from "InteractionKit.lspkg/Providers/HandInputData/HandInputData"
import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import Event from "InteractionKit.lspkg/Utils/Event"
import {InteractorInputType} from "InteractionKit.lspkg/Core/Interactor/Interactor"
import {InteractorEvent} from "InteractionKit.lspkg/Core/Interactor/InteractorEvent"
import {Sprite, SpriteTextures, makeText} from "./WPSpriteKit"

const TEX_FACE: Texture = requireAsset("../Icons/watch_face.png") as Texture
const TEX_CLOUDS: Texture = requireAsset("../Icons/watch_clouds.png") as Texture
const TEX_SPARK: Texture = requireAsset("../Icons/watch_sparkle.png") as Texture
const TEX_PILL: Texture = requireAsset("../Icons/watch_pill.png") as Texture
const TEX_HBAR: Texture = requireAsset("../Icons/watch_hbar.png") as Texture
const TEX_VBAR: Texture = requireAsset("../Icons/watch_vbar.png") as Texture
const TEX_MIC: Texture = requireAsset("../Icons/watch_mic.png") as Texture
const BARS = 23
const STARS = 9 // subtle twinkling star particles drifting around the dial

export enum WristState {
  Idle,
  Listening,
  Busy,
  Done,
  Error
}

const LONG_PRESS_S = 1.0

/** Human-readable input source of an SIK interactor event (for logs). */
export function srcName(e: InteractorEvent): string {
  const t = e && e.interactor ? e.interactor.inputType : InteractorInputType.None
  return InteractorInputType[t] ?? String(t)
}

@component
export class WPWristButton extends BaseScriptComponent {
  @ui.label('<span style="color:#7dd3fc">WorldPatch wrist button</span>')
  @input
  @hint("Button diameter in cm")
  diameter: number = 5.95

  @input
  @hint("Offset from the wrist toward the viewer (cm)")
  towardViewerCm: number = 2.5

  @input
  @hint("Offset from the wrist joint back towards the elbow (cm)")
  upCm: number = 3.0

  @input
  @hint("Show the button at a fixed spot in Preview when no left hand is tracked")
  editorFallback: boolean = true

  /** Short press (release before LONG_PRESS_S). Payload = input source ("Mouse", "RightHand", ...). */
  readonly onPress = new Event<string>()
  /** Finger/pinch went down on the button (push-to-talk start). */
  readonly onDown = new Event<string>()
  /** Finger/pinch released (or tracking lost) after onDown. Payload = seconds held. */
  readonly onUp = new Event<number>()
  /** Held for LONG_PRESS_S. */
  readonly onLongPress = new Event<void>()

  private root: SceneObject
  private visualRoot: SceneObject
  private halo: Sprite
  private face: Sprite
  private clouds: Sprite
  private spark: Sprite
  private pill: Sprite
  private mic: Sprite
  private track: Sprite
  private fill: Sprite
  private bars: Sprite[] = []
  private title: Text
  private pillText: Text
  private level = 0 // 0..1 voice level for the waveform (set by the controller)
  private progress = 0
  private barScale = new vec3(1, 1, 1)
  private fillScale = new vec3(1, 1, 1)
  private fillPos = new vec3(0, 0, 0)
  private interactable: Interactable
  private camTr: Transform
  private leftHand = HandInputData.getInstance().getHand("left")
  private isEditor = global.deviceInfoSystem.isEditor()

  private state: WristState = WristState.Idle
  private stateT0 = 0
  private pressT0 = -1
  private longFired = false
  private popT = 0
  private hover = false
  private visible = true

  // Reused math objects (no per-frame allocation where avoidable)
  private ringRot = new quat(1, 0, 0, 0)
  private scaleVec = new vec3(1, 1, 1)
  private lvlSmooth = 0
  private press: Sprite // white dial overlay: lightens the watch while held
  private pressGlow = 0
  private stars: Sprite[] = []
  private starSeed: number[] = [] // per star: phase, radius, speed, size, twinkle rate (5 each)
  private starPos = new vec3(0, 0, 0)
  private starScale = new vec3(1, 1, 1)
  private onWrist = false

  onAwake(): void {
    this.root = this.sceneObject
    this.visualRoot = global.scene.createSceneObject("WristButtonVisual")
    this.visualRoot.setParent(this.root)

    const d = this.diameter
    const L = (name: string, tex: Texture, size: number, x: number, y: number, z: number, sx = 1, sy = 1, a = 1) => {
      const sp = new Sprite(this.visualRoot, name, tex, size, new vec4(1, 1, 1, a), z)
      const tr = sp.so.getTransform()
      tr.setLocalPosition(new vec3(x, y, z))
      tr.setLocalScale(new vec3(size * sx, size * sy, 1))
      return sp
    }
    this.halo = new Sprite(this.visualRoot, "Halo", SpriteTextures.glow, d * 1.7, new vec4(0.62, 0.5, 1, 0.25), -0.05)
    for (let i = 0; i < STARS; i++) {
      this.starSeed.push(
        (i / STARS) * Math.PI * 2 + Math.random() * 0.5, // angle
        0.56 + Math.random() * 0.16, // radius (x diameter): just outside the rim
        (Math.random() < 0.5 ? -1 : 1) * (0.05 + Math.random() * 0.08), // rad/s, slow drift
        0.07 + Math.random() * 0.05, // size (x diameter)
        0.7 + Math.random() * 1.3 // twinkle rate
      )
      this.stars.push(L("Star" + i, TEX_SPARK, d * 0.06, 0, 0, -0.03, 1, 1, 0))
    }
    this.face = L("Face", TEX_FACE, d, 0, 0, 0)
    this.press = L("Press", SpriteTextures.disc, d * 0.97, 0, 0, 0.01, 1, 1, 0)
    this.press.setColor(1, 1, 1, 0)
    this.clouds = L("Clouds", TEX_CLOUDS, d, 0, 0, 0.02, 1, 1, 0)
    this.spark = L("Sparkle", TEX_SPARK, d * 0.17, 0, d * 0.3, 0.05)
    this.pill = L("Pill", TEX_PILL, d * 0.62, 0, -d * 0.06, 0.05, 1, 0.25)
    this.mic = L("Mic", TEX_MIC, d * 0.16, 0, -d * 0.27, 0.05)
    this.track = L("Track", TEX_HBAR, d * 0.56, 0, -d * 0.1, 0.05, 1, 0.07, 0)
    this.fill = L("Fill", TEX_HBAR, d * 0.56, 0, -d * 0.1, 0.06, 1, 0.07, 0)
    for (let b = 0; b < BARS; b++) {
      const x = (b - (BARS - 1) / 2) * d * 0.026
      this.bars.push(L("Bar" + b, TEX_VBAR, d * 0.012, x, -d * 0.08, 0.05, 1, 1, 0))
    }
    this.title = makeText(this.visualRoot, "Title", (26 * d) / 7, new vec4(1, 0.97, 1, 1), Rect.create(-d * 0.4, d * 0.4, -d * 0.02, d * 0.24), 0.08)
    this.pillText = makeText(this.visualRoot, "PillText", (17 * d) / 7, new vec4(1, 0.93, 0.97, 1), Rect.create(-d * 0.29, d * 0.29, -d * 0.11, -d * 0.01), 0.08)
    this.title.text = "Visualize a dream"
    this.pillText.text = "Hold to describe"
    // fixed draw order (dial first): transparent sprites are otherwise depth-sorted and the dial can cover them
    let ro = 100
    for (const sp of [this.halo, ...this.stars, this.face, this.press, this.clouds, this.pill, this.mic, this.track, this.fill, this.spark, ...this.bars]) sp.visual.setRenderOrder(ro++)
    this.title.setRenderOrder(ro++)
    this.pillText.setRenderOrder(ro++)

    // Collider + Interactable (poke, pinch, ray, mouse)
    const col = this.visualRoot.createComponent("Physics.ColliderComponent") as ColliderComponent
    const sphere = Shape.createSphereShape()
    sphere.radius = d * 0.5
    col.shape = sphere
    col.fitVisual = false
    this.interactable = this.visualRoot.createComponent(Interactable.getTypeName()) as Interactable
    this.interactable.targetingMode = 7 // Direct | Indirect | Poke

    this.createEvent("OnStartEvent").bind(() => this.onStart())
    this.createEvent("UpdateEvent").bind(() => this.onUpdate())
  }

  private onStart(): void {
    this.camTr = WorldCameraFinderProvider.getInstance().getTransform()
    this.interactable.onHoverEnter.add(() => (this.hover = true))
    this.interactable.onHoverExit.add(() => (this.hover = false))
    this.interactable.onTriggerStart.add((e) => {
      print("[WP] wrist trigger start via " + srcName(e))
      this.pressT0 = getTime()
      this.longFired = true // push-to-talk: no long-press action
      this.popT = 0.18
      this.onDown.invoke(srcName(e))
    })
    // Release on the button OR slightly off it (small wrist target: pinch/mouse release often drifts) = press.
    const release = () => {
      if (this.pressT0 < 0) return
      const held = getTime() - this.pressT0
      this.pressT0 = -1
      this.popT = 0.18
      this.onUp.invoke(held)
    }
    this.interactable.onTriggerEnd.add(release)
    this.interactable.onTriggerEndOutside.add(release)
    this.interactable.onTriggerCanceled.add(release) // lost the finger/pinch: treat as release
    this.setState(WristState.Idle)
  }

  setState(s: WristState): void {
    this.state = s
    this.stateT0 = getTime()
    const idle = s === WristState.Idle || s === WristState.Error
    const listening = s === WristState.Listening
    const busy = s === WristState.Busy || s === WristState.Done
    this.title.text =
      s === WristState.Listening ? "Listening\u2026" : s === WristState.Busy ? "Visualizing\nyour dream\u2026" : s === WristState.Done ? "Your dream\nis here" : s === WristState.Error ? "Try again" : "Visualize a dream"
    this.pill.setAlpha(idle ? 1 : 0)
    this.pillText.textFill.color = new vec4(1, 0.93, 0.97, idle ? 1 : 0)
    this.mic.setAlpha(idle ? 1 : 0)
    this.track.setAlpha(busy ? 0.25 : 0)
    this.fill.setAlpha(busy ? 1 : 0)
    if (s === WristState.Busy) this.progress = 0
    if (s === WristState.Done) this.progress = 1
    for (const b of this.bars) b.setAlpha(listening ? 0.95 : 0)
    this.titlePos.y = busy ? this.diameter * 0.06 : 0
    this.title.getSceneObject().getTransform().setLocalPosition(this.titlePos)
  }

  private titlePos = new vec3(0, 0, 0.08)

  /** Voice level 0..1 for the listening waveform. */
  setLevel(v: number): void {
    this.level = Math.max(0, Math.min(1, v))
  }

  /** World position of the button (for effects). */
  getWorldPosition(): vec3 {
    return this.root.getTransform().getWorldPosition()
  }

  private setVisible(v: boolean): void {
    if (v === this.visible) return
    this.visible = v
    this.visualRoot.enabled = v
    if (!v && this.pressT0 >= 0) {
      // hand left tracking while held: end the push-to-talk
      const held = getTime() - this.pressT0
      this.pressT0 = -1
      this.onUp.invoke(held)
    }
  }

  private onUpdate(): void {
    if (!this.camTr) return
    const now = getTime()
    const dt = getDeltaTime()
    const tr = this.root.getTransform()
    const camPos = this.camTr.getWorldPosition()

    // --- placement ---
    if (this.leftHand.isTracked()) {
      // Watch on the back of the left wrist: follows the wrist rotation, visible only when it faces the viewer.
      const h = this.leftHand
      const wrist = h.wrist.position
      const fwd = h.middleKnuckle.position.sub(wrist).normalize() // towards the fingers
      const across = h.indexKnuckle.position.sub(h.pinkyKnuckle.position).normalize() // pinky -> index
      const back = across.cross(fwd).normalize() // back-of-hand normal (left hand)
      const facing = back.dot(camPos.sub(wrist).normalize())
      // only when the wrist is really turned towards the face (~<35 deg to show, hide beyond ~45 deg)
      const show = this.visible ? facing > 0.7 : facing > 0.82
      if (show) {
        // the wrist is usually rolled a bit away from the eyes: tilt the dial ~40 % of the way towards the face
        const toEye = camPos.sub(wrist).normalize()
        const n = back.uniformScale(0.6).add(toEye.uniformScale(0.4)).normalize()
        const up = n.cross(fwd).normalize() // 12 o'clock; 3 o'clock (crown) points to the fingers
        const target = quat.lookAt(n, up)
        const pos = wrist.add(back.uniformScale(this.towardViewerCm)).sub(fwd.uniformScale(this.upCm))
        if (!this.visible) {
          tr.setWorldPosition(pos)
          tr.setWorldRotation(target)
        } else {
          const k = Math.min(1, dt * 25) // light smoothing against tracking jitter
          tr.setWorldPosition(vec3.lerp(tr.getWorldPosition(), pos, k))
          tr.setWorldRotation(quat.slerp(tr.getWorldRotation(), target, k))
        }
      }
      this.setVisible(show)
      this.onWrist = true
    } else if (this.isEditor && this.editorFallback) {
      this.onWrist = false
      // Preview: park the button low-left in view, where a raised left wrist would be.
      const p = camPos
        .add(this.camTr.forward.uniformScale(-50))
        .add(this.camTr.right.uniformScale(-11))
        .add(this.camTr.up.uniformScale(-9))
      tr.setWorldPosition(p)
      this.setVisible(true)
    } else {
      this.setVisible(false)
    }
    if (!this.visible) return

    // Preview fallback: face the viewer (billboard).
    if (!this.onWrist) {
      const look = camPos.sub(tr.getWorldPosition())
      tr.setWorldRotation(quat.lookAt(look.normalize(), vec3.up()))
    }

    // --- long press ---
    if (this.pressT0 >= 0 && !this.longFired && now - this.pressT0 >= LONG_PRESS_S) {
      this.longFired = true
      this.popT = 0.3
      this.onLongPress.invoke()
    }

    // --- state visuals ---
    const t = now - this.stateT0
    let scale = this.hover ? 1.08 : 1.0
    if (this.popT > 0) {
      this.popT = Math.max(0, this.popT - dt)
      scale *= 1 - 0.18 * Math.sin((this.popT / 0.18) * Math.PI)
    }
    const d = this.diameter
    // twinkling sparkle
    const tw = 0.85 + 0.15 * Math.sin(now * 2.3)
    this.spark.setColor(1, 0.97, 1, tw)
    // engaged (held): dial lightens a little, halo brightens
    const pressed = this.pressT0 >= 0 || this.state === WristState.Listening ? 1 : 0
    this.pressGlow += (pressed - this.pressGlow) * Math.min(1, dt * 14)
    this.press.setColor(1, 1, 1, 0.16 * this.pressGlow)
    this.halo.setColor(0.62, 0.5, 1, 0.18 + 0.1 * Math.sin(now * 1.4) + 0.14 * this.pressGlow)
    // star particles: slow orbit + gentle bob, soft twinkle (a bit livelier while held)
    for (let i = 0; i < STARS; i++) {
      const k = i * 5
      const ang = this.starSeed[k] + now * this.starSeed[k + 2] * (1 + this.pressGlow)
      const r = d * (this.starSeed[k + 1] + 0.02 * Math.sin(now * 0.9 + i))
      this.starPos.x = Math.cos(ang) * r
      this.starPos.y = Math.sin(ang) * r
      this.starPos.z = -0.03
      const st = this.stars[i].so.getTransform()
      st.setLocalPosition(this.starPos)
      const tw2 = 0.5 + 0.5 * Math.sin(now * this.starSeed[k + 4] * 2 + i * 2.1)
      const sz = d * this.starSeed[k + 3] * (0.75 + 0.35 * tw2)
      this.starScale.x = sz
      this.starScale.y = sz
      st.setLocalScale(this.starScale)
      this.stars[i].setColor(0.92, 0.86, 1, (0.15 + 0.4 * tw2 * tw2) * (1 + 0.4 * this.pressGlow))
    }
    switch (this.state) {
      case WristState.Listening: {
        // waveform: centre-weighted bars driven by the voice level + gentle motion
        this.lvlSmooth += (this.level - this.lvlSmooth) * Math.min(1, dt * 12)
        for (let b = 0; b < BARS; b++) {
          const c = 1 - Math.abs(b - (BARS - 1) / 2) / ((BARS - 1) / 2)
          const wob = 0.5 + 0.5 * Math.sin(now * 9 + b * 1.7) * Math.sin(now * 5.3 + b * 0.9)
          const h = d * (0.03 + c * (0.05 + 0.3 * this.lvlSmooth) * (0.35 + 0.65 * wob))
          this.barScale.x = d * 0.012
          this.barScale.y = h
          this.bars[b].so.getTransform().setLocalScale(this.barScale)
        }
        break
      }
      case WristState.Busy: {
        // eased progress towards ~95 % over a typical dream (~20 s), clouds drift in
        this.progress = Math.min(0.95, 1 - Math.exp(-t / 8))
        this.clouds.setAlpha(Math.min(1, t / 1.5))
        break
      }
      case WristState.Done: {
        this.clouds.setAlpha(Math.max(0, 1 - t / 2.5))
        if (t > 2.5) this.setState(WristState.Idle)
        break
      }
      default:
        this.clouds.setAlpha(0)
    }
    if (this.state === WristState.Busy || this.state === WristState.Done) {
      const w = d * 0.56
      const p = Math.max(0.04, this.progress)
      this.fillScale.x = w * p
      this.fillScale.y = w * 0.07
      this.fill.so.getTransform().setLocalScale(this.fillScale)
      this.fillPos.x = -w / 2 + (w * p) / 2
      this.fillPos.y = -d * 0.1
      this.fillPos.z = 0.06
      this.fill.so.getTransform().setLocalPosition(this.fillPos)
      this.fill.setColor(1, 0.93, 0.85, 1)
    }
    this.scaleVec.x = scale
    this.scaleVec.y = scale
    this.scaleVec.z = scale
    this.visualRoot.getTransform().setLocalScale(this.scaleVec)
  }
}
