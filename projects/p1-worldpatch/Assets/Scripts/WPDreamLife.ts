// WorldPatch "dream life": a short burst of living extras (~9 s) when a dream's picture appears. They fly out of
// the picture, avoid the space between the viewer and the dream, then fade away so the dream itself stays clean
// (birds circling overhead, drifting clouds, fireflies, butterflies, snow, petals, bubbles, embers,
// twinkling stars, falling leaves, rain, rising hearts, jellyfish, floating lanterns).
// The prompt picks up to 3 kinds by keyword (default: birds + clouds + sparkles).
// Each kind is ONE MeshBuilder of camera-facing quads (one draw call), rewritten per frame:
// ~150 quads in total, far below the 2500-tile FX budget (see LEARNINGS: MeshBuilder is ~9x slower on SPECS).
// A life is parented under its splat patch, so it disappears with it; it fades with the portal visibility.
// Textures: birds/clouds/petals/glows are procedural; the others are tiny white PNGs in Icons/life_*.png
// (2-9 KB, tinted by the palette below; regenerate with scripts/gen-life-sprites.js).

import {SpriteTextures} from "./WPSpriteKit"
import {Patch} from "./WPSplatPatches"

const SPRITE_MAT: Material = requireAsset("../WorldPatch/Materials/WP_Sprite.mat") as Material
const TEX_BUTTERFLY: Texture = requireAsset("../Icons/life_butterfly.png") as Texture
const TEX_STAR: Texture = requireAsset("../Icons/life_star.png") as Texture
const TEX_LEAF: Texture = requireAsset("../Icons/life_leaf.png") as Texture
const TEX_RAIN: Texture = requireAsset("../Icons/life_rain.png") as Texture
const TEX_HEART: Texture = requireAsset("../Icons/life_heart.png") as Texture
const TEX_JELLY: Texture = requireAsset("../Icons/life_jelly.png") as Texture
const TEX_LANTERN: Texture = requireAsset("../Icons/life_lantern.png") as Texture
const FLOATS = 5 // position3 uv2
const FADE_IN_S = 0.6 // per particle (staggered), visible while it flies out of the picture
const MAX_KINDS = 3
// Life is a short moment, not a permanent decoration: the dream itself must stay clean (to look at / save).
const LIFE_S = 9 // whole moment, then removed
const FADE_OUT_S = 2.5
const EMERGE_S = 1.6 // particles fly out of the dream picture to their spots
const PICTURE_CM = 75 // the dream picture hangs this far in front of the capture pose (WPDreamFx PHOTO_D)
// Keep-clear window between the viewer and the dream centre (half sizes, cm) + comfort distance to the eyes.
const CLEAR_W = 110
const CLEAR_H = 70
const MIN_EYE_CM = 60

/** Where a dream was captured from (CapturePose fits). */
type Pose = {position: vec3; rotation: quat}

enum K {
  Birds,
  Clouds,
  Fireflies,
  Sparkles,
  Butterflies,
  Snow,
  Petals,
  Bubbles,
  Embers,
  Stars,
  Leaves,
  Rain,
  Hearts,
  Jellyfish,
  Lanterns
}

