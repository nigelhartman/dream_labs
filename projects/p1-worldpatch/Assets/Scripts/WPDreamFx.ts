// WorldPatch dream FX (plain class driven by WPController's UpdateEvent):
//  1. countdown(): head-locked ring with a round live-camera cutout + big number + gradient progress ring
//  0. showListening(): prominent head-locked "I'm listening" panel with the live transcript and a level orb
//  2. showPhoto(): the captured photo appears in front of the capture pose as a 50x50 grid of tiles
//     and ripples ("waves") while the server dreams
//  3. setTexture(): swaps the tiles to the dreamed (edited) image
//  4. fly(): every tile flies back along its view ray to its 3D target (depth grid from the server)
//     and assembles where the splat appears; empty tiles fly away and dissolve; then all tiles shrink away.
// One RenderMeshVisual for all tiles (one draw call); vertices are rewritten while animating only.
import {PreviewMouse} from "./WPMouse"
import {WPStyle} from "./WPStyle"
import {HandInputData} from "InteractionKit.lspkg/Providers/HandInputData/HandInputData"
import {CapturePose} from "./WPSplatPatches"
import {getQuadMesh, makeRadialTexture, makeText, Sprite, SpriteTextures} from "./WPSpriteKit"

const SPRITE_MAT: Material = requireAsset("../WorldPatch/Materials/WP_Sprite.mat") as Material
const GHOST_MAT: Material = requireAsset("../WorldPatch/Materials/WP_Ghost.mat") as Material // opacity mask: soft fade to the edges

const N = 50 // tiles per side for the flight (device: 100x100 cost 105 ms/frame = ~10 fps; 50x50 is ~4x cheaper)
const PHOTO_W = 46 // cm, photo width
const PHOTO_D = 75 // cm in front of the capture pose
const PHOTO_DROP = 6 // cm below eye line
const FLOATS = 5 // position3 uv2 (no normals: less to upload per frame)
const FLY_S = 1.6 // per-tile flight time
const STAGGER_S = 0.7 // start delay: a wave from the centre outward
const SHRINK_S = 0.9 // tiles shrink after arrival
const GHOSTS: number[][] = [[0.55, 0.35], [-0.55, -0.35], [0.35, -0.6], [-0.35, 0.6]] // blur copies offset (cm)
const DREAM_VIOLET = [0.74, 0.58, 1.0] // photo tint while dreaming (Dream Labs palette)
const DREAM_PINK = [1.0, 0.66, 0.9] // ... drifts between violet and pink with the waves
const TEX_STAR: Texture = requireAsset("../Icons/portal_spark.png") as Texture
const GHOST_INSET = 0.9 // blur copies at 90 % size: max drift (~2 cm) stays inside the 46 cm photo
const M = 40 // continuous photo surface while waiting: (M+1)^2 = 1681 verts, no visible cuts
const CORNER_R = 3.2 // cm, rounded photo corners
const GLOW_CM = 4.5 // halo width around the photo edge
const G = 16 // halo mesh grid (waves with the photo)
const MAX_TOUCH = 6 // thumb/index/middle tips of both hands
const MAX_DROPS = 8 // ripple rings started by touches
const TOUCH_NEAR_CM = 3 // a fingertip this close to the photo plane (or behind it) touches it

const glowTexCache: {[k: string]: Texture} = {}
/** Soft halo hugging a rounded rect of the photo's aspect: transparent inside, fading out over GLOW_CM. */
function photoGlowTex(aspect: number): Texture {
  const key = aspect.toFixed(2)
  if (glowTexCache[key]) return glowTexCache[key]
  const qw = PHOTO_W + 2 * GLOW_CM
  const qh = PHOTO_W * aspect + 2 * GLOW_CM
  const W = 128
  const H = Math.max(16, Math.round((W * qh) / qw))
  const tex = ProceduralTextureProvider.createWithFormat(W, H, TextureFormat.RGBA8Unorm)
  const px = new Uint8Array(W * H * 4)
  const hx = PHOTO_W / 2 - CORNER_R
  const hy = (PHOTO_W * aspect) / 2 - CORNER_R
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const cx = ((x + 0.5) / W - 0.5) * qw
      const cy = ((y + 0.5) / H - 0.5) * qh
      const dx = Math.max(Math.abs(cx) - hx, 0)
      const dy = Math.max(Math.abs(cy) - hy, 0)
      const d = Math.sqrt(dx * dx + dy * dy) - CORNER_R // signed distance to the photo edge (cm)
      let a = d < 0 ? 0.25 : Math.pow(Math.max(0, 1 - d / GLOW_CM), 2)
      a = Math.max(0, Math.min(1, a))
      const v = Math.round(a * 255)
      const i = (y * W + x) * 4
      px[i] = v
      px[i + 1] = v
      px[i + 2] = v
      px[i + 3] = v
    }
  }
  ;(tex.control as ProceduralTextureProvider).setPixels(0, 0, W, H, px)
  glowTexCache[key] = tex
  return tex
}
const COUNT_R_OUT = 6.3 // progress ring (cm at 55 cm)
const COUNT_R_IN = 5.6
const CAM_R = 5.2 // live camera cutout radius
const SEGS = 72
const RO_HUD = 200 // render order for head-locked HUD (no depth test)
const COUNT_HINT = "Lower your arms · look at the spot · hold still"

export interface FxIntrinsics {
  width: number
  height: number
  fx: number
  fy: number
  cx: number
  cy: number
}

enum Mode {
  Off,
  Appear,
  Waves,
  Fly
}

function easeInOutSine(t: number): number {
  return -(Math.cos(Math.PI * t) - 1) / 2
}

export class DreamFx {
  // comic/classic Style switch: materials swapped when a countdown / listening panel starts
  private cdPrm: Material = null
  private cdBgm: Material = null
  private cdVig: Sprite = null
  private lsBack: Sprite = null
  private cdTitle: Text = null // titles turn cream in comic, lavender in classic
  private lsTitle: Text = null
  private photoFrame: Sprite = null

  private root: SceneObject
  // tiles
  private holder: SceneObject
  private mb: MeshBuilder
  private visual: RenderMeshVisual
  private mat: Material
  private verts: number[] = new Array(N * N * 4 * FLOATS).fill(0)
  private start: Float32Array = new Float32Array(N * N * 3) // tile centre at the photo
  private startHalf = new vec2(1, 1)
  private target: Float32Array = new Float32Array(N * N * 3)
  private targetHalf: Float32Array = new Float32Array(N * N)
  private hasTarget: Uint8Array = new Uint8Array(N * N)
  private delay: Float32Array = new Float32Array(N * N)
  private bump: Float32Array = new Float32Array(N * N * 3)
  private mode = Mode.Off
  private t0 = 0
  private aspect = 0.75
  private flyResolve: () => void = null
  private frame = 0
  private ghosts: {so: SceneObject; mat: Material; vis: RenderMeshVisual}[] = []
  private tint = new vec4(1, 1, 1, 1)
  private ghostPos = new vec3(0, 0, 0)
  private ghostScale = new vec3(GHOST_INSET, GHOST_INSET, GHOST_INSET)
  private waveMb: MeshBuilder = null
  private waveVis: RenderMeshVisual = null
  private waveVerts: number[] = new Array((M + 1) * (M + 1) * FLOATS).fill(0)
  private waveBase: number[] = new Array((M + 1) * (M + 1) * 2).fill(0)
  private inside: Uint8Array = new Uint8Array(N * N)
  private holderPos = new vec3(0, 0, 0)
  private holderBase = new vec3(0, 0, 0)
  private perfAcc = 0
  private perfN = 0
  private radial: Float32Array = new Float32Array(N * N) // 0 centre .. 1 corner
  // countdown
  private cd: SceneObject = null
  private cdMb: MeshBuilder
  private cdText: Text
  private cdT0 = 0
  private cdDur = 3
  private cdResolve: () => void = null
  private cdCam: Transform = null
  private cdLastSegs = -1
  private cdCamTex: Texture = null
  private cdCamSo: SceneObject = null
  private cdCamMat: Material = null
  private cdCamAspect = -1
  private cdTip: Sprite = null
  private cdHalo: Sprite = null
  private tmpV = new vec3(0, 0, 0)
  private tmpS = new vec3(1, 1, 1)
  private photoGlow: Sprite = null // (unused now: the halo is a waving mesh, see glowMb)
  private glowMb: MeshBuilder = null
  private glowMat: Material = null
  private glowVerts: number[] = new Array((G + 1) * (G + 1) * FLOATS).fill(0)
  private glowCol = new vec4(0.6, 0.42, 1, 0)
  // touch: fingertips near the photo dent it and send ripples (something to play with while waiting)
  private hands = [HandInputData.getInstance().getHand("right"), HandInputData.getInstance().getHand("left")]
  private touchX: number[] = new Array(MAX_TOUCH).fill(0)
  private touchY: number[] = new Array(MAX_TOUCH).fill(0)
  private touchD: number[] = new Array(MAX_TOUCH).fill(0) // dent depth (cm)
  private touchN = 0
  private dropX: number[] = new Array(MAX_DROPS).fill(0)
  private dropY: number[] = new Array(MAX_DROPS).fill(-999)
  private dropT: number[] = new Array(MAX_DROPS).fill(-999)
  private dropNext = 0
  private lastDropT = 0
  private waveT = 0
  private dOut = new vec3(0, 0, 0)
  private glowScale = new vec3(1, 1, 1)

