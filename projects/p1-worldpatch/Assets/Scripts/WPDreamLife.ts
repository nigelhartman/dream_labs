// WorldPatch "dream life": small living extras around a dream once it has landed
// (birds circling overhead, drifting clouds, fireflies, butterflies, snow, petals, bubbles, embers).
// The prompt picks up to 3 kinds by keyword (default: birds + clouds + sparkles).
// Each kind is ONE MeshBuilder of camera-facing quads (one draw call), rewritten per frame:
// ~150 quads in total, far below the 2500-tile FX budget (see LEARNINGS: MeshBuilder is ~9x slower on SPECS).
// A life is parented under its splat patch, so it disappears with it; it fades with the portal visibility.
// All textures are procedural (no assets).

import {SpriteTextures} from "./WPSpriteKit"
import {Patch} from "./WPSplatPatches"

const SPRITE_MAT: Material = requireAsset("../WorldPatch/Materials/WP_Sprite.mat") as Material
const FLOATS = 5 // position3 uv2
const FADE_IN_S = 2.5
const MAX_KINDS = 3

enum K {
  Birds,
  Clouds,
  Fireflies,
  Sparkles,
  Butterflies,
  Snow,
  Petals,
  Bubbles,
  Embers
}

// Priority order: the first matches win (max 3).
const RULES: [K, RegExp][] = [
  [K.Snow, /snow|winter|christmas|xmas|\bice\b|frozen|arctic|frost/],
  [K.Embers, /fire|lava|volcan|hell|dragon|ember|flame|inferno|burn/],
  [K.Bubbles, /underwater|ocean|\bsea\b|aquarium|fish|bubble|coral|reef|mermaid|submarine/],
  [K.Petals, /cherry|sakura|blossom|petal|\brose|romantic|love|wedding|japan/],
  [K.Butterflies, /butterfl|garden|flower|spring|meadow|bloom|field|fairy/],
  [K.Fireflies, /night|firefl|glow|enchant|mystic|moon|neon|forest|jungle|cave|swamp/],
  [K.Birds, /bird|sky|forest|jungle|beach|island|tropic|park|nature|mountain|tree|lake|river|summer|sunset|coast|safari|savanna/],
  [K.Clouds, /cloud|sky|heaven|dream|float|castle|mountain|beach|island|sunset|fantasy|\bfly|\bair/],
  [K.Sparkles, /magic|sparkl|dream|disco|party|crystal|diamond|gold|galaxy|space|wizard|unicorn|star/]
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
let birdTex: Texture = null
let cloudTex: Texture = null
let butterflyTex: Texture = null
let petalTex: Texture = null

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

/** Butterfly: two big upper wings, two small lower wings, thin body (64x64). */
function getButterflyTex(): Texture {
  if (butterflyTex) return butterflyTex
  const ell = (x: number, y: number, cx: number, cy: number, rx: number, ry: number) => {
    const a = (x - cx) / rx
    const b = (y - cy) / ry
    return 1 - smooth(0.75, 1, a * a + b * b)
  }
  butterflyTex = makeTexture(64, 64, (u, v) => {
    const x = Math.abs(u * 2 - 1)
    const y = v * 2 - 1
    const upper = ell(x, y, 0.45, 0.28, 0.42, 0.5)
    const lower = ell(x, y, 0.32, -0.42, 0.28, 0.36)
    const body = ell(x, y, 0, 0, 0.06, 0.6)
    return Math.max(upper * 0.95, lower * 0.85, body)
  })
  return butterflyTex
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

const DEFS: {[k: number]: KindDef} = {
  [K.Birds]: {count: 7, frames: 4, aspect: 64 / 48, color: [0.08, 0.08, 0.12, 0.95], tex: getBirdTex},
  [K.Clouds]: {count: 5, frames: 1, aspect: 2, color: [0.8, 0.82, 0.88, 0.8], tex: getCloudTex},
  [K.Fireflies]: {count: 28, frames: 1, aspect: 1, color: [1.0, 0.88, 0.35, 0.2], tex: () => SpriteTextures.glow},
  [K.Sparkles]: {count: 26, frames: 1, aspect: 1, color: [0.7, 0.85, 1.0, 0.15], tex: () => SpriteTextures.glow},
  [K.Butterflies]: {count: 8, frames: 1, aspect: 1, color: [1.0, 0.55, 0.15, 1.0], tex: getButterflyTex},
  [K.Snow]: {count: 70, frames: 1, aspect: 1, color: [0.92, 0.94, 1.0, 0.92], tex: () => SpriteTextures.disc},
  [K.Petals]: {count: 40, frames: 1, aspect: 32 / 48, color: [0.95, 0.6, 0.74, 0.95], tex: getPetalTex},
  [K.Bubbles]: {count: 30, frames: 1, aspect: 1, color: [0.6, 0.85, 0.95, 0.55], tex: () => SpriteTextures.ring},
  [K.Embers]: {count: 35, frames: 1, aspect: 1, color: [1.0, 0.42, 0.08, 0.25], tex: () => SpriteTextures.glow}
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

interface Life {
  root: SceneObject
  patch: Patch // null for the editor demo
  layers: Layer[]
  t0: number
  invRot: quat
  fade: number
  dir: number // flock direction +1/-1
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
      if ((k === K.Birds || k === K.Clouds) && out.indexOf(K.Bubbles) >= 0) continue // underwater: no sky life
      out.push(k)
    }
    return out.length > 0 ? out : DEFAULT_KINDS.slice()
  }

  /**
   * Spawns life around a dream. pose = capture pose, depthCm = distance of the dream centre in front of it.
   * With a patch, the life is parented under it (dies with it, follows its portal visibility).
   */
  spawn(pose: {position: vec3; rotation: quat}, depthCm: number, prompt: string, patch: Patch = null): string {
    const kinds = DreamLife.kindsFor(prompt)
    const fwd = pose.rotation.multiplyVec3(new vec3(0, 0, -1))
    const d = Math.max(120, Math.min(400, depthCm))
    const centre = pose.position.add(fwd.uniformScale(d))
    // yaw-only frame: local y = world up, local -z = horizontal view direction at capture
    const phi = Math.atan2(-fwd.x, -fwd.z)
    const rot = quat.angleAxis(phi, vec3.up())
    const so = global.scene.createSceneObject("Life")
    so.setParent(patch && !isNull(patch.holder) ? patch.holder : this.root)
    const t = so.getTransform()
    t.setWorldPosition(centre)
    t.setWorldRotation(rot)
    t.setWorldScale(vec3.one())
    const layers = kinds.map((k) => new Layer(so, k))
    this.lives.push({root: so, patch, layers, t0: getTime(), invRot: rot.invert(), fade: 0, dir: Math.random() < 0.5 ? -1 : 1})
    return kinds.map((k) => K[k]).join("+")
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
      const age = now - life.t0
      const show = life.fade > 0.01
      for (const layer of life.layers) layer.so.enabled = show
      if (!show) continue
      this.camR = life.invRot.multiplyVec3(cam.right)
      this.camU = life.invRot.multiplyVec3(cam.up)
      for (const layer of life.layers) this.animate(layer, age, life.fade, life.dir)
    }
  }

  private animate(L: Layer, t: number, vis: number, dir: number): void {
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
      const f = smooth(0, FADE_IN_S, t - i * 0.06) * vis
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
      L.setQuad(i, x, y, z, s * w * 0.5, s * 0.5, frame, R, U)
    }
    L.flush()
  }
}
