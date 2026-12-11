// WorldPatch status card: a glassy UIKit BackPlate floating in front of the user with
// title / live transcript / footer, an animated glow progress sweep, a white capture flash,
// a Retry button on errors, and a fallback "Dream" dock button below the card.

import {WPStyle} from "./WPStyle"
import {BackPlate} from "UIKit.lspkg/Scripts/BackPlate"
import {Button} from "UIKit.lspkg/Scripts/Components/Button/Button"
import WorldCameraFinderProvider from "InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider"
import Event from "InteractionKit.lspkg/Utils/Event"
import {srcName} from "./WPWristButton"
import {makeText, Sprite, SpriteTextures} from "./WPSpriteKit"

const CARD_W = 32
const CARD_H = 15

export enum CardMode {
  Hint,
  Listening,
  Dreaming,
  Done,
  Error
}

const COL_LISTEN = new vec4(1.0, 0.45, 0.55, 1)
const COL_DREAM = new vec4(0.75, 0.6, 1.0, 1)
const COL_DONE = new vec4(0.45, 1.0, 0.65, 1)
const COL_ERROR = new vec4(1.0, 0.7, 0.3, 1)
const COL_HINT = new vec4(0.55, 0.85, 1.0, 1)
const COL_BODY = new vec4(1, 1, 1, 1)
const COL_FOOT = new vec4(1, 1, 1, 0.7)

@component
export class WPStatusCard extends BaseScriptComponent {
  @ui.label('<span style="color:#7dd3fc">WorldPatch status card</span>')
  @input
  @hint("Distance in front of the user (cm)")
  distanceCm: number = 90

  @input
  @hint("Vertical offset below eye level (cm)")
  belowEyeCm: number = 6

  readonly onDream = new Event<string>()
  readonly onRetry = new Event<void>()

  private cam: Transform
  private cardRoot: SceneObject
  private title: Text
  private body: Text
  private footer: Text
  private track: Sprite
  private blob: Sprite
  private accent: Sprite
  private flash: Sprite
  private retryObj: SceneObject
  private dockLabel: Text
  private debugText: Text = null
  private thumb: Sprite
  private thumbFrame: Sprite

  private mode: CardMode = CardMode.Hint
  private modeT0 = 0
  private busyT0 = -1
  private lastSec = -1
  private stageText = "Dreaming"
  private flashT = 0
  private fadeAt = -1
  private fadeT = -1
  private blobPos = new vec3(0, 0, 0.3)
  private cardScale = new vec3(1, 1, 1)