  constructor(parent: SceneObject) {
    this.root = global.scene.createSceneObject("DreamFx")
    this.root.setParent(parent)
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const dx = (i + 0.5) / N - 0.5
        const dy = (j + 0.5) / N - 0.5
        const r = Math.min(1, Math.sqrt(dx * dx + dy * dy) / 0.7071)
        this.radial[j * N + i] = r
        this.delay[j * N + i] = STAGGER_S * (0.8 * r + 0.2 * Math.random())
      }
    }
  }

  // ------------------------------------------------------------------ caption (head-locked status line)
  private cap: SceneObject = null
  private capText: Text
  private capCam: Transform = null
  private capUntil = -1
  private capA = 0 // current fade 0..1
  private capHiding = false
  private capCol = new vec4(0.85, 0.93, 1, 1)

  /** Soft head follow (12-11 polish): HUD trails the head with a short lag instead of being welded to it. */
  private follow(t: Transform, cam: Transform, dist: number, down: number, snap: boolean): void {
    const p = cam.getWorldPosition()
    const target = p.sub(cam.forward.uniformScale(dist)).sub(cam.up.uniformScale(down))
    const rot = cam.getWorldRotation()
    if (snap) {
      t.setWorldPosition(target)
      t.setWorldRotation(rot)
      return
    }
    const k = 1 - Math.exp(-Math.min(0.1, getDeltaTime()) * 10)
    t.setWorldPosition(vec3.lerp(t.getWorldPosition(), target, k))
    t.setWorldRotation(quat.slerp(t.getWorldRotation(), rot, k))
  }

  /** Small head-locked line below the view centre. secs > 0: hides after that many seconds. */
  caption(cam: Transform, text: string, secs: number = 0): void {
    if (!this.cap) {
      this.cap = global.scene.createSceneObject("Caption")
      this.cap.setParent(this.root)
      this.capText = makeText(this.cap, "CaptionText", 46, new vec4(0.85, 0.93, 1, 1), Rect.create(-22, 22, -3, 3), 0)
      this.capText.depthTest = false
    }
    this.capCam = cam
    this.capText.text = text
    const fresh = !this.cap.enabled
    this.cap.enabled = true
    this.capHiding = false
    if (fresh) {
      this.capA = 0
      this.capCol.w = 0
      this.capText.textFill.color = this.capCol // no one-frame flash before the fade starts
    }
    this.capUntil = secs > 0 ? getTime() + secs : -1
    this.placeCaption(fresh)
  }

  /** Fades the caption out (0.35 s) instead of popping it away. */
  hideCaption(): void {
    if (this.cap && this.cap.enabled) this.capHiding = true
    this.capUntil = -1
  }

  private placeCaption(snap: boolean = false): void {
    if (!this.cap || !this.capCam) return
    this.follow(this.cap.getTransform(), this.capCam, 60, 15, snap)
  }

  private updateCaption(now: number, dt: number): void {
    if (!this.cap || !this.cap.enabled) return
    if (this.capUntil > 0 && now > this.capUntil) this.hideCaption()
    const target = this.capHiding ? 0 : 1
    const rate = this.capHiding ? 1 / 0.35 : 1 / 0.2
    this.capA = target > this.capA ? Math.min(1, this.capA + dt * rate) : Math.max(0, this.capA - dt * rate)
    this.capCol.w = this.capA * this.capA * (3 - 2 * this.capA)
    this.capText.textFill.color = this.capCol
    if (this.capHiding && this.capA <= 0) {
      this.cap.enabled = false
      this.capHiding = false
      return
    }
    this.placeCaption()
  }

  // ------------------------------------------------------------------ listening panel (head-locked, prominent)
  private ls: SceneObject = null
  private lsCam: Transform = null
  private lsBody: Text
  private lsOrb: Sprite
  private lsCore: Sprite
  private lsStars: Sprite[] = []
  private lsT0 = 0
  private lsLevel = 0
  private lsTarget = 0
  private lsHideT = -1 // >= 0: closing animation started at this time

  /**
   * Shows / updates the "I'm listening" panel with the live transcript. level 0..1 = mic loudness (drives the orb).
   * Call on every partial (and optionally every frame with a fresh level); hideListening() when done.
   */
  showListening(cam: Transform, text: string, level: number): void {
    this.ensureListening()
    this.lsCam = cam
    const body = text && text.trim().length > 0 ? "\u201C" + text.trim() + "\u201D" : "\u2026"
    if (this.lsBody.text !== body) this.lsBody.text = body
    this.lsTarget = Math.max(0, Math.min(1, level || 0))
    const fresh = !this.ls.enabled
    if (fresh || this.lsHideT >= 0) {
      this.ls.enabled = true
      if (fresh) {
        this.lsT0 = getTime()
        this.applyStyle()
      }
      this.lsHideT = -1
    }
    if (fresh) this.follow(this.ls.getTransform(), cam, 58, 6.5, true)
    this.placeListening(getTime())
  }

  /** Shrinks + closes the panel (0.22 s) instead of popping it away. */
  hideListening(): void {
    if (this.ls && this.ls.enabled && this.lsHideT < 0) this.lsHideT = getTime()
  }

  get listening(): boolean {
    return !!this.ls && this.ls.enabled && this.lsHideT < 0
  }

  private ensureListening(): void {
    if (this.ls) return
    this.ls = global.scene.createSceneObject("Listening")
    this.ls.setParent(this.root)
    this.ls.enabled = false
    const W = 36
    const H = W * (LS_TEX_H / LS_TEX_W)
    const back = new Sprite(this.ls, "Back", listeningBackTex(), 1, new vec4(1, 1, 1, 1), 0)
    this.lsBack = back
    back.so.getTransform().setLocalScale(new vec3(W, H, 1))
    back.material.mainPass.depthTest = false
    back.visual.setRenderOrder(RO_HUD + 20)
    const ox = -W / 2 + 6.2
    this.lsOrb = new Sprite(this.ls, "Orb", SpriteTextures.glow, 8, new vec4(0.6, 0.42, 1, 0.9), 0.05)
    this.lsCore = new Sprite(this.ls, "Core", SpriteTextures.disc, 2.4, new vec4(1, 0.9, 0.97, 1), 0.08)
    for (const sp of [this.lsOrb, this.lsCore]) {
      sp.so.getTransform().setLocalPosition(new vec3(ox, 0, sp === this.lsOrb ? 0.05 : 0.08))
      sp.material.mainPass.depthTest = false
    }
    this.lsOrb.visual.setRenderOrder(RO_HUD + 21)
    this.lsCore.visual.setRenderOrder(RO_HUD + 22)
    for (let i = 0; i < 3; i++) {
      const st = new Sprite(this.ls, "Star" + i, TEX_STAR, 1.6, new vec4(1, 0.95, 0.85, 0.9), 0.1)
      st.material.mainPass.depthTest = false
      st.visual.setRenderOrder(RO_HUD + 23)
      this.lsStars.push(st)
    }
    const title = makeText(this.ls, "Title", 34, new vec4(0.82, 0.74, 1, 1), Rect.create(-W / 2 + 11, W / 2 - 1.5, -1.2, 1.2), 0.1)
    this.lsTitle = title
    title.depthTest = false
    title.horizontalAlignment = HorizontalAlignment.Left
    title.setRenderOrder(RO_HUD + 24)
    title.getSceneObject().getTransform().setLocalPosition(new vec3(0, H / 2 - 2.6, 0.1))
    title.text = "I'm listening \u2014 tell me your dream"
    this.lsBody = makeText(this.ls, "Body", 46, new vec4(1, 0.96, 0.9, 1), Rect.create(-W / 2 + 11, W / 2 - 1.5, -H / 2 + 1, H / 2 - 4.4), 0.1)
    this.lsBody.depthTest = false
    this.lsBody.horizontalAlignment = HorizontalAlignment.Left
    this.lsBody.verticalAlignment = VerticalAlignment.Top
    this.lsBody.setRenderOrder(RO_HUD + 24)
  }

  private placeListening(now: number): void {
    if (!this.ls || !this.lsCam) return
    const t = this.ls.getTransform()
    this.follow(t, this.lsCam, 58, 6.5, false) // 12-11: a bit lower, soft follow
    // pop in (easeOutBack, 0.3 s)
    const k = Math.min(1, (now - this.lsT0) / 0.3)
    const c1 = 1.70158
    const e = 1 + (c1 + 1) * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2)
    let sc = 0.6 + 0.4 * e
    if (this.lsHideT >= 0) {
      const h = Math.min(1, (now - this.lsHideT) / 0.22)
      sc *= 1 - h * h
      if (h >= 1) {
        this.ls.enabled = false
        this.lsHideT = -1
        return
      }
    }
    this.tmpS.x = sc
    this.tmpS.y = sc
    this.tmpS.z = sc
    t.setLocalScale(this.tmpS)
  }

  private updateListening(now: number, dt: number): void {
    if (!this.ls || !this.ls.enabled) return
    this.placeListening(now)
    if (!this.ls.enabled) return
    // level: fast attack, slow release; idle breathing so the orb never looks dead
    const a = this.lsTarget > this.lsLevel ? Math.min(1, dt * 18) : Math.min(1, dt * 3)
    this.lsLevel += (this.lsTarget - this.lsLevel) * a
    this.lsTarget *= Math.max(0, 1 - dt * 2)
    const t = now - this.lsT0
    const breath = 0.5 + 0.5 * Math.sin(t * 2.4)
    const L = this.lsLevel
    const W = 36
    const ox = -W / 2 + 6.2
    const orbS = 5 + 1.5 * breath + 4.5 * L
    this.tmpS.x = orbS
    this.tmpS.y = orbS
    this.tmpS.z = 1
    this.lsOrb.so.getTransform().setLocalScale(this.tmpS)
    if (WPStyle.comic) this.lsOrb.setColor(0.78 + 0.22 * L, 0.88 + 0.08 * L, 1, 0.55 + 0.35 * L) // light blue -> white
    else this.lsOrb.setColor(0.58 + 0.4 * L, 0.42 + 0.15 * L, 1 - 0.12 * L, 0.65 + 0.35 * L)
    const coreS = 2.2 + 0.4 * breath + 1.4 * L
    this.tmpS.x = coreS
    this.tmpS.y = coreS
    this.lsCore.so.getTransform().setLocalScale(this.tmpS)
    for (let i = 0; i < this.lsStars.length; i++) {
      const ang = t * (0.9 + 0.3 * i) + (i * Math.PI * 2) / 3
      const rad = 3.2 + 0.8 * Math.sin(t * 1.7 + i) + 1.5 * L
      this.tmpV.x = ox + Math.cos(ang) * rad
      this.tmpV.y = Math.sin(ang) * rad
      this.tmpV.z = 0.1
      this.lsStars[i].so.getTransform().setLocalPosition(this.tmpV)
      this.lsStars[i].setAlpha(0.45 + 0.45 * (0.5 + 0.5 * Math.sin(t * 3 + i * 2)))
    }
  }

  // ------------------------------------------------------------------ countdown

  /** Comic (hand-drawn ink, mural blue/yellow) or classic (violet gradient) look for the HUD rings + panel. */
  private applyStyle(): void {
    const c = WPStyle.comic
    if (this.cdPrm) {
      this.cdPrm.mainPass.baseTex = c ? comicStrokeTex() : gradientTex()
      this.cdBgm.mainPass.baseTex = c ? comicTrackTex() : SpriteTextures.disc
      this.cdBgm.mainPass.baseColor = c ? new vec4(1, 0.97, 0.9, 0.5) : new vec4(0.72, 0.64, 1.0, 0.25)
      this.cdVig.material.mainPass.baseTex = c ? comicVignetteTex() : vignetteTex()
      this.cdHalo.so.enabled = !c
      this.cdText.outlineSettings.fill.color = c ? new vec4(0.16, 0.27, 0.6, 0.95) : new vec4(0.33, 0.2, 0.7, 0.9)
    }
    if (this.cdTitle) this.cdTitle.textFill.color = c ? new vec4(1, 0.95, 0.82, 0.95) : new vec4(0.85, 0.78, 1, 0.95)
    if (this.lsTitle) this.lsTitle.textFill.color = c ? new vec4(1, 0.95, 0.82, 1) : new vec4(0.82, 0.74, 1, 1)
    if (this.lsBack) this.lsBack.material.mainPass.baseTex = c ? comicListeningTex() : listeningBackTex()
  }

  /** Head-locked 3-2-1 ring; resolves after `seconds`. */
  countdown(cam: Transform, seconds: number): Promise<void> {
    this.ensureCountdown()
    this.cdCam = cam
    this.cdDur = seconds
    this.cdT0 = getTime()
    this.cdLastSegs = -1
    this.applyStyle()
    this.cd.enabled = true
    this.placeCountdown()
    return new Promise<void>((resolve) => (this.cdResolve = resolve))
  }

  cancelCountdown(): void {
    if (this.cd) this.cd.enabled = false
    if (this.cdResolve) {
      const r = this.cdResolve
      this.cdResolve = null
      r()
    }
  }

  /** Live camera texture for the round cutout in the countdown (e.g. CameraModule.requestCamera(...) texture). */
  setCameraTexture(tex: Texture): void {
    this.cdCamTex = tex
    if (this.cd) this.applyCameraTexture()
  }

  private applyCameraTexture(): void {
    const tex = this.cdCamTex
    if (!tex) {
      if (this.cdCamSo) this.cdCamSo.enabled = false
      return
    }
    const w = tex.getWidth()
    const h = tex.getHeight()
    const a = w > 0 && h > 0 ? w / h : 4 / 3
    if (!this.cdCamSo) {
      this.cdCamSo = global.scene.createSceneObject("CamCutout")
      this.cdCamSo.setParent(this.cd)
      this.cdCamSo.getTransform().setLocalPosition(new vec3(0, 0, 0.02))
      const v = this.cdCamSo.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
      v.mesh = getQuadMesh()
      this.cdCamMat = GHOST_MAT.clone()
      this.cdCamMat.mainPass.baseColor = new vec4(0.96, 0.92, 1, 1) // faint lavender wash
      this.cdCamMat.mainPass.depthTest = false
      this.cdCamMat.mainPass.depthWrite = false
      v.mainMaterial = this.cdCamMat
      v.setRenderOrder(RO_HUD + 2)
    }
    this.cdCamMat.mainPass.baseTex = tex
    if (Math.abs(a - this.cdCamAspect) > 0.01) {
      // quad keeps the camera aspect (no squash); the mask cuts the centred circle of radius CAM_R
      this.cdCamAspect = a
      const qw = a >= 1 ? 2 * CAM_R * a : 2 * CAM_R
      const qh = a >= 1 ? 2 * CAM_R : (2 * CAM_R) / a
      this.cdCamSo.getTransform().setLocalScale(new vec3(qw, qh, 1))
      const ph = 96
      const pw = Math.max(8, Math.round(ph * (qw / qh)))
      const rad = Math.min(pw, ph) / 2
      this.cdCamMat.mainPass.opacityTex = makeRGBATexture(pw, ph, (x, y, o) => {
        const d = Math.sqrt((x - pw / 2) * (x - pw / 2) + (y - ph / 2) * (y - ph / 2)) / rad
        const al = 1 - smoothstep(0.95, 1.0, d)
        o[0] = al
        o[1] = al
        o[2] = al
        o[3] = al
      })
    }
    this.cdCamSo.enabled = true
  }

  private ensureCountdown(): void {
    if (this.cd) return
    this.cd = global.scene.createSceneObject("Countdown")
    this.cd.setParent(this.root)
    const hud = (sp: Sprite, ro: number): Sprite => {
      sp.material.mainPass.depthTest = false
      sp.visual.setRenderOrder(ro)
      return sp
    }
    // violet halo behind everything, then a navy disc (shown when there is no camera texture / while it loads)
    this.cdHalo = hud(new Sprite(this.cd, "Halo", haloRingTex(), COUNT_R_OUT * 3.2, new vec4(0.55, 0.38, 1, 0.45), -0.05), RO_HUD)
    hud(new Sprite(this.cd, "CamBack", SpriteTextures.disc, CAM_R * 2, new vec4(0.11, 0.09, 0.26, 0.7), 0), RO_HUD + 1)
    // live camera cutout (RO_HUD + 2) is created in applyCameraTexture()
    // dreamy inner vignette over the camera edge: violet -> transparent towards the centre
    this.cdVig = hud(new Sprite(this.cd, "Vignette", vignetteTex(), CAM_R * 2, new vec4(1, 1, 1, 0.9), 0.04), RO_HUD + 3)
    // track ring (dim lavender)
    const bg = global.scene.createSceneObject("Track")
    bg.setParent(this.cd)
    bg.getTransform().setLocalPosition(new vec3(0, 0, 0.06))
    const bgv = bg.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    bgv.mesh = this.ringMesh(SEGS, 1).getMesh()
    const bgm = SPRITE_MAT.clone()
    bgm.mainPass.baseTex = SpriteTextures.disc
    bgm.mainPass.baseColor = new vec4(0.72, 0.64, 1.0, 0.25)
    bgm.mainPass.depthTest = false
    bgv.mainMaterial = bgm
    this.cdBgm = bgm
    bgv.setRenderOrder(RO_HUD + 4)
    // progress ring: violet -> pink -> peach gradient along the ring (uv.x = angle)
    const pr = global.scene.createSceneObject("Progress")
    pr.setParent(this.cd)
    pr.getTransform().setLocalPosition(new vec3(0, 0, 0.08))
    this.cdMb = this.ringMesh(SEGS, 1)
    const prv = pr.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    prv.mesh = this.cdMb.getMesh()
    const prm = SPRITE_MAT.clone()
    prm.mainPass.baseTex = gradientTex()
    prm.mainPass.baseColor = new vec4(1, 1, 1, 1)
    prm.mainPass.depthTest = false
    prv.mainMaterial = prm
    this.cdPrm = prm
    prv.setRenderOrder(RO_HUD + 5)
    // cream star riding the head of the progress ring
    this.cdTip = hud(new Sprite(this.cd, "Tip", TEX_STAR, 3.2, new vec4(1, 1, 1, 1), 0.1), RO_HUD + 6)
    // big number over the camera, outlined so it reads on any background
    this.cdText = makeText(this.cd, "Count", 150, new vec4(1, 0.97, 0.92, 1), Rect.create(-5, 5, -5, 5), 0.12)
    this.cdText.depthTest = false
    this.cdText.outlineSettings.enabled = true
    this.cdText.outlineSettings.size = 0.18
    this.cdText.outlineSettings.fill.color = new vec4(0.33, 0.2, 0.7, 0.9)
    this.cdText.setRenderOrder(RO_HUD + 7)
    const title = makeText(this.cd, "Title", 34, new vec4(0.85, 0.78, 1, 0.95), Rect.create(-14, 14, -1.2, 1.2), 0.12)
    title.depthTest = false
    title.setRenderOrder(RO_HUD + 7)
    title.getSceneObject().getTransform().setLocalPosition(new vec3(0, COUNT_R_OUT + 2.2, 0.12))
    title.text = "Dream photo in"
    this.cdTitle = title
    const hint = makeText(this.cd, "Hint", 40, new vec4(1, 0.95, 0.88, 1), Rect.create(-17, 17, -2.6, 2.6), 0.12)
    hint.depthTest = false
    hint.setRenderOrder(RO_HUD + 7)
    hint.dropshadowSettings.enabled = true
    hint.dropshadowSettings.fill.color = new vec4(0.12, 0.08, 0.3, 0.8)
    hint.getSceneObject().getTransform().setLocalPosition(new vec3(0, -COUNT_R_OUT - 3.2, 0.12))
    hint.text = COUNT_HINT
    this.applyCameraTexture()
  }

  /** Ring of SEGS segments; vertices for the full ring, indices for `frac` of it. uv.x runs 0..1 along the ring. */
  private ringMesh(segs: number, frac: number): MeshBuilder {
    const mb = new MeshBuilder([
      {name: "position", components: 3},
      {name: "normal", components: 3},
      {name: "texture0", components: 2}
    ])
    mb.topology = MeshTopology.Triangles
    mb.indexType = MeshIndexType.UInt16
    const v: number[] = []
    for (let s = 0; s <= segs; s++) {
      // clockwise from 12 o'clock
      const a = Math.PI / 2 - (s / segs) * Math.PI * 2
      const c = Math.cos(a)
      const sn = Math.sin(a)
      const u = s / segs
      v.push(c * COUNT_R_OUT, sn * COUNT_R_OUT, 0, 0, 0, 1, u, 0.9)
      v.push(c * COUNT_R_IN, sn * COUNT_R_IN, 0, 0, 0, 1, u, 0.1)
    }
    mb.appendVerticesInterleaved(v)
    mb.appendIndices(this.ringIndices(Math.round(segs * frac)))
    mb.updateMesh()
    return mb
  }

  private ringIndices(n: number): number[] {
    const idx: number[] = []
    for (let s = 0; s < n; s++) {
      const a = s * 2
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    }
    return idx
  }

  private placeCountdown(): void {
    if (!this.cdCam) return
    const p = this.cdCam.getWorldPosition()
    const fwd = this.cdCam.forward // camera looks along -forward in LS
    const t = this.cd.getTransform()
    t.setWorldPosition(p.sub(fwd.uniformScale(55)))
    t.setWorldRotation(this.cdCam.getWorldRotation())
  }

  private updateCountdown(now: number): void {
    if (!this.cd || !this.cd.enabled) return
    this.placeCountdown()
    // 12-11 polish: pop in (easeOutBack 0.3 s) instead of appearing in one frame
    {
      const k = Math.min(1, (now - this.cdT0) / 0.3)
      const c1 = 1.70158
      const e = 1 + (c1 + 1) * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2)
      const sc = 0.55 + 0.45 * e
      this.tmpS.x = sc
      this.tmpS.y = sc
      this.tmpS.z = 1
      this.cd.getTransform().setLocalScale(this.tmpS)
    }
    const k = Math.min(1, (now - this.cdT0) / this.cdDur)
    const left = Math.max(1, Math.ceil(this.cdDur * (1 - k) - 1e-4))
    const txt = String(left)
    if (this.cdText.text !== txt) this.cdText.text = txt
    // star at the head of the remaining ring; halo breathes once per second
    const ang = Math.PI / 2 - (1 - k) * Math.PI * 2
    const rm = (COUNT_R_OUT + COUNT_R_IN) / 2
    this.tmpV.x = Math.cos(ang) * rm
    this.tmpV.y = Math.sin(ang) * rm
    this.tmpV.z = 0.1
    this.cdTip.so.getTransform().setLocalPosition(this.tmpV)
    this.cdTip.setAlpha(k < 1 ? 1 : 0)
    const frac = (now - this.cdT0) % 1
    this.cdHalo.setAlpha(0.3 + 0.25 * (1 - frac))
    const segs = Math.round(SEGS * (1 - k))
    if (segs !== this.cdLastSegs) {
      this.cdLastSegs = segs
      const n = this.cdMb.getIndicesCount()
      if (n > 0) this.cdMb.eraseIndices(0, n)
      if (segs > 0) this.cdMb.appendIndices(this.ringIndices(segs))
      this.cdMb.updateMesh()
    }
    if (k >= 1) this.cancelCountdown()
  }

  // ------------------------------------------------------------------ photo tiles

  /** Shows the photo in front of the capture pose (pops in, then ripples until fly()). */
  showPhoto(tex: Texture, pose: CapturePose, aspect: number): void {
    this.dreamTexT = -1
    this.clear()
    this.aspect = aspect > 0 ? aspect : 0.75
    this.holder = global.scene.createSceneObject("DreamPhoto")
    this.holder.setParent(this.root)
    const ht = this.holder.getTransform()
    ht.setWorldPosition(pose.position)
    ht.setWorldRotation(pose.rotation)
    ht.setWorldScale(vec3.one())
    this.holderBase = ht.getLocalPosition()

    const w = PHOTO_W
    const h = PHOTO_W * this.aspect
    this.startHalf = new vec2(w / N / 2, h / N / 2)
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const k = (j * N + i) * 3
        this.start[k] = -w / 2 + (i + 0.5) * (w / N)
        this.start[k + 1] = -PHOTO_DROP + h / 2 - (j + 0.5) * (h / N)
        this.start[k + 2] = -PHOTO_D
        const c = roundClamp(this.start[k], this.start[k + 1] + PHOTO_DROP, w, h)
        this.inside[j * N + i] = Math.abs(c[0] - this.start[k]) < 0.01 && Math.abs(c[1] - (this.start[k + 1] + PHOTO_DROP)) < 0.01 ? 1 : 0
      }
    }
    this.mb = new MeshBuilder([
      {name: "position", components: 3},
      {name: "texture0", components: 2}
    ])
    this.mb.topology = MeshTopology.Triangles
    this.mb.indexType = MeshIndexType.UInt16
    this.writeStatic()
    this.writeTiles(0, 0.001)
    this.mb.appendVerticesInterleaved(this.verts)
    const idx: number[] = []
    for (let q = 0; q < N * N; q++) {
      const a = q * 4
      idx.push(a, a + 1, a + 2, a, a + 2, a + 3)
    }
    this.mb.appendIndices(idx)
    this.mb.updateMesh()
    this.visual = this.holder.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    this.visual.mesh = this.mb.getMesh()
    this.mat = SPRITE_MAT.clone()
    this.mat.mainPass.baseTex = tex
    this.mat.mainPass.baseColor = new vec4(1, 1, 1, 1)
    this.mat.mainPass.depthTest = true
    this.mat.mainPass.depthWrite = false
    this.visual.mainMaterial = this.mat
    this.visual.enabled = false // tiles appear at take-off; while waiting the photo is a waving surface
    this.buildWave()
    // comic: hand-drawn white double frame + doodle stars around the waiting photo (one quad, light ink)
    this.photoFrame = null
    if (WPStyle.comic) {
      const fr = new Sprite(this.holder, "PhotoFrame", comicFrameTex(), 1, new vec4(1, 1, 1, 0.95), 0)
      fr.so.getTransform().setLocalPosition(new vec3(0, -PHOTO_DROP, -PHOTO_D + 0.4))
      fr.so.getTransform().setLocalScale(new vec3(w * 1.12, h * 1.12 + w * 0.06, 1))
      fr.material.mainPass.depthTest = true
      fr.material.mainPass.depthWrite = false
      this.photoFrame = fr
    }
    // dreamy blur/glow: faint blue copies of the same mesh, slightly offset (no extra CPU: the mesh is shared)
    this.ghosts = []
    // soft violet glow behind the photo (one extra draw call), pulses with the waves
    // halo has the photo's own rounded-rect shape (was a round blob), only GLOW_CM wide around the edges
    // ... as a grid mesh that gets the same wave/touch displacement as the photo, so both move together
    // 12-11 Nigel: no halo around the waiting photo (cleaner). buildGlow() kept for reference.
    this.touchN = 0
    for (let d = 0; d < MAX_DROPS; d++) this.dropT[d] = -999
    for (let gi = 0; gi < 0; gi++) { // 12-11 Nigel: no purple blur copies behind the photo
      const g = GHOSTS[gi]
      const gc = gi % 2 === 0 ? DREAM_VIOLET : DREAM_PINK
      const so = global.scene.createSceneObject("Ghost")
      so.setParent(this.holder)
      so.getTransform().setLocalPosition(new vec3(g[0], -PHOTO_DROP * (1 - GHOST_INSET) + g[1], -PHOTO_D * (1 - GHOST_INSET) - 0.3))
      so.getTransform().setLocalScale(new vec3(GHOST_INSET, GHOST_INSET, GHOST_INSET))
      const v = so.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
      v.mesh = this.waveVis.mesh
      const m = GHOST_MAT.clone()
      m.mainPass.baseTex = tex
      m.mainPass.baseColor = new vec4(gc[0], gc[1], gc[2], 0.28)
      m.mainPass.depthTest = true
      m.mainPass.depthWrite = false
      v.mainMaterial = m
      this.ghosts.push({so, mat: m, vis: v})
    }
    this.mode = Mode.Appear
    this.t0 = getTime()
  }

  setTexture(tex: Texture): void {
    if (!tex) return
    this.dreamTexT = getTime() // the dreamed image arrives: purple tint fades out so its true colours show
    if (this.mode === Mode.Off || !this.mat) {
      this.applyTex(tex)
      return
    }
    // 12-11 polish: soft dip-swap-rise instead of a one-frame cut (photo dims, swaps at the bottom, rises as the dream)
    this.pendingTex = tex
    this.swapT0 = getTime()
  }

  private pendingTex: Texture = null
  private swapT0 = -10
  private static readonly DIP_S = 0.22
  private static readonly RISE_S = 0.45

  private applyTex(tex: Texture): void {
    if (this.mat) this.mat.mainPass.baseTex = tex
    for (const g of this.ghosts) g.mat.mainPass.baseTex = tex
  }

  /** Brightness multiplier of the dip-swap-rise (1 = normal). */
  private swapDim(): number {
    const u = getTime() - this.swapT0
    if (u < 0 || u > DreamFx.DIP_S + DreamFx.RISE_S) return 1
    if (u < DreamFx.DIP_S) {
      const a = u / DreamFx.DIP_S
      return 1 - 0.8 * a * a
    }
    if (this.pendingTex) {
      this.applyTex(this.pendingTex)
      this.pendingTex = null
    }
    const b = (u - DreamFx.DIP_S) / DreamFx.RISE_S
    return 0.2 + 0.8 * b * b * (3 - 2 * b)
  }

  /** Main tint: dreamy purple (k=1; hue 0 violet .. 1 pink) .. true colours (k=0); ghosts + glow fade with `ghost`. */
  private dreamTexT = -1

  private setLook(k: number, ghost: number, hue: number = 0): void {
    if (!this.mat) return
    // subtle tint (was full strength: everything looked pink); gone ~1.2 s after the dreamed image arrives
    const fade = this.dreamTexT < 0 ? 1 : Math.max(0, 1 - (getTime() - this.dreamTexT) / 1.2)
    k = 0 * fade // 12-11 Nigel: no purple wash on the waiting photo at all
    const r = DREAM_VIOLET[0] + (DREAM_PINK[0] - DREAM_VIOLET[0]) * hue
    const g = DREAM_VIOLET[1] + (DREAM_PINK[1] - DREAM_VIOLET[1]) * hue
    const b = DREAM_VIOLET[2] + (DREAM_PINK[2] - DREAM_VIOLET[2]) * hue
    const dim = this.swapDim()
    this.tint.x = (1 + (r - 1) * k) * dim
    this.tint.y = (1 + (g - 1) * k) * dim
    this.tint.z = (1 + (b - 1) * k) * dim
    this.tint.w = 1
    this.mat.mainPass.baseColor = this.tint
    if (this.glowMat) {
      this.glowCol.x = 0.55 + 0.4 * hue
      this.glowCol.y = 0.4 + 0.1 * hue
      this.glowCol.z = 1 - 0.1 * hue
      this.glowCol.w = 0.6 * ghost * Math.min(1, k * 2)
      this.glowMat.mainPass.baseColor = this.glowCol
    }
    for (const g of this.ghosts) {
      const c = g.mat.mainPass.baseColor
      c.w = 0.36 * ghost
      g.mat.mainPass.baseColor = c
    }
  }

  /**
   * Fly the tiles to their 3D targets. Coordinates follow the splat holder (capture pose, LS camera frame):
   * opencv (x, y, z) metres -> local (100*kx*x, -100*ky*y, -100*z) cm. Resolves when the tiles have
   * assembled (show the splat then); the tiles keep shrinking away afterwards.
   */
  fly(intr: FxIntrinsics, grid: number[], gridN: number, kx: number, ky: number): Promise<void> {
    if (!this.holder || !intr || !grid || gridN <= 0) return Promise.resolve()
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const q = j * N + i
        const k = q * 3
        const gi = Math.min(gridN - 1, Math.floor(((i + 0.5) / N) * gridN))
        const gj = Math.min(gridN - 1, Math.floor(((j + 0.5) / N) * gridN))
        const z = grid[gj * gridN + gi] || 0
        if (z > 0.05) {
          const u = ((i + 0.5) / N) * intr.width
          const v = ((j + 0.5) / N) * intr.height
          this.target[k] = 100 * kx * ((u - intr.cx) / intr.fx) * z
          this.target[k + 1] = -100 * ky * ((v - intr.cy) / intr.fy) * z
          this.target[k + 2] = -100 * z
          this.targetHalf[q] = (100 * kx * (intr.width / N / 2) * z) / intr.fx
          this.hasTarget[q] = 1
        } else {
          // no splat here: fly away backwards along the view ray and dissolve
          const s = 2.6 + Math.random() * 1.5
          this.target[k] = this.start[k] * s
          this.target[k + 1] = this.start[k + 1] * s
          this.target[k + 2] = this.start[k + 2] * s
          this.targetHalf[q] = 0
          this.hasTarget[q] = 0
        }
        // sideways arc so the flight reads as a swarm
        // gentle swirl: sideways around the centre plus a lift, varying smoothly over the image
        const q2 = this.radial[q]
        const ang = Math.atan2(this.start[k + 1] + PHOTO_DROP, this.start[k])
        this.bump[k] = -Math.sin(ang) * (8 + 14 * q2) + (Math.random() - 0.5) * 4
        this.bump[k + 1] = Math.cos(ang) * (8 + 14 * q2) + 6 + (Math.random() - 0.5) * 4
        this.bump[k + 2] = (Math.random() - 0.5) * 6
      }
    }
    if (this.holder) this.holder.getTransform().setLocalPosition(this.holderBase) // exact capture pose for the targets
    // swap the waving surface for the flat 100x100 tiles (same image, same frame)
    this.writeTiles(0, 1)
    this.flush()
    this.visual.enabled = true
    if (this.waveVis) this.waveVis.enabled = false
    if (this.photoFrame) this.photoFrame.so.enabled = false
    for (const g of this.ghosts) {
      g.vis.mesh = this.visual.mesh
      g.so.getTransform().setLocalScale(vec3.one())
      g.so.getTransform().setLocalPosition(vec3.zero())
    }
    this.mode = Mode.Fly
    this.t0 = getTime()
    return new Promise<void>((resolve) => (this.flyResolve = resolve))
  }

  /** Removes everything (e.g. on error or a new dream). */
  clear(): void {
    this.pendingTex = null
    this.swapT0 = -10
    if (this.holder) this.holder.destroy()
    this.holder = null
    this.mb = null
    this.waveMb = null
    this.waveVis = null
    this.visual = null
    this.mat = null
    this.ghosts = []
    this.photoGlow = null
    this.glowMb = null
    this.glowMat = null
    this.mode = Mode.Off
    if (this.flyResolve) {
      const r = this.flyResolve
      this.flyResolve = null
      r()
    }
  }

  get busy(): boolean {
    return this.mode !== Mode.Off
  }

  // ------------------------------------------------------------------ per frame

  update(): void {
    const now = getTime()
    this.updateCountdown(now)
    this.updateListening(now, getDeltaTime())
    this.updateCaption(now, Math.min(0.1, getDeltaTime()))
    if (this.mode === Mode.Off || !this.mb) return
    this.frame++
    const t = now - this.t0
    const p0 = Date.now()
    if (this.mode === Mode.Appear) {
      const k = Math.min(1, t / 0.6)
      const s = 1 - Math.pow(1 - k, 3)
      this.writeWave(t, s, k)
      this.setLook(k, k)
      if (k >= 1) {
        this.mode = Mode.Waves
        this.t0 = now
      }
      return
    } else if (this.mode === Mode.Waves) {
      // waves run through the photo surface; the blue blur copies drift in slow circles and breathe
      this.senseTouch(now)
      this.writeWave(t + 0.6, 1, 1)
      // purple wash breathes and drifts violet <-> pink in step with the ripples
      this.setLook(0.8 + 0.2 * Math.sin(t * 1.6), 0.7 + 0.3 * Math.sin(t * 2.3), 0.5 + 0.5 * Math.sin(t * 0.9))
      for (let g = 0; g < this.ghosts.length; g++) {
        const ph = t * (1.1 + 0.25 * g) + g * 1.57
        const rad = 0.9 + 0.5 * Math.sin(t * 0.9 + g)
        // shrunk about the photo centre (0, -DROP, -D) so the drifting copies stay inside the border:
        // only one clean image edge is visible, the blur lives inside
        const gs = GHOST_INSET
        this.ghostPos.x = GHOSTS[g][0] + Math.cos(ph) * rad
        this.ghostPos.y = -PHOTO_DROP * (1 - gs) + GHOSTS[g][1] + Math.sin(ph) * rad
        this.ghostPos.z = -PHOTO_D * (1 - gs) - 0.3 - 0.6 * (0.5 + 0.5 * Math.sin(ph * 0.7))
        const gt = this.ghosts[g].so.getTransform()
        gt.setLocalPosition(this.ghostPos)
        gt.setLocalScale(this.ghostScale)
      }
      this.holderPos.x = this.holderBase.x
      this.holderPos.y = this.holderBase.y + 0.6 * Math.sin(t * 1.2) // gentle float
      this.holderPos.z = this.holderBase.z
      this.holder.getTransform().setLocalPosition(this.holderPos)
      return
    } else if (this.mode === Mode.Fly) {
      // blue dream fades to true colours as the tiles land; ghosts trail as motion blur, then fade
      const k = Math.max(0, Math.min(1, t / (STAGGER_S + FLY_S)))
      this.setLook(1 - k, 1 - k * k)
      const done = this.writeFly(t)
      if (t >= STAGGER_S + FLY_S && this.flyResolve) {
        const r = this.flyResolve
        this.flyResolve = null
        r()
      }
      if (done) {
        if (this.perfN > 0) print("[WP] fx fly " + N + "x" + N + ": " + (this.perfAcc / this.perfN).toFixed(2) + " ms/frame over " + this.perfN + " frames")
        this.perfAcc = 0
        this.perfN = 0
        this.clear()
        return
      }
    }
    this.flush()
    this.perfAcc += Date.now() - p0
    this.perfN++
    if (this.perfN >= 180) {
      print("[WP] fx tiles " + N + "x" + N + ": " + (this.perfAcc / this.perfN).toFixed(2) + " ms/frame (cpu write+upload)")
      this.perfAcc = 0
      this.perfN = 0
    }
  }

  private flush(): void {
    const n = this.mb.getVerticesCount()
    if (n > 0) this.mb.eraseVertices(0, n)
    this.mb.appendVerticesInterleaved(this.verts)
    this.mb.updateMesh()
  }

  /** One continuous photo surface with rounded corners, used while waiting (pop-in + waves). */
  private buildWave(): void {
    this.waveMb = new MeshBuilder([
      {name: "position", components: 3},
      {name: "texture0", components: 2}
    ])
    this.waveMb.topology = MeshTopology.Triangles
    this.waveMb.indexType = MeshIndexType.UInt16
    const w = PHOTO_W
    const h = PHOTO_W * this.aspect
    for (let b = 0; b <= M; b++) {
      for (let a = 0; a <= M; a++) {
        const c = roundClamp(-w / 2 + (a / M) * w, h / 2 - (b / M) * h, w, h)
        const n = b * (M + 1) + a
        this.waveBase[n * 2] = c[0]
        this.waveBase[n * 2 + 1] = c[1]
        // uv follows the clamped position: corners are cropped, not squashed
        this.waveVerts[n * FLOATS + 3] = (c[0] + w / 2) / w
        this.waveVerts[n * FLOATS + 4] = (c[1] + h / 2) / h
      }
    }
    this.writeWaveVerts(0, 0.001, 0)
    this.waveMb.appendVerticesInterleaved(this.waveVerts)
    const idx: number[] = []
    for (let b = 0; b < M; b++) {
      for (let a = 0; a < M; a++) {
        const i0 = b * (M + 1) + a
        const i1 = i0 + 1
        const i2 = i0 + M + 1
        const i3 = i2 + 1
        idx.push(i2, i3, i1, i2, i1, i0)
      }
    }
    this.waveMb.appendIndices(idx)
    this.waveMb.updateMesh()
    this.waveVis = this.holder.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    this.waveVis.mesh = this.waveMb.getMesh()
    this.waveVis.mainMaterial = this.mat
  }

  /**
   * Surface displacement at photo-plane point (x0, y0) (photo-centred cm): gentle concentric rings from the centre
   * outward, plus touch dents and the ripple rings they start. Result in this.dOut (in-plane dx, dy; depth dz).
   */
  private disp(x0: number, y0: number, t: number, amp: number): vec3 {
    const r = Math.sqrt(x0 * x0 + y0 * y0) + 0.0001
    const ph = r * 0.38 - t * 2.6
    const fade = Math.min(1, r / 6) // calm centre, rings grow outward
    const push = amp * fade * 0.35 * Math.cos(ph) // in-plane ripple: the image refracts along the rings
    let dx = (x0 / r) * push
    let dy = (y0 / r) * push
    let dz = amp * fade * 1.2 * Math.sin(ph)
    // fingertips push the surface away (soft gaussian dent)
    for (let i = 0; i < this.touchN; i++) {
      const ex = x0 - this.touchX[i]
      const ey = y0 - this.touchY[i]
      dz -= this.touchD[i] * Math.exp(-(ex * ex + ey * ey) / 50)
    }
    // ripple rings travelling out from where it was touched
    for (let d = 0; d < MAX_DROPS; d++) {
      const age = this.waveT - this.dropT[d]
      if (age < 0 || age > 3) continue
      const ex = x0 - this.dropX[d]
      const ey = y0 - this.dropY[d]
      const rr = Math.sqrt(ex * ex + ey * ey) + 0.0001
      const front = age * 28
      if (rr > front + 4) continue
      const env = Math.exp(-age * 1.1) * Math.exp(-rr / 35) * (1 - Math.max(0, (rr - front) / 4))
      const w = Math.sin(rr * 0.55 - age * 9)
      dz += 2.2 * env * w
      dx += (ex / rr) * 0.6 * env * Math.cos(rr * 0.55 - age * 9)
      dy += (ey / rr) * 0.6 * env * Math.cos(rr * 0.55 - age * 9)
    }
    this.dOut.x = dx
    this.dOut.y = dy
    this.dOut.z = dz
    return this.dOut
  }

  private writeWaveVerts(t: number, scale: number, amp: number): void {
    this.waveT = t
    const v = this.waveVerts
    const n = (M + 1) * (M + 1)
    for (let i = 0; i < n; i++) {
      const x0 = this.waveBase[i * 2]
      const y0 = this.waveBase[i * 2 + 1]
      const d = this.disp(x0, y0, t, amp)
      const o = i * FLOATS
      v[o] = (x0 + d.x) * scale
      v[o + 1] = (y0 + d.y) * scale - PHOTO_DROP
      v[o + 2] = -PHOTO_D + d.z
    }
    this.writeGlowVerts(t, scale, amp)
  }

  /** Halo grid behind the photo: same displacement as the photo surface (extends past its edges). */
  private buildGlow(): void {
    this.glowMb = new MeshBuilder([
      {name: "position", components: 3},
      {name: "texture0", components: 2}
    ])
    this.glowMb.topology = MeshTopology.Triangles
    this.glowMb.indexType = MeshIndexType.UInt16
    for (let b = 0; b <= G; b++) {
      for (let a = 0; a <= G; a++) {
        const o = (b * (G + 1) + a) * FLOATS
        this.glowVerts[o + 3] = a / G
        this.glowVerts[o + 4] = 1 - b / G
      }
    }
    this.writeGlowVerts(0, 0.001, 0)
    this.glowMb.appendVerticesInterleaved(this.glowVerts)
    const idx: number[] = []
    for (let b = 0; b < G; b++) {
      for (let a = 0; a < G; a++) {
        const i0 = b * (G + 1) + a
        const i2 = i0 + G + 1
        idx.push(i2, i2 + 1, i0 + 1, i2, i0 + 1, i0)
      }
    }
    this.glowMb.appendIndices(idx)
    this.glowMb.updateMesh()
    const so = global.scene.createSceneObject("PhotoGlow")
    so.setParent(this.holder)
    const vis = so.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    vis.mesh = this.glowMb.getMesh()
    this.glowMat = SPRITE_MAT.clone()
    this.glowMat.mainPass.baseTex = photoGlowTex(this.aspect)
    this.glowMat.mainPass.depthTest = true
    this.glowMat.mainPass.depthWrite = false
    this.glowCol.w = 0
    this.glowMat.mainPass.baseColor = this.glowCol
    vis.mainMaterial = this.glowMat
    vis.setRenderOrder(-1)
  }

  private writeGlowVerts(t: number, scale: number, amp: number): void {
    if (!this.glowMb) return
    const qw = PHOTO_W + 2 * GLOW_CM
    const qh = PHOTO_W * this.aspect + 2 * GLOW_CM
    const v = this.glowVerts
    for (let b = 0; b <= G; b++) {
      for (let a = 0; a <= G; a++) {
        const x0 = (a / G - 0.5) * qw
        const y0 = (0.5 - b / G) * qh
        const d = this.disp(x0, y0, t, amp)
        const o = (b * (G + 1) + a) * FLOATS
        v[o] = (x0 + d.x) * scale
        v[o + 1] = (y0 + d.y) * scale - PHOTO_DROP
        v[o + 2] = -PHOTO_D - 1.5 + d.z
      }
    }
    const n = this.glowMb.getVerticesCount()
    if (n > 0) this.glowMb.eraseVertices(0, n)
    this.glowMb.appendVerticesInterleaved(v)
    this.glowMb.updateMesh()
  }

  /** Fingertips near the waiting photo: dents + ripple rings (photo-centred coordinates). */
  private senseTouch(now: number): void {
    this.touchN = 0
    if (!this.holder) return
    const inv = this.holder.getTransform().getInvertedWorldTransform()
    const hw = PHOTO_W / 2 + 3
    const hh = (PHOTO_W * this.aspect) / 2 + 3
    let any = false
    for (const h of this.hands) {
      if (!h || !h.isTracked()) continue
      const tips = [h.indexTip, h.middleTip, h.thumbTip]
      for (const kp of tips) {
        if (!kp || this.touchN >= MAX_TOUCH) continue
        const l = inv.multiplyPoint(kp.position)
        const x = l.x
        const y = l.y + PHOTO_DROP
        const dz = l.z + PHOTO_D // > 0: in front of the photo (towards the viewer)
        if (Math.abs(x) > hw || Math.abs(y) > hh || dz > TOUCH_NEAR_CM || dz < -12) continue
        this.touchX[this.touchN] = x
        this.touchY[this.touchN] = y
        this.touchD[this.touchN] = Math.min(6, 1.5 + Math.max(0, -dz) * 0.8)
        this.touchN++
        any = true
        if (now - this.lastDropT > 0.22) {
          this.lastDropT = now
          const d = this.dropNext
          this.dropNext = (this.dropNext + 1) % MAX_DROPS
          this.dropX[d] = x
          this.dropY[d] = y
          this.dropT[d] = this.waveT
        }
      }
    }
    // Preview: click (or hold) on the waiting photo = a fingertip poke where the cursor ray hits it
    const m = PreviewMouse.peek()
    const r = m && m.down ? m.ray() : null
    if (r && this.touchN < MAX_TOUCH) {
      const ls = inv.multiplyPoint(r.start)
      const ld = inv.multiplyDirection(r.dir)
      if (Math.abs(ld.z) > 1e-4) {
        const t = (-PHOTO_D - ls.z) / ld.z
        const x = ls.x + ld.x * t
        const y = ls.y + ld.y * t + PHOTO_DROP
        if (t > 0 && Math.abs(x) <= hw && Math.abs(y) <= hh) {
          this.touchX[this.touchN] = x
          this.touchY[this.touchN] = y
          this.touchD[this.touchN] = 4
          this.touchN++
          any = true
          if (now - this.lastDropT > 0.22) {
            this.lastDropT = now
            const d = this.dropNext
            this.dropNext = (this.dropNext + 1) % MAX_DROPS
            this.dropX[d] = x
            this.dropY[d] = y
            this.dropT[d] = this.waveT
          }
        }
      }
    }
    if (any && now - this.lastTouchLog > 2) {
      this.lastTouchLog = now
      print("[WP] photo touched (" + this.touchN + " fingertips)")
    }
  }

  private lastTouchLog = 0

  private writeWave(t: number, scale: number, amp: number): void {
    if (!this.waveMb) return
    this.writeWaveVerts(t, scale, amp)
    const n = this.waveMb.getVerticesCount()
    if (n > 0) this.waveMb.eraseVertices(0, n)
    this.waveMb.appendVerticesInterleaved(this.waveVerts)
    this.waveMb.updateMesh()
  }

  /** Normals + uvs never change: write them once. */
  private writeStatic(): void {
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const q = j * N + i
        const u0 = i / N
        const u1 = (i + 1) / N
        const v0 = 1 - (j + 1) / N
        const v1 = 1 - j / N
        const uv = [u0, v0, u1, v0, u1, v1, u0, v1]
        for (let c = 0; c < 4; c++) {
          const o = (q * 4 + c) * FLOATS
          this.verts[o + 3] = uv[c * 2]
          this.verts[o + 4] = uv[c * 2 + 1]
        }
      }
    }
  }

  private setQuad(q: number, x: number, y: number, z: number, hx: number, hy: number): void {
    const o = q * 4 * FLOATS
    const v = this.verts
    v[o] = x - hx
    v[o + 1] = y - hy
    v[o + 2] = z
    v[o + FLOATS] = x + hx
    v[o + FLOATS + 1] = y - hy
    v[o + FLOATS + 2] = z
    v[o + 2 * FLOATS] = x + hx
    v[o + 2 * FLOATS + 1] = y + hy
    v[o + 2 * FLOATS + 2] = z
    v[o + 3 * FLOATS] = x - hx
    v[o + 3 * FLOATS + 1] = y + hy
    v[o + 3 * FLOATS + 2] = z
  }

  /** Photo with travelling ripples (t = seconds of waving, scale = pop-in). */
  private writeTiles(t: number, scale: number): void {
    const hx = this.startHalf.x * scale
    const hy = this.startHalf.y * scale
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const q = j * N + i
        const k = q * 3
        const x = this.start[k] * scale
        const y = (this.start[k + 1] + PHOTO_DROP) * scale - PHOTO_DROP
        let z = this.start[k + 2]
        let s = 1
        if (t > 0) {
          const dx = this.start[k]
          const dy = this.start[k + 1] + PHOTO_DROP
          const r = Math.sqrt(dx * dx + dy * dy)
          const w = Math.sin(r * 0.3 - t * 2.6) // slow concentric waves from the centre
          const w2 = Math.sin(dx * 0.12 + t * 1.3) * Math.cos(dy * 0.14 - t * 1.1)
          z += 1.8 * w + 1.0 * w2
          s = 0.94 + 0.06 * (0.5 + 0.5 * w) // tiny gaps breathe with the wave = "shimmer"
        }
        const vis = this.inside[q]
        this.setQuad(q, x, y, z, hx * s * vis, hy * s * vis)
      }
    }
  }

  /** Returns true when all tiles are gone. */
  private writeFly(t: number): boolean {
    let alive = false
    for (let q = 0; q < N * N; q++) {
      const k = q * 3
      const lt = (t - this.delay[q]) / FLY_S
      const p = Math.max(0, Math.min(1, lt))
      const e = easeInOutSine(p)
      const arc = Math.sin(Math.PI * p) * (1 - 0.3 * p)
      let x = this.start[k] + (this.target[k] - this.start[k]) * e + this.bump[k] * arc
      let y = this.start[k + 1] + (this.target[k + 1] - this.start[k + 1]) * e + this.bump[k + 1] * arc
      let z = this.start[k + 2] + (this.target[k + 2] - this.start[k + 2]) * e + this.bump[k + 2] * arc
      let hx: number
      let hy: number
      if (this.hasTarget[q]) {
        const th = this.targetHalf[q]
        hx = this.startHalf.x + (th - this.startHalf.x) * e
        hy = this.startHalf.y + (th * (this.startHalf.y / this.startHalf.x) - this.startHalf.y) * e
        // after arrival (global): shrink away to reveal the splat
        const shrink = (t - (STAGGER_S + FLY_S)) / SHRINK_S
        if (shrink > 0) {
          const f = Math.max(0, 1 - shrink)
          hx *= f
          hy *= f
        }
      } else {
        const f = 1 - e
        hx = this.startHalf.x * f
        hy = this.startHalf.y * f
      }
      if (!this.inside[q]) {
        hx = 0
        hy = 0
      }
      if (hx > 0.001) alive = true
      this.setQuad(q, x, y, z, hx, hy)
    }
    return !alive && t > STAGGER_S + FLY_S
  }
}

