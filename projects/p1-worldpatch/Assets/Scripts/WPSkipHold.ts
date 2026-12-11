// Hold-to-skip indicator: a circular progress ring with a "skip" icon, shown at the pinch point
// (midpoint of thumb and index tip), billboarded to the camera. Purely visual; the controller owns the timing.
import {makeRadialTexture, Sprite, SpriteTextures} from "./WPSpriteKit"

const STEPS = 32 // pre-baked progress textures (swapped, never re-generated per frame)
const SIZE_CM = 4.2
const RO = 260 // above the HUD, no depth test

function smooth(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** "Skip" icon: two right-pointing triangles and a bar (white, antialiased). */
function makeSkipIcon(size: number): Texture {
  const tex = ProceduralTextureProvider.createWithFormat(size, size, TextureFormat.RGBA8Unorm)
  const px = new Uint8Array(size * size * 4)
  const aa = 1.5 / size
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size // 0..1 left->right
      const v = (y + 0.5) / size - 0.5 // -0.5..0.5
      let a = 0
      // triangles: left edge at x0, tip at x0 + w, half height h at the left edge
      const tri = (x0: number, w: number, h: number): number => {
        if (u < x0 - aa || u > x0 + w + aa) return 0
        const hh = h * (1 - (u - x0) / w) // half height shrinks to the tip
        return smooth(-aa, aa, hh - Math.abs(v)) * smooth(-aa, aa, u - x0)
      }
      a = Math.max(a, tri(0.18, 0.28, 0.26))
      a = Math.max(a, tri(0.44, 0.28, 0.26))
      // bar
      if (Math.abs(v) < 0.26 + aa) a = Math.max(a, smooth(-aa, aa, 0.26 - Math.abs(v)) * smooth(-aa, aa, u - 0.73) * smooth(-aa, aa, 0.82 - u))
      const val = Math.round(Math.max(0, Math.min(1, a)) * 255)
      const i = (y * size + x) * 4
      px[i] = val
      px[i + 1] = val
      px[i + 2] = val
      px[i + 3] = val
    }
  }
  ;(tex.control as ProceduralTextureProvider).setPixels(0, 0, size, size, px)
  return tex
}

export class SkipHold {
  private root: SceneObject
  private back: Sprite
  private arc: Sprite
  private icon: Sprite
  private glow: Sprite
  private arcTex: Texture[] = []
  private shownStep = -1
  private tmpS = new vec3(1, 1, 1)

  constructor(parent: SceneObject) {
    this.root = global.scene.createSceneObject("SkipHold")
    this.root.setParent(parent)
    for (let k = 0; k <= STEPS; k++) {
      const p = k / STEPS
      // ring band, filled clockwise from 12 o'clock up to p
      this.arcTex.push(
        makeRadialTexture(96, (r, ang) => {
          const cw = (1.25 - ang) % 1 // 0 at top, growing clockwise
          return smooth(0.74, 0.8, r) * (1 - smooth(0.93, 0.99, r)) * (cw <= p ? 1 : 0)
        })
      )
    }
    this.glow = new Sprite(this.root, "Glow", SpriteTextures.glow, SIZE_CM * 1.7, new vec4(0.6, 0.42, 1, 0.35), -0.05)
    this.back = new Sprite(this.root, "Back", SpriteTextures.ring, SIZE_CM, new vec4(0.8, 0.72, 1, 0.3), 0)
    this.arc = new Sprite(this.root, "Arc", this.arcTex[0], SIZE_CM, new vec4(1, 0.72, 0.92, 1), 0.02)
    this.icon = new Sprite(this.root, "Icon", makeSkipIcon(64), SIZE_CM * 0.42, new vec4(1, 0.97, 0.92, 1), 0.04)
    let ro = RO
    for (const sp of [this.glow, this.back, this.arc, this.icon]) {
      sp.material.mainPass.depthTest = false
      sp.visual.setRenderOrder(ro++)
    }
    this.root.enabled = false
  }

  /** progress 0..1 at world position pos, facing the camera. */
  show(pos: vec3, camRot: quat, progress: number, appear: number): void {
    if (!this.root.enabled) this.root.enabled = true
    const t = this.root.getTransform()
    t.setWorldPosition(pos)
    t.setWorldRotation(camRot)
    const s = 0.6 + 0.4 * Math.min(1, appear / 0.15)
    this.tmpS.x = s
    this.tmpS.y = s
    this.tmpS.z = s
    t.setLocalScale(this.tmpS)
    const step = Math.max(0, Math.min(STEPS, Math.floor(progress * STEPS)))
    if (step !== this.shownStep) {
      this.shownStep = step
      this.arc.material.mainPass.baseTex = this.arcTex[step]
    }
    this.glow.setAlpha(0.25 + 0.35 * progress)
  }

  hide(): void {
    if (this.root.enabled) this.root.enabled = false
    this.shownStep = -1
  }
}