  onAwake(): void {
    this.cardRoot = global.scene.createSceneObject("Card")
    this.cardRoot.setParent(this.sceneObject)
    this.sceneObject.createComponent("Component.Canvas")

    // Glass backing
    const plateObj = global.scene.createSceneObject("Plate")
    plateObj.setParent(this.cardRoot)
    const plate = plateObj.createComponent(BackPlate.getTypeName()) as BackPlate
    plate.size = new vec2(CARD_W, CARD_H)

    const content = global.scene.createSceneObject("Content")
    content.setParent(this.cardRoot)
    content.getTransform().setLocalPosition(new vec3(0, 0, 0.6))

    // Accent glow along the top edge
    this.accent = new Sprite(content, "Accent", SpriteTextures.softRect, 1, COL_HINT, 0.05)
    this.accent.so.getTransform().setLocalScale(new vec3(CARD_W * 0.9, 1.2, 1))
    this.accent.so.getTransform().setLocalPosition(new vec3(0, CARD_H / 2 - 0.9, 0.05))

    this.title = makeText(content, "Title", 72, COL_HINT, Rect.create(-CARD_W / 2 + 1.5, CARD_W / 2 - 1.5, -1.6, 1.6))
    this.title.getSceneObject().getTransform().setLocalPosition(new vec3(0, 4.2, 0.2))
    this.body = makeText(content, "Body", 50, COL_BODY, Rect.create(-CARD_W / 2 + 1.5, CARD_W / 2 - 1.5, -3.4, 3.4))
    this.body.getSceneObject().getTransform().setLocalPosition(new vec3(0, -0.3, 0.2))
    this.footer = makeText(content, "Footer", 40, COL_FOOT, Rect.create(-CARD_W / 2 + 1.5, CARD_W / 2 - 1.5, -1, 1))
    this.footer.getSceneObject().getTransform().setLocalPosition(new vec3(0, -5.3, 0.2))

    // Indeterminate progress: faint track + bright sweeping blob along the bottom edge
    this.track = new Sprite(content, "Track", SpriteTextures.softRect, 1, new vec4(1, 1, 1, 0), 0.05)
    this.track.so.getTransform().setLocalScale(new vec3(CARD_W * 0.8, 0.5, 1))
    this.track.so.getTransform().setLocalPosition(new vec3(0, -CARD_H / 2 + 0.8, 0.05))
    this.blob = new Sprite(content, "Blob", SpriteTextures.glow, 3.2, new vec4(0.8, 0.6, 1, 0), 0.1)

    // Capture flash
    this.flash = new Sprite(content, "Flash", SpriteTextures.softRect, 1, new vec4(1, 1, 1, 0), 0.4)
    this.flash.so.getTransform().setLocalScale(new vec3(CARD_W * 1.15, CARD_H * 1.3, 1))

    // Captured-frame thumbnail ("polaroid") to the right of the card
    this.thumbFrame = new Sprite(this.cardRoot, "ThumbGlow", SpriteTextures.softRect, 1, new vec4(1, 1, 1, 0), 0.3)
    this.thumb = new Sprite(this.cardRoot, "Thumb", SpriteTextures.disc, 1, new vec4(1, 1, 1, 0), 0.4)
    this.thumb.so.enabled = false
    this.thumbFrame.so.enabled = false

    // Retry button (shown on error)
    this.retryObj = global.scene.createSceneObject("Retry")
    this.retryObj.setParent(content)
    this.retryObj.getTransform().setLocalPosition(new vec3(CARD_W / 2 - 6, -CARD_H / 2 + 2.2, 0.3))
    const retry = this.makeButton(this.retryObj, "Retry", 8, 3).btn
    retry.onTriggerUp.add(() => this.onRetry.invoke())
    this.retryObj.enabled = false

    // Fallback "Dream" dock button below the card (always visible)
    const dock = global.scene.createSceneObject("DreamDock")
    dock.setParent(this.sceneObject)
    dock.getTransform().setLocalPosition(new vec3(0, -CARD_H / 2 - 3.5, 0))
    const dockParts = this.makeButton(dock, "Dream", 12, 4)
    const dockBtn = dockParts.btn
    this.dockLabel = dockParts.label
    dockBtn.onTriggerUp.add((e) => this.onDream.invoke(srcName(e)))

    // Debug: Style switch (comic ink-line city + leaf-swirl flight <-> classic pastel city + sparkle flight)
    const sty = global.scene.createSceneObject("StyleDock")
    sty.setParent(this.sceneObject)
    sty.getTransform().setLocalPosition(new vec3(10, -CARD_H / 2 - 3.5, 0))
    const styParts = this.makeButton(sty, "Comic", 7, 3)
    styParts.btn.onTriggerUp.add(() => {
      WPStyle.comic = !WPStyle.comic
      styParts.label.text = WPStyle.comic ? "Comic" : "Classic"
      print("[WP] style -> " + (WPStyle.comic ? "comic" : "classic"))
    })

    // Diagnostics line above the card (not under cardRoot, so it stays visible when the card fades)
    this.debugText = makeText(this.sceneObject, "Debug", 26, new vec4(1, 1, 0.6, 0.9), Rect.create(-CARD_W / 2 - 4, CARD_W / 2 + 4, -1.2, 1.2), 0.6)
    this.debugText.getSceneObject().getTransform().setLocalPosition(new vec3(0, CARD_H / 2 + 1.6, 0.6))
    this.debugText.text = ""
    this.debugText.getSceneObject().enabled = false

    this.createEvent("OnStartEvent").bind(() => {
      this.cam = WorldCameraFinderProvider.getInstance().getTransform()
      this.showHint()
    })
    this.createEvent("UpdateEvent").bind(() => this.onUpdate())
  }