/** Clamp a point of a w x h rectangle (centred) into the same rectangle with rounded corners. */
function roundClamp(x: number, y: number, w: number, h: number): number[] {
  const R = Math.min(CORNER_R, w / 2, h / 2)
  const cx = Math.max(-w / 2 + R, Math.min(w / 2 - R, x))
  const cy = Math.max(-h / 2 + R, Math.min(h / 2 - R, y))
  const dx = x - cx
  const dy = y - cy
  const d = Math.sqrt(dx * dx + dy * dy)
  if (d <= R) return [x, y]
  return [cx + (dx / d) * R, cy + (dy / d) * R]
}

// ------------------------------------------------------------------ procedural textures (built once, lazily)

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}

/** RGBA texture from fn(x, y, out[r,g,b,a] straight alpha 0..1); stored premultiplied like WPSpriteKit textures. */
function makeRGBATexture(w: number, h: number, fn: (x: number, y: number, o: number[]) => void): Texture {
  const tex = ProceduralTextureProvider.createWithFormat(w, h, TextureFormat.RGBA8Unorm)
  const px = new Uint8Array(w * h * 4)
  const o = [0, 0, 0, 0]
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      o[0] = o[1] = o[2] = o[3] = 0
      fn(x + 0.5, y + 0.5, o)
      const a = Math.max(0, Math.min(1, o[3]))
      const i = (y * w + x) * 4
      px[i] = Math.round(Math.max(0, Math.min(1, o[0])) * a * 255)
      px[i + 1] = Math.round(Math.max(0, Math.min(1, o[1])) * a * 255)
      px[i + 2] = Math.round(Math.max(0, Math.min(1, o[2])) * a * 255)
      px[i + 3] = Math.round(a * 255)
    }
  }
  ;(tex.control as ProceduralTextureProvider).setPixels(0, 0, w, h, px)
  return tex
}