// Priority order: the first matches win (max 3). Most specific themes first, generic sky/sparkle last.
const RULES: [K, RegExp][] = [
  [K.Snow, /snow|winter|christmas|xmas|\bice\b|icy|frozen|arctic|antarctic|polar|frost|penguin|igloo|\bski|blizzard|cold/],
  [K.Rain, /\brain|storm|thunder|monsoon|drizzle|umbrella|puddle|\bwet\b|melanchol|\bsad\b|cyberpunk|blade runner/],
  [K.Embers, /fire|lava|volcan|hell|dragon|ember|flame|inferno|burn|campfire|bonfire|candle|phoenix|torch|forge|furnace/],
  [K.Jellyfish, /jellyfish|underwater|deep sea|\babyss|biolumin|aquarium|ocean floor|seabed|atlantis/],
  [K.Bubbles, /underwater|ocean|\bsea\b|aquarium|fish|bubble|coral|reef|mermaid|submarine|dolphin|whale|turtle|\bpool\b|bath|soap/],
  [K.Lanterns, /lantern|festival|lunar|chinese|temple|shrine|new year|celebrat|\bwish|lamp|diwali|night market/],
  [K.Hearts, /\blove|heart|valentin|romantic|romance|wedding|kiss|couple|date night|honeymoon|cupid|crush/],
  [K.Petals, /cherry|sakura|blossom|petal|\brose|japan|kyoto|zen|tea garden/],
  [K.Leaves, /autumn|\bfall\b|leaf|leaves|maple|october|november|harvest|pumpkin|halloween|woods|woodland|cozy|cabin|vineyard/],
  [K.Butterflies, /butterfl|garden|flower|spring|meadow|bloom|field|fairy|botanical|greenhouse|tulip|lavender|sunflower|picnic|wonderland/],
  [K.Stars, /\bstar|night sky|starry|galaxy|space|cosmic|cosmos|universe|constellation|nebula|astronaut|planet|moon|observatory|celestial|milky way/],
  [K.Fireflies, /night|firefl|glow|enchant|mystic|neon|forest|jungle|cave|swamp|twilight|dusk|bayou|elf|elven/],
  [K.Birds, /bird|sky|forest|jungle|beach|island|tropic|park|nature|mountain|tree|lake|river|summer|sunset|coast|safari|savanna|seagull|harbou?r|countryside|farm|cliff|canyon|valley/],
  [K.Clouds, /cloud|sky|heaven|dream|float|castle|mountain|beach|island|sunset|fantasy|\bfly|\bair|angel|rainbow|balloon|pastel|kingdom|palace/],
  [K.Sparkles, /magic|sparkl|dream|disco|party|crystal|diamond|gold|wizard|unicorn|princess|fairy ?tale|candy|glitter|treasure|witch|spell/]
]
const DEFAULT_KINDS = [K.Birds, K.Clouds, K.Sparkles]

interface KindDef {
  count: number
  frames: number // horizontal atlas frames
  aspect: number // quad width / height
  color: number[] // premultiplied tint
  tex: () => Texture
}

function smooth(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}

/** White premultiplied RGBA texture; fn(u, v) -> alpha with u, v in 0..1 (v up). */
function makeTexture(w: number, h: number, fn: (u: number, v: number) => number): Texture {
  const tex = ProceduralTextureProvider.createWithFormat(w, h, TextureFormat.RGBA8Unorm)
  const px = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = Math.max(0, Math.min(1, fn((x + 0.5) / w, (y + 0.5) / h)))
      const v = Math.round(a * 255)
      const i = (y * w + x) * 4
      px[i] = v
      px[i + 1] = v
      px[i + 2] = v
      px[i + 3] = v
    }
  }
  ;(tex.control as ProceduralTextureProvider).setPixels(0, 0, w, h, px)
  return tex
}

const BIRD_FLAP = [0.95, 0.4, -0.15, -0.55] // wing-tip height per atlas frame (up -> down)
let birdTex: Texture | null = null
let cloudTex: Texture | null = null
let petalTex: Texture | null = null

/** 4-frame gull silhouette atlas (256x48): wings flap from up to down. */
function getBirdTex(): Texture {
  if (birdTex) return birdTex
  const F = BIRD_FLAP.length
  birdTex = makeTexture(64 * F, 48, (u, v) => {
    const f = Math.min(F - 1, Math.floor(u * F))
    const x = (u * F - f) * 2 - 1 // -1..1 within the frame
    const y = v * 2 - 1
    const ax = Math.abs(x)
    if (ax > 0.96) return 0
    const yc = BIRD_FLAP[f] * 0.7 * Math.pow(ax, 1.15) - 0.1 * ax * ax
    const th = 0.2 * Math.pow(1 - ax, 0.8) + 0.035
    const wing = 1 - smooth(th * 0.6, th, Math.abs(y - yc))
    const bx = x / 0.13
    const by = (y + 0.03) / 0.17
    const body = 1 - smooth(0.7, 1, bx * bx + by * by)
    return Math.max(wing, body)
  })
  return birdTex
}