  private makeButton(host: SceneObject, label: string, w: number, h: number): {btn: Button; label: Text} {
    // Label first so the Canvas hierarchy sort draws it after (on top of) the button visual's parent pass;
    // the +0.6 cm Z lift keeps it clear of the button face.
    const t = makeText(host, label + "Label", 48, new vec4(1, 1, 1, 1), Rect.create(-w / 2, w / 2, -h / 2, h / 2), 0.6)
    t.text = label
    const btn = host.createComponent(Button.getTypeName()) as Button
    btn.setVariant({shape: "Capsule", style: "Primary"})
    btn.size = new vec3(w, h, 1)
    return {btn, label: t}
  }

  /** Re-anchor the card in front of the current head pose (yaw only, faces the user). */
  placeInFront(): void {
    if (!this.cam) return
    const camPos = this.cam.getWorldPosition()
    // Camera looks down its local -Z, so the view direction is -forward.
    const fwd = new vec3(-this.cam.forward.x, 0, -this.cam.forward.z)
    const flat = fwd.length > 0.001 ? fwd.normalize() : new vec3(0, 0, -1)
    const pos = camPos.add(flat.uniformScale(this.distanceCm)).add(new vec3(0, -this.belowEyeCm, 0))
    const tr = this.sceneObject.getTransform()
    tr.setWorldPosition(pos)
    tr.setWorldRotation(quat.lookAt(flat.uniformScale(-1), vec3.up()))
  }

  private setMode(m: CardMode, titleColor: vec4): void {
    this.mode = m
    this.modeT0 = getTime()
    this.title.textFill.color = titleColor
    this.accent.setColor(titleColor.x, titleColor.y, titleColor.z, 0.9)
    this.retryObj.enabled = m === CardMode.Error
    this.fadeAt = -1
    this.fadeT = -1
    this.cardScale.x = this.cardScale.y = this.cardScale.z = 1
    this.cardRoot.getTransform().setLocalScale(this.cardScale)
    this.cardRoot.enabled = true
    if (m !== CardMode.Dreaming) {
      this.busyT0 = -1
      this.track.setAlpha(0)
      this.blob.setAlpha(0)
    }
  }

  showHint(): void {
    this.setMode(CardMode.Hint, COL_HINT)
    this.placeInFront()
    this.title.text = "WorldPatch"
    this.body.text = "Tap the button on your left wrist (or Dream below), say what this place should become, tap again."
    this.footer.text = "Waffle Vision"
    this.fadeAt = getTime() + 8
  }

  showListening(): void {
    this.setMode(CardMode.Listening, COL_LISTEN)
    this.hideThumbnail()
    this.placeInFront()
    this.title.text = "Listening…"
    this.body.text = "Say how this place should change…"
    this.footer.text = "Tap again when you're done"
  }

  setTranscript(text: string): void {
    if (this.mode === CardMode.Listening) this.body.text = text.length > 0 ? "“" + text + "”" : "…"
  }

  /** Final prompt known; we are waiting 1 s before the capture. */
  showPrompt(prompt: string, usedDefault: boolean): void {
    this.setMode(CardMode.Dreaming, COL_DREAM)
    this.title.text = "Hold still…"
    this.body.text = "“" + prompt + "”"
    this.footer.text = usedDefault ? "No speech heard — using the default prompt" : "Capturing in 1 s"
    this.busyT0 = getTime()
    this.stageText = "Capturing"
    this.lastSec = -1
  }

  /** Shows the captured camera frame next to the card. */
  setThumbnail(tex: Texture): void {
    const w = tex.getWidth()
    const h = tex.getHeight()
    const height = CARD_H * 0.95
    const width = h > 0 ? (height * w) / h : height
    this.thumb.material.mainPass.baseTex = tex
    this.thumb.setColor(1, 1, 1, 1)
    const x = CARD_W / 2 + width / 2 + 1.2
    this.thumb.so.getTransform().setLocalScale(new vec3(width, height, 1))
    this.thumb.so.getTransform().setLocalPosition(new vec3(x, 0, 0.4))
    this.thumbFrame.so.getTransform().setLocalScale(new vec3(width * 1.25, height * 1.2, 1))
    this.thumbFrame.so.getTransform().setLocalPosition(new vec3(x, 0, 0.3))
    this.thumbFrame.setColor(0.8, 0.7, 1, 0.35)
    this.thumb.so.enabled = true
    this.thumbFrame.so.enabled = true
  }