// Dream Labs palette
const C_VIOLET = [0.56, 0.4, 1.0]
const C_PINK = [1.0, 0.56, 0.84]
const C_PEACH = [1.0, 0.78, 0.6]
const C_NAVY = [0.1, 0.08, 0.24]

let _grad: Texture = null
/** Violet -> pink -> peach along u, soft edges across v (progress ring). */
function gradientTex(): Texture {
  if (!_grad) {
    const W = 128
    const H = 16
    _grad = makeRGBATexture(W, H, (x, y, o) => {
      const u = x / W
      const k = u < 0.5 ? u / 0.5 : (u - 0.5) / 0.5
      const c0 = u < 0.5 ? C_VIOLET : C_PINK
      const c1 = u < 0.5 ? C_PINK : C_PEACH
      for (let c = 0; c < 3; c++) o[c] = c0[c] + (c1[c] - c0[c]) * k
      const v = Math.abs(y / H - 0.5) * 2
      o[0] += (1 - o[0]) * 0.35 * (1 - v) // brighter core line
      o[1] += (1 - o[1]) * 0.35 * (1 - v)
      o[2] += (1 - o[2]) * 0.35 * (1 - v)
      o[3] = 1 - smoothstep(0.6, 1, v)
    })
  }
  return _grad
}

