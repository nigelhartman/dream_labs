// WorldPatch wrist button: a small glowing round button that rides on the left wrist,
// faces the user, and is poked / pinched with the right hand (mouse-click in Preview).
// Hold for 1 s = long press (clear all patches).

import {Interactable} from "InteractionKit.lspkg/Components/Interaction/Interactable/Interactable"
import {HandInputData} from "InteractionKit.lspkg/Providers/HandInputData/HandInputData"
import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import Event from "InteractionKit.lspkg/Utils/Event"
import {InteractorInputType} from "InteractionKit.lspkg/Core/Interactor/Interactor"
import {InteractorEvent} from "InteractionKit.lspkg/Core/Interactor/InteractorEvent"
import {Sprite, SpriteTextures} from "./WPSpriteKit"

const ICON_MIC: Texture = requireAsset("../Icons/graphic_eq.png") as Texture
const ICON_SPARK: Texture = requireAsset("../Icons/auto_awesome.png") as Texture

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
  diameter: number = 4.2

  @input
  @hint("Offset from the wrist toward the viewer (cm)")
  towardViewerCm: number = 2.5

  @input
  @hint("Offset up along world Y from the wrist (cm)")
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
  private core: Sprite
  private ring: Sprite
  private icon: Sprite
  private micIcon: Sprite
  private arc: Sprite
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

  onAwake(): void {
    this.root = this.sceneObject
    this.visualRoot = global.scene.createSceneObject("WristButtonVisual")
    this.visualRoot.setParent(this.root)

    const d = this.diameter
    this.halo = new Sprite(this.visualRoot, "Halo", SpriteTextures.glow, d * 2.4, new vec4(0.45, 0.75, 1, 0.55), -0.05)
    this.core = new Sprite(this.visualRoot, "Core", SpriteTextures.disc, d, new vec4(0.35, 0.65, 1, 0.92), 0)
    this.ring = new Sprite(this.visualRoot, "Ring", SpriteTextures.ring, d * 1.18, new vec4(1, 1, 1, 0.9), 0.05)
    this.arc = new Sprite(this.visualRoot, "Arc", SpriteTextures.arc, d * 1.45, new vec4(1, 0.85, 0.4, 0), 0.07)
    this.icon = new Sprite(this.visualRoot, "Icon", ICON_SPARK, d * 0.55, new vec4(1, 1, 1, 1), 0.1)
    // Both icons always render (alpha-switched) so their textures are resident from the first frame.
    this.micIcon = new Sprite(this.visualRoot, "MicIcon", ICON_MIC, d * 0.6, new vec4(1, 1, 1, 0), 0.11)

    // Collider + Interactable (poke, pinch, ray, mouse)
    const col = this.visualRoot.createComponent("Physics.ColliderComponent") as ColliderComponent
    const sphere = Shape.createSphereShape()
    sphere.radius = d * 0.65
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
    const listening = s === WristState.Listening
    this.icon.setAlpha(listening ? 0 : 1)
    this.micIcon.setAlpha(listening ? 1 : 0)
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
      const wrist = this.leftHand.wrist.position
      const toCam = camPos.sub(wrist).normalize()
      tr.setWorldPosition(wrist.add(toCam.uniformScale(this.towardViewerCm)).add(vec3.up().uniformScale(this.upCm)))
      this.setVisible(true)
    } else if (this.isEditor && this.editorFallback) {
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

    // Face the viewer (billboard).
    const look = camPos.sub(tr.getWorldPosition())
    tr.setWorldRotation(quat.lookAt(look.normalize(), vec3.up()))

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
    switch (this.state) {
      case WristState.Idle: {
        const b = 0.5 + 0.5 * Math.sin(now * 1.6)
        this.core.setColor(0.35 + 0.25 * b, 0.6, 1.0, 0.92)
        this.halo.setColor(0.5, 0.7, 1.0, 0.35 + 0.25 * b)
        this.ring.setColor(1, 1, 1, 0.85)
        break
      }
      case WristState.Listening: {
        const p = 0.5 + 0.5 * Math.sin(t * 7.0)
        this.core.setColor(1.0, 0.25 + 0.15 * p, 0.35, 0.95)
        this.halo.setColor(1.0, 0.3, 0.4, 0.45 + 0.45 * p)
        this.ring.setColor(1, 0.85, 0.9, 0.9)
        scale *= 1 + 0.1 * p
        break
      }
      case WristState.Busy: {
        const p = 0.5 + 0.5 * Math.sin(t * 3.0)
        this.core.setColor(0.75, 0.45 + 0.2 * p, 1.0, 0.9)
        this.halo.setColor(0.8, 0.5, 1.0, 0.3 + 0.3 * p)
        this.ring.setColor(1, 0.9, 0.5, 0.95)
        break
      }
      case WristState.Done: {
        const k = Math.max(0, 1 - t / 1.5)
        this.core.setColor(0.35 + 0.1 * k, 1.0, 0.6, 0.92)
        this.halo.setColor(0.4, 1.0, 0.6, 0.35 + 0.5 * k)
        this.ring.setColor(1, 1, 1, 0.9)
        if (t > 2.5) this.setState(WristState.Idle)
        break
      }
      case WristState.Error: {
        this.core.setColor(1.0, 0.6, 0.2, 0.92)
        this.halo.setColor(1.0, 0.55, 0.2, 0.45)
        this.ring.setColor(1, 1, 1, 0.9)
        break
      }
    }
    this.scaleVec.x = scale
    this.scaleVec.y = scale
    this.scaleVec.z = scale
    this.visualRoot.getTransform().setLocalScale(this.scaleVec)

    // Spinning comet arc while busy (quat updated in place: rotation about local Z, clockwise).
    const busy = this.state === WristState.Busy
    this.arc.setAlpha(busy ? 1 : 0)
    if (busy) {
      const ang = -t * 5.0
      this.ringRot.w = Math.cos(ang * 0.5)
      this.ringRot.z = Math.sin(ang * 0.5)
      this.arc.so.getTransform().setLocalRotation(this.ringRot)
    }
  }
}