/** Puffy cloud with a flat-ish base (128x64). */
function getCloudTex(): Texture {
  if (cloudTex) return cloudTex
  const blobs = [
    [0.3, 0.42, 0.2],
    [0.5, 0.52, 0.26],
    [0.7, 0.44, 0.19],
    [0.42, 0.32, 0.18],
    [0.6, 0.32, 0.18],
    [0.2, 0.3, 0.12],
    [0.8, 0.3, 0.12]
  ]
  cloudTex = makeTexture(128, 64, (u, v) => {
    let d = 0
    for (const b of blobs) {
      const dx = (u - b[0]) * 2 // texture is 2:1
      const dy = v - b[1]
      d += Math.exp(-((dx * dx + dy * dy) / (b[2] * b[2])) * 1.6)
    }
    const edge = smooth(0, 0.08, u) * smooth(0, 0.08, 1 - u) * smooth(0, 0.08, 1 - v)
    return smooth(0.3, 0.85, d) * smooth(0.1, 0.28, v) * edge * (0.75 + 0.25 * v)
  })
  return cloudTex
}

function getPetalTex(): Texture {
  if (petalTex) return petalTex
  petalTex = makeTexture(32, 48, (u, v) => {
    const x = (u * 2 - 1) / 0.85
    const y = (v * 2 - 1) / 0.95
    const r = x * x + y * y * (1 + 0.3 * y)
    return 1 - smooth(0.6, 1, r)
  })
  return petalTex
}

// Team palette (portal design): violet, hot pink-magenta glow, lavender-white stars.
// Its deep indigo is left out on purpose: dark colours are invisible on the Specs display.
const PAL = {
  lavender: [0.9, 0.84, 1.0],
  pink: [1.0, 0.42, 0.86],
  magenta: [1.0, 0.3, 0.7]
}
const tint = (c: number[], a: number): number[] => [c[0], c[1], c[2], a]

const DEFS: {[k: number]: KindDef} = {
  // Specs' display only adds light: dark = invisible, so everything solid is light (no indigo silhouettes).
  [K.Birds]: {count: 7, frames: 4, aspect: 64 / 48, color: tint(PAL.lavender, 0.95), tex: getBirdTex},
  [K.Clouds]: {count: 5, frames: 1, aspect: 2, color: [0.78, 0.7, 0.98, 0.75], tex: getCloudTex},
  [K.Fireflies]: {count: 28, frames: 1, aspect: 1, color: tint(PAL.pink, 0.2), tex: () => SpriteTextures.glow},
  [K.Sparkles]: {count: 26, frames: 1, aspect: 1, color: tint(PAL.lavender, 0.15), tex: () => SpriteTextures.glow},
  [K.Butterflies]: {count: 8, frames: 1, aspect: 1, color: [0.85, 0.42, 1.0, 1.0], tex: () => TEX_BUTTERFLY},
  [K.Snow]: {count: 70, frames: 1, aspect: 1, color: tint(PAL.lavender, 0.92), tex: () => SpriteTextures.disc},
  [K.Petals]: {count: 40, frames: 1, aspect: 32 / 48, color: tint(PAL.pink, 0.95), tex: getPetalTex},
  [K.Bubbles]: {count: 30, frames: 1, aspect: 1, color: [0.72, 0.62, 1.0, 0.6], tex: () => SpriteTextures.ring},
  [K.Embers]: {count: 35, frames: 1, aspect: 1, color: tint(PAL.magenta, 0.25), tex: () => SpriteTextures.glow},
  [K.Stars]: {count: 30, frames: 1, aspect: 1, color: tint(PAL.lavender, 0.9), tex: () => TEX_STAR},
  [K.Leaves]: {count: 26, frames: 1, aspect: 64 / 96, color: [0.85, 0.45, 0.75, 0.95], tex: () => TEX_LEAF},
  [K.Rain]: {count: 70, frames: 1, aspect: 16 / 128, color: [0.75, 0.7, 1.0, 0.45], tex: () => TEX_RAIN},
  [K.Hearts]: {count: 16, frames: 1, aspect: 1, color: tint(PAL.pink, 0.9), tex: () => TEX_HEART},
  [K.Jellyfish]: {count: 7, frames: 1, aspect: 96 / 128, color: [0.7, 0.5, 1.0, 0.75], tex: () => TEX_JELLY},
  [K.Lanterns]: {count: 14, frames: 1, aspect: 64 / 96, color: [1.0, 0.6, 0.8, 0.95], tex: () => TEX_LANTERN}
}