let _halo: Texture = null
/** Soft halo ring (white, tint in material); transparent middle. */
function haloRingTex(): Texture {
  if (!_halo) _halo = makeRadialTexture(128, (r) => Math.exp(-Math.pow((r - 0.42) / 0.16, 2)))
  return _halo
}

let _vig: Texture = null
/** Inner vignette for the camera cutout: violet/pink rim, fully transparent centre. */
function vignetteTex(): Texture {
  if (!_vig) {
    const S = 128
    _vig = makeRGBATexture(S, S, (x, y, o) => {
      const dx = (x - S / 2) / (S / 2)
      const dy = (y - S / 2) / (S / 2)
      const r = Math.sqrt(dx * dx + dy * dy)
      const k = smoothstep(0.55, 0.97, r) * (1 - smoothstep(0.97, 1.0, r))
      const ang = (Math.atan2(dy, dx) / (2 * Math.PI) + 1) % 1
      const h = 0.5 + 0.5 * Math.sin(ang * Math.PI * 2)
      for (let c = 0; c < 3; c++) o[c] = C_VIOLET[c] + (C_PINK[c] - C_VIOLET[c]) * h
      o[3] = 0.75 * k
    })
  }
  return _vig
}

const LS_TEX_W = 288
const LS_TEX_H = 84 // 12-11: slimmer (was 112)
let _lsBack: Texture = null
/** Listening panel: rounded navy glass with a violet -> pink -> peach border. */
function listeningBackTex(): Texture {
  if (!_lsBack) {
    const W = LS_TEX_W
    const H = LS_TEX_H
    const R = 26
    const B = 3
    _lsBack = makeRGBATexture(W, H, (x, y, o) => {
      // signed distance to a rounded rect (negative inside)
      const qx = Math.abs(x - W / 2) - (W / 2 - R)
      const qy = Math.abs(y - H / 2) - (H / 2 - R)
      const out = Math.sqrt(Math.max(qx, 0) * Math.max(qx, 0) + Math.max(qy, 0) * Math.max(qy, 0))
      const d = out + Math.min(Math.max(qx, qy), 0) - R
      const inside = 1 - smoothstep(-1, 0.5, d)
      const border = (1 - smoothstep(B - 1, B + 1, Math.abs(d + B))) * inside
      const u = x / W
      const k = u < 0.5 ? u / 0.5 : (u - 0.5) / 0.5
      const c0 = u < 0.5 ? C_VIOLET : C_PINK
      const c1 = u < 0.5 ? C_PINK : C_PEACH
      // fill: navy with a faint violet glow towards the left (where the orb sits)
      const glow = Math.max(0, 1 - u * 1.6) * 0.35
      for (let c = 0; c < 3; c++) {
        const fill = C_NAVY[c] + (C_VIOLET[c] - C_NAVY[c]) * glow
        const edge = c0[c] + (c1[c] - c0[c]) * k
        o[c] = fill + (edge - fill) * border
      }
      o[3] = inside * (0.8 + 0.2 * border)
    })
  }
  return _lsBack
}

