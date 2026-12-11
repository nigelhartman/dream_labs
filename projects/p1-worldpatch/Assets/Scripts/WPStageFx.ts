// Stage FX for steps 2 and 3, drawn procedurally by WP_StageFx.graphShader (boiling 8 fps comic ink, additive).
//  - voiceBurst: "voice captured" - 3 ink arcs + action lines burst out below eye level (~1.2 s, world-fixed, billboarded).
//  - captureFlash: countdown viewfinder - 4 corner brackets snap in over the countdown, halftone flash = shutter,
//    then fade. Head-locked (parented to the camera while it plays).
// Cost: 2 quads created once, disabled when idle; a couple of uniform writes per frame while playing.
import {WPStyle} from "./WPStyle"
import {getQuadMesh} from "./WPSpriteKit"

const MAT: Material = requireAsset("../WorldPatch/Materials/WP_StageFx.mat") as Material
const BURST_S = 1.2
const BURST_CM = 30
const BURST_DIST = 70
const BURST_DROP = 9
const CAP_CM = 45
const CAP_DIST = 60
const SHUTTER_S = 0.15
const FADE_S = 0.5

export class StageFx {
  private parent: SceneObject
  private burstSo: SceneObject
  private burstTr: Transform
  private burstMat: Material
  private burstShow = new vec4(0, 0, 0, 0)
  private capSo: SceneObject
  private capTr: Transform
  private capMat: Material
  private capShow = new vec4(0, 0, 0, 0)
  private burstT0 = -1
  private capT0 = -1
  private capS = 3
  private level = 0
  private tmpS = new vec3(1, 1, 1)

  constructor(parent: SceneObject) {
    this.parent = parent
    const b = this.makeQuad("StageFxBurst", 0, 70)
    this.burstSo = b.so
    this.burstTr = b.so.getTransform()
    this.burstMat = b.mat
    const c = this.makeQuad("StageFxCapture", 1, 71)
    this.capSo = c.so
    this.capTr = c.so.getTransform()
    this.capMat = c.mat
  }

  get alive(): boolean {
    return this.burstT0 >= 0 || this.capT0 >= 0
  }

  /** Step 2: "I dream of ..." heard - ink burst 70 cm ahead, slightly below eye level. level01 = voice loudness. */
  voiceBurst(cam: Transform, level01: number): void {
    const f = cam.back // view direction
    const pos = cam.getWorldPosition().add(f.uniformScale(BURST_DIST)).add(new vec3(0, -BURST_DROP, 0))
    this.burstTr.setWorldPosition(pos)
    this.burstTr.setWorldRotation(cam.getWorldRotation())
    this.tmpS.x = BURST_CM
    this.tmpS.y = BURST_CM
    this.tmpS.z = 1
    this.burstTr.setLocalScale(this.tmpS)
    this.level = Math.max(0, Math.min(1, level01))
    this.burstShow.x = 1
    this.burstShow.y = 0
    this.burstShow.z = this.level
    this.burstShow.w = (WPStyle.comic ? 1 : -1) * (0.01 + Math.random() * 10) // shader: w < 0 = classic look
    this.burstMat.mainPass.show = this.burstShow
    this.burstT0 = getTime()
    this.burstSo.enabled = true
  }

  /** Step 3: brackets close over `seconds`, shutter flash at the end, then fade. Head-locked 60 cm ahead. */
  captureFlash(cam: Transform, seconds: number): void {
    this.capS = Math.max(0.2, seconds)
    this.capSo.setParent(cam.getSceneObject())
    this.capTr.setLocalPosition(new vec3(0, 0, -CAP_DIST))
    this.capTr.setLocalRotation(quat.quatIdentity())
    this.tmpS.x = CAP_CM
    this.tmpS.y = CAP_CM
    this.tmpS.z = 1
    this.capTr.setLocalScale(this.tmpS)
    this.capShow.x = 1
    this.capShow.y = 0
    this.capShow.z = 0
    this.capShow.w = (WPStyle.comic ? 1 : -1) * (0.01 + Math.random() * 10) // shader: w < 0 = classic look
    this.capMat.mainPass.show = this.capShow
    this.capT0 = getTime()
    this.capSo.enabled = true
  }

  /** Call every frame. */
  update(camRot: quat): void {
    if (!this.alive) return
    const now = getTime()
    if (this.burstT0 >= 0) {
      const k = (now - this.burstT0) / BURST_S
      if (k >= 1) {
        this.burstT0 = -1
        this.burstSo.enabled = false
      } else {
        this.burstShow.y = k
        this.burstShow.z = this.level * (1 - 0.6 * k)
        this.burstMat.mainPass.show = this.burstShow
        this.burstTr.setWorldRotation(camRot)
      }
    }
    if (this.capT0 >= 0) {
      const t = now - this.capT0
      let k: number
      let a = 1
      if (t < this.capS) k = (0.9 * t) / this.capS
      else if (t < this.capS + SHUTTER_S) k = 0.9 + (0.1 * (t - this.capS)) / SHUTTER_S
      else {
        k = 1
        a = 1 - (t - this.capS - SHUTTER_S) / FADE_S
      }
      if (a <= 0) {
        this.capT0 = -1
        this.capSo.enabled = false
        this.capSo.setParent(this.parent)
      } else {
        this.capShow.x = a
        this.capShow.y = k
        this.capMat.mainPass.show = this.capShow
      }
    }
  }

  private makeQuad(name: string, mode: number, order: number): {so: SceneObject; mat: Material} {
    const so = global.scene.createSceneObject(name)
    so.setParent(this.parent)
    const v = so.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    v.mesh = getQuadMesh()
    const mat = MAT.clone()
    v.mainMaterial = mat
    v.setRenderOrder(order)
    mat.mainPass.live = mode
    mat.mainPass.show = new vec4(0, 0, 0, 0)
    so.enabled = false
    return {so, mat}
  }
}