class Layer {
  readonly kind: K
  readonly def: KindDef
  readonly so: SceneObject
  private mb: MeshBuilder
  private verts: number[]
  readonly rnd: Float32Array // 6 randoms per particle

  constructor(parent: SceneObject, kind: K) {
    this.kind = kind
    this.def = DEFS[kind]
    const n = this.def.count
    this.so = global.scene.createSceneObject("Life" + K[kind])
    this.so.setParent(parent)
    this.mb = new MeshBuilder([
      {name: "position", components: 3},
      {name: "texture0", components: 2}
    ])
    this.mb.topology = MeshTopology.Triangles
    this.mb.indexType = MeshIndexType.UInt16
    this.verts = new Array(n * 4 * FLOATS).fill(0)
    const idx: number[] = []
    for (let q = 0; q < n; q++) {
      const b = q * 4
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3)
    }
    this.mb.appendVerticesInterleaved(this.verts)
    this.mb.appendIndices(idx)
    this.mb.updateMesh()
    const vis = this.so.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    vis.mesh = this.mb.getMesh()
    const mat = SPRITE_MAT.clone()
    mat.mainPass.baseTex = this.def.tex()
    mat.mainPass.depthTest = true
    mat.mainPass.depthWrite = false
    const c = this.def.color
    mat.mainPass.baseColor = new vec4(c[0], c[1], c[2], c[3])
    vis.mainMaterial = mat
    this.rnd = new Float32Array(n * 6)
    for (let i = 0; i < this.rnd.length; i++) this.rnd[i] = Math.random()
  }

  /** Writes one camera-facing quad. (rx,ry,rz)/(ux,uy,uz) = camera right/up in the life's local frame. */
  setQuad(q: number, x: number, y: number, z: number, hx: number, hy: number, frame: number, r: vec3, u: vec3): void {
    const v = this.verts
    const F = this.def.frames
    const u0 = frame / F
    const u1 = (frame + 1) / F
    const ax = r.x * hx
    const ay = r.y * hx
    const az = r.z * hx
    const bx = u.x * hy
    const by = u.y * hy
    const bz = u.z * hy
    let o = q * 4 * FLOATS
    v[o] = x - ax - bx; v[o + 1] = y - ay - by; v[o + 2] = z - az - bz; v[o + 3] = u0; v[o + 4] = 0
    o += FLOATS
    v[o] = x + ax - bx; v[o + 1] = y + ay - by; v[o + 2] = z + az - bz; v[o + 3] = u1; v[o + 4] = 0
    o += FLOATS
    v[o] = x + ax + bx; v[o + 1] = y + ay + by; v[o + 2] = z + az + bz; v[o + 3] = u1; v[o + 4] = 1
    o += FLOATS
    v[o] = x - ax + bx; v[o + 1] = y - ay + by; v[o + 2] = z - az + bz; v[o + 3] = u0; v[o + 4] = 1
  }

  flush(): void {
    const n = this.mb.getVerticesCount()
    if (n > 0) this.mb.eraseVertices(0, n)
    this.mb.appendVerticesInterleaved(this.verts)
    this.mb.updateMesh()
  }
}

/** One group of life around a dream. Opaque to callers: keep it to adopt() or discard() it. */
export interface Life {
  root: SceneObject
  patch: Patch | null // null while the dream is still a picture, and for the editor demo
  layers: Layer[]
  kinds: string // e.g. "Lanterns+Hearts+Stars"
  t0: number
  invRot: quat
  fade: number
  dir: number // flock direction +1/-1
  moveTo: vec3 | null // glide target (world) after adopt(), or null
  origin: vec3 // local: the dream picture, where particles emerge from
  eye: vec3 // local: the viewer at capture (for the keep-clear window)
}

const TWO_PI = Math.PI * 2

export class DreamLife {
  private root: SceneObject
  private lives: Life[] = []
  private camR = new vec3(1, 0, 0)
  private camU = new vec3(0, 1, 0)