// ---- comic look (Brussels comic-route murals): hand-drawn cream ink strokes + blue/yellow halftone. Additive
// display: bright = ink, dark = clear. Static textures (no per-frame cost); the ink wobble is drawn into them.
const C_INK = [1.0, 0.97, 0.88]
const C_MBLUE = [0.3, 0.55, 1.0]
const C_MYELLOW = [1.0, 0.84, 0.32]
const TAU = Math.PI * 2

let _cStroke: Texture = null
/** Progress ring as one pencil stroke: wobbly centre line, thick-thin pressure, a broken second pass. */
function comicStrokeTex(): Texture {
  if (!_cStroke) {
    const W = 256
    const H = 32
    _cStroke = makeRGBATexture(W, H, (x, y, o) => {
      const u = x / W
      const v = y / H
      const c1 = 0.5 + 0.11 * Math.sin(u * TAU * 5 + 1.3) + 0.05 * Math.sin(u * TAU * 13)
      const w1 = 0.13 + 0.09 * Math.pow(Math.sin(u * TAU * 3 + 0.4), 2)
      const a1 = 1 - smoothstep(w1 * 0.6, w1, Math.abs(v - c1))
      const c2 = 0.45 + 0.16 * Math.sin(u * TAU * 4 + 2.1)
      const a2 = (1 - smoothstep(0.03, 0.06, Math.abs(v - c2))) * (Math.sin(u * TAU * 9) > -0.3 ? 1 : 0)
      const k = smoothstep(0.2, 1, u)
      for (let c = 0; c < 3; c++) o[c] = C_INK[c] + (C_MYELLOW[c] - C_INK[c]) * k * 0.6
      o[3] = Math.max(a1, a2 * 0.75)
    })
  }
  return _cStroke
}