  hideThumbnail(): void {
    this.thumb.so.enabled = false
    this.thumbFrame.so.enabled = false
  }

  /** White flash on the card (call at the shutter moment). */
  flashNow(): void {
    this.flashT = 0.35
  }

  /** Updates the stage label shown in the title, e.g. "Dreaming", "Downloading". */
  setStage(stage: string): void {
    this.stageText = stage
    this.title.text = stage + "…"
    this.lastSec = -1
  }

  showDone(prompt: string, timings: string): void {
    this.setMode(CardMode.Done, COL_DONE)
    this.title.text = "Done"
    this.body.text = "“" + prompt + "”"
    this.footer.text = timings
    this.fadeAt = getTime() + 3
  }

  showError(msg: string): void {
    this.setMode(CardMode.Error, COL_ERROR)
    this.title.text = "Something went wrong"
    this.body.text = msg
    this.footer.text = "Tap Retry, or Dream to start over"
  }

  showInfo(title: string, msg: string): void {
    this.setMode(CardMode.Hint, COL_HINT)
    this.placeInFront()
    this.title.text = title
    this.body.text = msg
    this.footer.text = ""
    this.fadeAt = getTime() + 2.5
  }

  /** Adds a short note line under the current body text (e.g. "(photo from start)"). */
  appendBody(note: string): void {
    if (note.length > 0 && this.body.text.indexOf(note) < 0) this.body.text = this.body.text + "\n" + note
  }

  /** Small diagnostics line above the card; empty string hides it. */
  setDebug(line: string): void {
    if (!this.debugText) return
    const on = line.length > 0
    if (this.debugText.getSceneObject().enabled !== on) this.debugText.getSceneObject().enabled = on
    if (on && this.debugText.text !== line) this.debugText.text = line
  }

  setDockLabel(label: string): void {
    if (this.dockLabel && this.dockLabel.text !== label) this.dockLabel.text = label
  }

  private onUpdate(): void {
    const now = getTime()
    const dt = getDeltaTime()

    // Flash
    if (this.flashT > 0) {
      this.flashT = Math.max(0, this.flashT - dt)
      this.flash.setAlpha(Math.pow(this.flashT / 0.35, 1.5) * 0.95)
    }

    // Busy: elapsed seconds (text only changes once per second) + sweeping blob
    if (this.mode === CardMode.Dreaming && this.busyT0 >= 0) {
      const el = now - this.busyT0
      const sec = Math.floor(el)
      if (sec !== this.lastSec && this.stageText !== "Capturing") {
        this.lastSec = sec
        this.footer.text = sec + " s"
      }
      const phase = (el * 0.55) % 1
      const e = phase < 0.5 ? 2 * phase * phase : 1 - Math.pow(-2 * phase + 2, 2) / 2
      this.blobPos.x = (e - 0.5) * CARD_W * 0.8
      this.blobPos.y = -CARD_H / 2 + 0.8
      this.blob.so.getTransform().setLocalPosition(this.blobPos)
      const pulse = 0.5 + 0.5 * Math.sin(el * 4)
      this.blob.setColor(0.65 + 0.35 * pulse, 0.55, 1.0, 0.95)
      this.track.setAlpha(0.18)
      this.accent.setAlpha(0.55 + 0.4 * pulse)
    }

    // Listening: breathing accent
    if (this.mode === CardMode.Listening) {
      this.accent.setAlpha(0.5 + 0.45 * (0.5 + 0.5 * Math.sin((now - this.modeT0) * 7)))
    }

    // Auto fade (shrink + hide)
    if (this.fadeAt > 0 && now >= this.fadeAt) {
      if (this.fadeT < 0) this.fadeT = 0
      this.fadeT += dt
      const k = Math.min(1, this.fadeT / 0.45)
      const s = 1 - k * k
      this.cardScale.x = this.cardScale.y = this.cardScale.z = Math.max(0.001, s)
      this.cardRoot.getTransform().setLocalScale(this.cardScale)
      if (k >= 1) {
        this.cardRoot.enabled = false
        this.fadeAt = -1
        this.fadeT = -1
      }
    }
  }
}