  constructor(parent: SceneObject) {
    this.root = global.scene.createSceneObject("DreamLife")
    this.root.setParent(parent)
  }

  /** Kinds a prompt asks for (max 3). */
  static kindsFor(prompt: string): K[] {
    const p = (prompt || "").toLowerCase()
    const out: K[] = []
    for (const [k, re] of RULES) {
      if (out.length >= MAX_KINDS) break
      if (!re.test(p)) continue
      const underwater = out.indexOf(K.Bubbles) >= 0 || out.indexOf(K.Jellyfish) >= 0
      if (underwater && (k === K.Birds || k === K.Clouds || k === K.Butterflies || k === K.Stars)) continue // no sky life underwater
      if (k === K.Fireflies && out.indexOf(K.Stars) >= 0 && out.indexOf(K.Lanterns) >= 0) continue // enough glows
      out.push(k)
    }
    return out.length > 0 ? out : DEFAULT_KINDS.slice()
  }

  /**
   * Spawns life around a dream. pose = capture pose, depthCm = distance of the dream centre in front of it.
   * With a patch, the life is parented under it (dies with it, follows its portal visibility).
   */
  spawn(pose: Pose, depthCm: number, prompt: string, patch: Patch | null = null): string {
    return this.begin(pose, depthCm, prompt, patch).kinds
  }

  /** Like spawn(), but returns the life so it can later be adopt()ed by its splat or discard()ed. */
  begin(pose: Pose, depthCm: number, prompt: string, patch: Patch | null = null): Life {
    const kinds = DreamLife.kindsFor(prompt)
    const rot = DreamLife.yawFrame(pose)
    const so = global.scene.createSceneObject("Life")
    so.setParent(patch && !isNull(patch.holder) ? patch.holder : this.root)
    const t = so.getTransform()
    const centre = DreamLife.centreOf(pose, depthCm)
    t.setWorldPosition(centre)
    t.setWorldRotation(rot)
    t.setWorldScale(vec3.one())
    const layers = kinds.map((k) => new Layer(so, k))
    const invRot = rot.invert()
    const fwd = pose.rotation.multiplyVec3(new vec3(0, 0, -1))
    const picture = pose.position.add(fwd.uniformScale(PICTURE_CM))
    const life: Life = {
      root: so,
      patch,
      layers,
      kinds: kinds.map((k) => K[k]).join("+"),
      t0: getTime(),
      invRot,
      fade: 0,
      dir: Math.random() < 0.5 ? -1 : 1,
      moveTo: null,
      origin: invRot.multiplyVec3(picture.sub(centre)),
      eye: invRot.multiplyVec3(pose.position.sub(centre))
    }
    this.lives.push(life)
    return life
  }

  /** Sound for a kinds string ("Lanterns+Hearts+Stars"): picked by the first (most specific) kind. */
  static soundFor(kinds: string): string {
    const first = (kinds || "").split("+")[0]
    if (first === "Birds" || first === "Clouds") return "birds"
    if (first === "Rain") return "rain"
    if (first === "Leaves") return "wind"
    if (first === "Bubbles" || first === "Jellyfish") return "bubbles"
    if (first === "Embers") return "crackle"
    return "chime"
  }

  /** The kinds string a prompt would get (to compare with an early life's kinds). */
  static kindsLabel(prompt: string): string {
    return DreamLife.kindsFor(prompt)
      .map((k) => K[k])
      .join("+")
  }

  /**
   * Hands an early life (started when the dreamed picture appeared) to its landed splat:
   * parented under the patch (dies with it, follows the portal fade) and glides to the real dream depth.
   */
  adopt(life: Life, patch: Patch, pose: Pose, depthCm: number): void {
    if (!life || isNull(life.root) || !patch || isNull(patch.holder)) return
    const t = life.root.getTransform()
    const pos = t.getWorldPosition()
    const rot = t.getWorldRotation()
    life.root.setParent(patch.holder)
    t.setWorldPosition(pos)
    t.setWorldRotation(rot)
    t.setWorldScale(vec3.one())
    life.patch = patch
    life.moveTo = DreamLife.centreOf(pose, depthCm)
    life.eye = life.invRot.multiplyVec3(pose.position.sub(life.moveTo))
  }