let _cTrack: Texture = null
/** Countdown track: thin dashed pencil line. */
function comicTrackTex(): Texture {
  if (!_cTrack) {
    const W = 256
    const H = 32
    _cTrack = makeRGBATexture(W, H, (x, y, o) => {
      const u = x / W
      const v = y / H
      const c = 0.5 + 0.06 * Math.sin(u * TAU * 7 + 0.5)
      const dash = (u * 40) % 1 < 0.55 ? 1 : 0
      o[0] = o[1] = o[2] = 1
      o[3] = (1 - smoothstep(0.04, 0.08, Math.abs(v - c))) * dash
    })
  }
  return _cTrack
}

let _cVig: Texture = null
/** Camera cutout rim: comic halftone dots (blue -> yellow round the circle) + a hand-drawn ink circle. */
function comicVignetteTex(): Texture {
  if (!_cVig) {
    const S = 160
    _cVig = makeRGBATexture(S, S, (x, y, o) => {
      const dx = (x - S / 2) / (S / 2)
      const dy = (y - S / 2) / (S / 2)
      const r = Math.sqrt(dx * dx + dy * dy)
      const ang = Math.atan2(dy, dx)
      const g = 18
      const cx = ((x / S) * g) % 1 - 0.5
      const cy = ((y / S) * g) % 1 - 0.5
      const rad = 0.46 * smoothstep(0.6, 0.97, r)
      const dot = (1 - smoothstep(rad - 0.06, rad, Math.sqrt(cx * cx + cy * cy))) * (r < 1 ? 1 : 0)
      const ring = 1 - smoothstep(0.003, 0.009, Math.abs(r - 0.95 - 0.012 * Math.sin(ang * 5 + 0.8) - 0.006 * Math.sin(ang * 13)))
      const h = 0.5 + 0.5 * Math.sin(ang)
      for (let c = 0; c < 3; c++) {
        const tint = C_MBLUE[c] + (C_MYELLOW[c] - C_MBLUE[c]) * h
        o[c] = tint + (C_INK[c] - tint) * ring
      }
      o[3] = Math.max(dot * 0.55, ring)
    })
  }
  return _cVig
}

