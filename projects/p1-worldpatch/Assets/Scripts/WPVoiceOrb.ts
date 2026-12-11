// Voice orb: the narrator, embodied. A small glowing orb floats beside the intro diorama and breathes, sways and
// leans toward you with the voice (precomputed 30 Hz loudness, Scripts/WPVoiceEnvelope.ts: zero runtime audio
// analysis). An angelic choir hum loops softly underneath and swells in the pauses between sentences.
// Cost: 5 sprites (intro only), a handful of uniform writes per frame, destroyed when the intro ends.
import {VOICE_ENV, VOICE_ENV_HZ} from "./WPVoiceEnvelope"
import {Sprite, SpriteTextures} from "./WPSpriteKit"

const HUM: AudioTrackAsset = requireAsset("../GeneratedSFX/orb_hum.wav") as AudioTrackAsset
const HUM_VOL = 0.16
const POP_S = 0.7
const OUT_S = 0.6

export class VoiceOrb {
  private root: SceneObject
  private tr: Transform
  private core: Sprite
  private glow: Sprite
  private halo: Sprite
  private rings: Sprite[] = []
  private ringPh = [0, 0.5]
  private hum: AudioComponent
  private t0 = 0
  private outT0 = -1
  private env = 0
  private home = new vec3(0, 0, 0)
  private tmp = new vec3(0, 0, 0)
  private tmpS = new vec3(1, 1, 1)
  private cam: Transform
  alive = false

  constructor(parent: SceneObject) {
    this.root = global.scene.createSceneObject("VoiceOrb")
    this.root.setParent(parent)
    this.tr = this.root.getTransform()
    // back to front: wide soft glow, lavender halo, two expanding voice rings, bright core
    this.glow = new Sprite(this.root, "OrbGlow", SpriteTextures.glow, 26, new vec4(0.62, 0.48, 1, 0), -0.3)
    this.halo = new Sprite(this.root, "OrbHalo", SpriteTextures.glow, 14, new vec4(1, 0.72, 0.92, 0), -0.2)
    for (let i = 0; i < 2; i++) this.rings.push(new Sprite(this.root, "OrbRing" + i, SpriteTextures.ring, 8, new vec4(1, 0.95, 1, 0), -0.1 + i * 0.02))
    this.core = new Sprite(this.root, "OrbCore", SpriteTextures.disc, 5.5, new vec4(1, 0.97, 1, 0), 0)
    let ro = 40
    for (const s of [this.glow, this.halo, this.rings[0], this.rings[1], this.core]) s.visual.setRenderOrder(ro++)
    this.hum = this.root.createComponent("Component.AudioComponent") as AudioComponent
    this.hum.audioTrack = HUM
    this.hum.volume = 0
    this.root.enabled = false
  }

  /** Appears to the left of the intro diorama (which sits 165 cm ahead, 37 cm low). */
  start(cam: Transform): void {
    this.cam = cam
    const p = cam.getWorldPosition()
    const f = cam.back // view direction
    const flat = new vec3(f.x, 0, f.z).normalize()
    const right = new vec3(-flat.z, 0, flat.x) // view -Z -> right = +X
    this.home = p.add(flat.uniformScale(128)).add(right.uniformScale(-30)).add(new vec3(0, -6, 0)) // inside the narrow Specs FOV, above the island
    this.tr.setWorldPosition(this.home)
    this.t0 = getTime()
    this.outT0 = -1
    this.root.enabled = true
    this.alive = true
    try {
      this.hum.playbackMode = Audio.PlaybackMode.LowPower
      this.hum.play(-1)
    } catch (e) {
      print("[WP] orb hum failed: " + e)
    }
  }

  /** Shrink into a spark and go (intro finished or skipped). */
  stop(): void {
    if (this.alive && this.outT0 < 0) this.outT0 = getTime()
  }

  update(): void {
    if (!this.alive) return
    const now = getTime()
    const t = now - this.t0
    const dt = getDeltaTime()
    // voice loudness, smoothed: fast attack, slower release (reads as speech, not flicker)
    const i = Math.floor(t * VOICE_ENV_HZ)
    const raw = i >= 0 && i < VOICE_ENV.length ? VOICE_ENV[i] / 99 : 0
    this.env += (raw - this.env) * Math.min(1, dt * (raw > this.env ? 18 : 6))
    const e = this.env
    // presence: pop in (easeOutBack), shrink out
    const pin = Math.min(1, t / POP_S)
    const c1 = 1.70158
    let pres = 1 + (c1 + 1) * Math.pow(pin - 1, 3) + c1 * Math.pow(pin - 1, 2)
    if (this.outT0 >= 0) {
      const k = Math.min(1, (now - this.outT0) / OUT_S)
      pres *= 1 - k * k
      if (k >= 1) return this.destroy()
    }
    // float: slow bob + figure-eight sway, leans toward the viewer while speaking
    const toCam = this.cam.getWorldPosition().sub(this.home).normalize()
    this.tmp.x = this.home.x + Math.sin(t * 0.7) * 2.2 + toCam.x * e * 4
    this.tmp.y = this.home.y + Math.sin(t * 1.3) * 1.6 + e * 1.5
    this.tmp.z = this.home.z + Math.sin(t * 1.4) * 1.2 + toCam.z * e * 4
    this.tr.setWorldPosition(this.tmp)
    this.tr.setWorldRotation(this.cam.getWorldRotation()) // billboard
    const s = Math.max(0.001, pres * (1 + 0.35 * e))
    this.tmpS.x = s
    this.tmpS.y = s
    this.tmpS.z = s
    this.tr.setLocalScale(this.tmpS)
    const shimmer = 0.9 + 0.1 * Math.sin(t * 9)
    this.core.setAlpha(Math.min(1, 0.75 + 0.25 * e) * shimmer)
    this.halo.setAlpha(0.35 + 0.5 * e)
    this.glow.setAlpha(0.22 + 0.35 * e)
    // rings ripple outward faster and brighter while the voice is loud
    for (let r = 0; r < 2; r++) {
      this.ringPh[r] = (this.ringPh[r] + dt * (0.35 + 1.1 * e)) % 1
      const ph = this.ringPh[r]
      const ring = this.rings[r]
      const rs = 4 + 10 * ph
      const rt = ring.so.getTransform()
      this.tmpS.x = rs
      this.tmpS.y = rs
      this.tmpS.z = 1
      rt.setLocalScale(this.tmpS)
      ring.setAlpha((1 - ph) * (1 - ph) * (0.15 + 0.6 * e))
    }
    // hum: under the voice, swells in the pauses (angelic "breath" between sentences)
    const out = this.outT0 >= 0 ? 1 - Math.min(1, (now - this.outT0) / OUT_S) : 1
    this.hum.volume = HUM_VOL * (0.55 + 0.45 * (1 - e)) * Math.min(1, t / 1.2) * out
  }

  destroy(): void {
    this.alive = false
    try {
      if (this.hum.isPlaying()) this.hum.stop(false)
    } catch (e) {}
    this.root.destroy()
  }
}