  /** False once a life has played out (or was removed with its dream). */
  isAlive(life: Life): boolean {
    return !!life && this.lives.indexOf(life) >= 0 && !isNull(life.root)
  }

  /** Removes one life (e.g. its dream failed before landing). */
  discard(life: Life): void {
    if (!life) return
    const i = this.lives.indexOf(life)
    if (i >= 0) this.lives.splice(i, 1)
    if (!isNull(life.root)) life.root.destroy()
  }

  private static centreOf(pose: Pose, depthCm: number): vec3 {
    const fwd = pose.rotation.multiplyVec3(new vec3(0, 0, -1))
    return pose.position.add(fwd.uniformScale(Math.max(120, Math.min(400, depthCm))))
  }

  /** Yaw-only frame: local y = world up, local -z = horizontal view direction at capture. */
  private static yawFrame(pose: Pose): quat {
    const fwd = pose.rotation.multiplyVec3(new vec3(0, 0, -1))
    return quat.angleAxis(Math.atan2(-fwd.x, -fwd.z), vec3.up())
  }

  clear(): void {
    for (const l of this.lives) if (!isNull(l.root)) l.root.destroy()
    this.lives = []
  }

  update(cam: Transform): void {
    if (this.lives.length === 0 || !cam) return
    const now = getTime()
    for (let i = this.lives.length - 1; i >= 0; i--) {
      const life = this.lives[i]
      if (isNull(life.root)) {
        this.lives.splice(i, 1) // its patch was destroyed
        continue
      }
      let target = 1
      if (life.patch) target = life.patch.removing ? 0 : life.patch.vis
      life.fade += (target - life.fade) * 0.12
      if (life.moveTo) {
        // glide from the early (picture-time) guess to the landed dream's centre
        const t = life.root.getTransform()
        const p = t.getWorldPosition()
        if (p.distance(life.moveTo) < 1) {
          t.setWorldPosition(life.moveTo)
          life.moveTo = null
        } else {
          t.setWorldPosition(vec3.lerp(p, life.moveTo, 0.04))
        }
      }
      const age = now - life.t0
      if (age >= LIFE_S) {
        life.root.destroy() // played out: the dream stays clean
        this.lives.splice(i, 1)
        continue
      }
      const vis = life.fade * (1 - smooth(LIFE_S - FADE_OUT_S, LIFE_S, age))
      const show = vis > 0.01
      for (const layer of life.layers) layer.so.enabled = show
      if (!show) continue
      this.camR = life.invRot.multiplyVec3(cam.right)
      this.camU = life.invRot.multiplyVec3(cam.up)
      for (const layer of life.layers) this.animate(layer, age, vis, life)
    }
  }

  /**
   * Final placement of one particle (local x,y,z -> this.out): pushed out of the window between the viewer and
   * the dream, kept away from the eyes, and flown out of the dream picture during the first EMERGE_S.
   */
  private place(life: Life, x: number, y: number, z: number, t: number, i: number, side: number): vec3 {
    const eye = life.eye
    if (eye.z > 1) {
      if (z > 0) {
        // on the line dream centre -> eye at this depth
        const k = Math.min(1, z / eye.z)
        const dx = x - eye.x * k
        const dy = y - eye.y * k
        const e2 = (dx / CLEAR_W) * (dx / CLEAR_W) + (dy / CLEAR_H) * (dy / CLEAR_H)
        if (e2 < 1) {
          if (e2 < 0.0001) {
            x = eye.x * k + side * CLEAR_W
          } else {
            const s = 1 / Math.sqrt(e2)
            x = eye.x * k + dx * s
            y = eye.y * k + dy * s
          }
        }
      }
      z = Math.min(z, eye.z - MIN_EYE_CM)
    }
    const k = smooth(0, EMERGE_S, t - i * 0.03)
    const e = 1 - (1 - k) * (1 - k)
    const o = life.origin
    this.out.x = o.x + (x - o.x) * e
    this.out.y = o.y + (y - o.y) * e
    this.out.z = o.z + (z - o.z) * e
    return this.out
  }

  private out = new vec3(0, 0, 0)