let _cLs: Texture = null
/** Listening panel as a hand-drawn speech bubble: dark fill, double wobbly ink outline, halftone by the orb. */
function comicListeningTex(): Texture {
  if (!_cLs) {
    const W = LS_TEX_W
    const H = LS_TEX_H
    const R = 26
    _cLs = makeRGBATexture(W, H, (x, y, o) => {
      const qx = Math.abs(x - W / 2) - (W / 2 - R)
      const qy = Math.abs(y - H / 2) - (H / 2 - R)
      const out = Math.sqrt(Math.max(qx, 0) * Math.max(qx, 0) + Math.max(qy, 0) * Math.max(qy, 0))
      const d = out + Math.min(Math.max(qx, qy), 0) - R
      const ang = Math.atan2((y - H / 2) / H, (x - W / 2) / W)
      const wob = 1.4 * Math.sin(ang * 7 + 0.7) + 0.7 * Math.sin(ang * 17 + 2.0)
      const press = 1.3 + 0.9 * Math.pow(Math.sin(ang * 3 + 1.1), 2)
      const l1 = 1 - smoothstep(press * 0.6, press + 0.6, Math.abs(d + 4.5 - wob))
      const wob2 = 1.2 * Math.sin(ang * 5 - 1.3) + 0.6 * Math.sin(ang * 23)
      const l2 = (1 - smoothstep(0.4, 1.1, Math.abs(d + 8.5 - wob2))) * (Math.sin(ang * 11 + 0.5) > -0.2 ? 1 : 0)
      const inside = 1 - smoothstep(-6, -3.5, d - wob)
      const g = 9
      const cx = ((x / H) * g) % 1 - 0.5
      const cy = ((y / H) * g) % 1 - 0.5
      const near = Math.max(0, 1 - (x / W) * 2.4)
      const dot = (1 - smoothstep(0.42 * near - 0.06, 0.42 * near, Math.sqrt(cx * cx + cy * cy))) * inside
      const ink = Math.max(l1, l2 * 0.7)
      for (let c = 0; c < 3; c++) {
        const fill = 0.06 + (C_MBLUE[c] - 0.06) * dot * 0.6
        o[c] = fill + (C_INK[c] - fill) * ink
      }
      o[3] = Math.max(inside * 0.78, ink)
    })
  }
  return _cLs
}

let _cFrame: Texture = null
/** Waiting photo frame: sketchy white double outline (thick-thin, overshooting corners) + little doodle stars. */
function comicFrameTex(): Texture {
  if (!_cFrame) {
    const W = 640 // high-res so the pencil lines stay thin on a big photo
    const H = 512
    const M = 20 // margin
    const STARS = [[0.06, 0.08], [0.95, 0.9], [0.9, 0.07]]
    _cFrame = makeRGBATexture(W, H, (x, y, o) => {
      const u = x / W
      const v = y / H
      let ink = 0
      for (let pass = 0; pass < 2; pass++) {
        const inset = M + pass * 14
        const wob = 2 * ((pass === 0 ? 1.6 : 1.2) * Math.sin((u + v) * TAU * (3 + pass) + pass * 2.1) + 0.7 * Math.sin((u - v) * TAU * 7 + pass))
        const th = pass === 0 ? 0.9 + 0.6 * Math.pow(Math.sin(u * TAU * 2 + v * 5), 2) : 0.5 // thin pencil
        // four edges, each a little longer than the box (pencil overshoot at the corners)
        const over = 12 + pass * 6
        const dl = Math.abs(x - inset - wob)
        const dr = Math.abs(x - (W - inset) - wob)
        const dt = Math.abs(y - inset - wob)
        const db = Math.abs(y - (H - inset) - wob)
        const inY = y > inset - over && y < H - inset + over ? 1 : 0
        const inX = x > inset - over && x < W - inset + over ? 1 : 0
        const e = Math.min(inY ? Math.min(dl, dr) : 99, inX ? Math.min(dt, db) : 99)
        let l = 1 - smoothstep(th * 0.5, th + 0.6, e)
        if (pass === 1) l *= Math.sin((u * 3 + v * 2) * TAU * 3) > -0.4 ? 0.7 : 0
        ink = Math.max(ink, l)
      }
      for (const st of STARS) {
        const dx = (u - st[0]) * W
        const dy = (v - st[1]) * H
        const r = Math.sqrt(dx * dx + dy * dy)
        const a = Math.atan2(dy, dx)
        const star = 12 + 8 * Math.cos(a * 4)
        ink = Math.max(ink, 1 - smoothstep(0.4, 1.2, Math.abs(r - star * 0.9)))
      }
      o[0] = 1
      o[1] = 0.98
      o[2] = 0.92
      o[3] = ink
    })
  }
  return _cFrame
}