  private animate(L: Layer, t: number, vis: number, life: Life): void {
    const dir = life.dir
    const n = L.def.count
    const R = this.camR
    const U = this.camU
    const rnd = L.rnd
    const asp = L.def.aspect
    for (let i = 0; i < n; i++) {
      const o = i * 6
      const r0 = rnd[o]
      const r1 = rnd[o + 1]
      const r2 = rnd[o + 2]
      const r3 = rnd[o + 3]
      const r4 = rnd[o + 4]
      const r5 = rnd[o + 5]
      const f = smooth(0, FADE_IN_S, t - i * 0.03) * vis
      let x = 0
      let y = 0
      let z = 0
      let s = 0 // quad height (cm)
      let w = asp // width factor
      let frame = 0
      switch (L.kind) {
        case K.Birds: {
          // a loose flock circling above the dream (radius up to ~2.2 m: some pass over the user)
          const th = dir * t * 0.32 + i * 0.32 + r0 * 0.25
          const rad = 140 + r1 * 80
          x = rad * Math.cos(th)
          z = rad * Math.sin(th)
          y = 70 + r2 * 60 + 8 * Math.sin(t * 0.9 + i)
          s = (14 + r3 * 7) / asp
          const glide = Math.sin(t * 0.35 + i * 1.3) > 0.55
          const ph = Math.floor((t * (2.4 + r4 * 0.7) + r5 * 4) * 6) % 6
          frame = glide ? 1 : [0, 1, 2, 3, 2, 1][ph]
          break
        }
        case K.Clouds: {
          const span = 560
          const p = (r0 * span + t * (4 + r1 * 3)) % span
          x = p - span / 2
          y = 120 + r2 * 70
          z = -60 - r3 * 180
          s = (85 + r4 * 60) / asp
          s *= smooth(0, 0.15, p / span) * smooth(0, 0.15, 1 - p / span)
          break
        }
        case K.Fireflies:
        case K.Sparkles: {
          const sp = L.kind === K.Sparkles ? 2.2 : 1
          x = (r0 - 0.5) * 240 + 18 * Math.sin(t * (0.4 + r3 * 0.5) + r4 * TWO_PI)
          y = -60 + r1 * 140 + 12 * Math.sin(t * (0.5 + r4 * 0.4) + r5 * TWO_PI)
          z = (r2 - 0.5) * 200 + 18 * Math.cos(t * (0.35 + r5 * 0.5) + r0 * TWO_PI)
          const tw = 0.5 + 0.5 * Math.sin(t * (1.5 + r5 * 2) * sp + r0 * 20)
          s = (L.kind === K.Sparkles ? 3.5 : 5) * (0.25 + 0.75 * tw * tw)
          break
        }
        case K.Butterflies: {
          x = (r0 - 0.5) * 200 + 35 * Math.sin(t * 0.4 * (1 + r3) + r4 * TWO_PI)
          y = -40 + r1 * 100 + 15 * Math.sin(t * 0.9 + r5 * TWO_PI)
          z = (r2 - 0.5) * 160 + 30 * Math.cos(t * 0.35 * (1 + r3) + r0 * TWO_PI)
          s = 8 + r5 * 3
          w = 0.2 + 0.8 * Math.abs(Math.cos(t * (9 + r3 * 3) + r5 * TWO_PI))
          break
        }
        case K.Snow:
        case K.Petals: {
          const petal = L.kind === K.Petals
          const h = 320
          const p = (r2 * h + t * (petal ? 9 + r3 * 7 : 18 + r3 * 14)) % h
          y = 160 - p
          x = (r0 - 0.5) * 400 + (petal ? 25 : 10) * Math.sin(t * (petal ? 0.6 : 0.8) + r4 * TWO_PI)
          z = (r1 - 0.5) * 300
          s = petal ? 3.5 + r5 * 2 : 2.5 + r5 * 2.5
          if (petal) w = asp * (0.35 + 0.65 * Math.abs(Math.cos(t * 1.8 + r5 * TWO_PI)))
          s *= smooth(0, 0.1, p / h) * smooth(0, 0.1, 1 - p / h)
          break
        }
        case K.Stars: {
          // a dome of slow-twinkling stars above and behind the dream
          x = (r0 - 0.5) * 380 + 4 * Math.sin(t * 0.15 + r4 * TWO_PI)
          y = 40 + r1 * 190
          z = -30 - r2 * 260
          const tw = 0.5 + 0.5 * Math.sin(t * (0.8 + r3 * 1.4) + r5 * TWO_PI)
          s = (5 + r4 * 7) * (0.3 + 0.7 * tw * tw)
          break
        }
        case K.Leaves: {
          // tumbling fall with a wide side-to-side drift
          const h = 320
          const p = (r2 * h + t * (10 + r3 * 8)) % h
          y = 160 - p
          x = (r0 - 0.5) * 400 + 40 * Math.sin(t * (0.5 + r4 * 0.3) + r4 * TWO_PI)
          z = (r1 - 0.5) * 300
          s = 6 + r5 * 4
          w = asp * (0.25 + 0.75 * Math.abs(Math.cos(t * (1.2 + r3) + r5 * TWO_PI)))
          s *= smooth(0, 0.1, p / h) * smooth(0, 0.1, 1 - p / h)
          break
        }
        case K.Rain: {
          const h = 340
          const p = (r2 * h + t * (240 + r3 * 80)) % h
          y = 180 - p
          x = (r0 - 0.5) * 420
          z = (r1 - 0.5) * 320
          s = (18 + r5 * 12) * smooth(0, 0.06, p / h) * smooth(0, 0.06, 1 - p / h)
          break
        }
        case K.Hearts:
        case K.Lanterns:
        case K.Jellyfish: {
          // slow risers: hearts wobble, lanterns sway and flicker, jellyfish pulse upward
          const kind = L.kind
          const h = kind === K.Hearts ? 260 : 320
          const speed = kind === K.Hearts ? 8 + r3 * 6 : kind === K.Lanterns ? 5 + r3 * 4 : 4 + r3 * 3
          const pulse = Math.sin(t * (1.8 + r4 * 0.6) + r5 * TWO_PI)
          let p = (r2 * h + t * speed) % h
          if (kind === K.Jellyfish) p = Math.max(0, Math.min(h, p + 5 * pulse))
          y = (kind === K.Lanterns ? -60 : -90) + p
          const sway = kind === K.Hearts ? 15 : kind === K.Lanterns ? 10 : 6
          x = (r0 - 0.5) * (kind === K.Lanterns ? 360 : 260) + sway * Math.sin(t * (kind === K.Hearts ? 0.8 : 0.4) + r4 * TWO_PI)
          z = kind === K.Lanterns ? -20 - r1 * 280 : (r1 - 0.5) * 220
          if (kind === K.Hearts) {
            s = 5 + r5 * 4
            w = asp * (0.85 + 0.15 * pulse)
          } else if (kind === K.Lanterns) {
            s = (10 + r5 * 7) * (0.96 + 0.04 * Math.sin(t * 7 + r0 * 30))
          } else {
            s = (16 + r5 * 10) * (1 - 0.07 * pulse)
            w = asp * (1 + 0.12 * pulse)
          }
          s *= smooth(0, 0.1, p / h) * smooth(0, 0.2, 1 - p / h)
          break
        }
        case K.Bubbles:
        case K.Embers: {
          const ember = L.kind === K.Embers
          const h = 260
          const p = (r2 * h + t * (ember ? 20 + r3 * 25 : 12 + r3 * 10)) % h
          y = -100 + p
          x = (r0 - 0.5) * 260 + (ember ? 12 : 6) * Math.sin(t * (ember ? 2 : 1.2) + r4 * TWO_PI)
          z = (r1 - 0.5) * 200
          s = ember ? (1.5 + r5 * 2.5) * (0.6 + 0.4 * Math.sin(t * 9 + r0 * 30)) : 3 + r5 * 7
          s *= smooth(0, 0.08, p / h) * smooth(0, 0.25, 1 - p / h)
          break
        }
      }
      s *= f
      const p = this.place(life, x, y, z, t, i, r0 < 0.5 ? -1 : 1)
      L.setQuad(i, p.x, p.y, p.z, s * w * 0.5, s * 0.5, frame, R, U)
    }
    L.flush()
  }
}
