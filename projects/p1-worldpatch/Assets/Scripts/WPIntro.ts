// Dream Labs animated 3D intro (self-contained).
//   const intro = new DreamIntro(parentSceneObject)
//   intro.play(camTransform, () => { ...start live mode... })
//   every frame: intro.update();   say "skip": intro.skip()
// Story (beats from scripts/gen-intro-voice.sh, ElevenLabs with-timestamps):
//   title in pastel clouds -> clouds blow away, a floating dream-island city rises -> person walks in ->
//   "I dream of a flower park..." -> purple portal ring -> flower park grows -> dream fade ->
//   "Now it's your turn" + instruction -> onDone.
// Perf: one palette texture + one material for all meshes, ~24 mesh draw calls (city: island + 6 skyline groups),
// ~9k tris, 12 cloud sprites, 18 pooled sparkles. Everything destroyed on done.

import {Sprite, makeText} from "./WPSpriteKit"

// requireAsset needs literal paths (compile-time bundling) - never pass a variable
const T_RING: Texture = requireAsset("../Intro/intro_portal_ring.png") as Texture
const T_GLOW: Texture = requireAsset("../Intro/intro_glow.png") as Texture
const T_STAR: Texture = requireAsset("../Intro/intro_star.png") as Texture
const T_C1: Texture = requireAsset("../Intro/intro_cloud1.png") as Texture
const T_C2: Texture = requireAsset("../Intro/intro_cloud2.png") as Texture
const T_C3: Texture = requireAsset("../Intro/intro_cloud3.png") as Texture
const T_TITLE: Texture = requireAsset("../Intro/intro_title.png") as Texture
const T_VOICE: AudioTrackAsset = requireAsset("../Intro/intro_voice.wav") as AudioTrackAsset

// ---- voice beats (seconds into intro_voice.wav, 28.7 s) - regenerate with scripts/gen-intro-voice.sh
const B_REVEAL = 2.0 // "Here, you can remix the reality around you."
const B_WALK = 5.61 // "Look at any place, and simply say: I dream of..."
const B_EXAMPLE = 12.18 // "For example: I dream of a flower park..."
const B_PORTAL = 14.27 // "...flower park in front of this building."
const B_PARK = 16.45 // "And your dream appears, right where you are."
const B_TURN = 19.84 // "Now, it's your turn."
const B_SAY = 21.32 // "Say: I dream of, ... watch reality change."
const B_END = 28.65
const END_HOLD = 0.9 // keep the instruction a moment after the voice ends
const SKIP_FADE = 0.5

const DIST_CM = 165 // diorama distance in front of the user
const DROP_CM = 15 // island top surface below eye level (spires reach ~eye +15: fits the SPECS FOV)
const TILT = 0.14 // rad: island tipped toward the viewer so the plaza reads
const IRX = 46 // island radius (x), cm
const IRZ = 30 // island radius (depth), cm
const PX = 0 // plaza spot: person, portal, flower park
const PZ = 13

// ---- palette: column = colour * 4 + shade (shade 0 = lit top .. 3 = darkest side)
const PAL: number[][] = [
  [0xf4, 0xb6, 0xa6], // 0 wall peach
  [0xf7, 0xc4, 0xd4], // 1 wall pink
  [0xf7, 0xeb, 0xd8], // 2 wall cream
  [0xc9, 0xb3, 0xea], // 3 wall lavender
  [0xc6, 0xe4, 0xd8], // 4 wall mint
  [0x8e, 0x6c, 0xc8], // 5 trim violet
  [0x3b, 0x3a, 0x78], // 6 window navy
  [0xff, 0xe2, 0xa8], // 7 window glow
  [0x6e, 0x62, 0xa8], // 8 street cobble
  [0xb9, 0xa9, 0xde], // 9 sidewalk
  [0xff, 0x8f, 0xb1], // 10 person coat
  [0xf9, 0xd3, 0xc0], // 11 skin
  [0x9a, 0xdc, 0xb0], // 12 foliage
  [0x62, 0xb8, 0x8e], // 13 dark foliage / lawn
  [0xa8, 0x7e, 0x66], // 14 trunk
  [0xff, 0x9e, 0xc7], // 15 flower pink
  [0xff, 0xe2, 0x7a], // 16 flower yellow
  [0x9f, 0xd9, 0xff], // 17 water
  [0xd6, 0xca, 0xec], // 18 stone
  [0xf2, 0xd9, 0xb8], // 19 path
  [0xec, 0xdc, 0xcc], // 20 tower cream (custom shades: lavender sides)
  [0xd9, 0xc9, 0xf2], // 21 lavender stone / roofs
  [0xa9, 0x8b, 0xd9], // 22 underside violet
  [0x5b, 0x3f, 0x9a], // 23 underside deep (-> navy)
  [0xff, 0xe3, 0xf1], // 24 rim glow
  [0x6e, 0x5b, 0xb0], // 25 arch cut-out
  [0xdc, 0xcd, 0xec], // 26 plaza pale
  [0xff, 0xe9, 0xc2], // 27 gold tip
  [0xe0, 0xd0, 0xee], // 28 tower base (cream -> lavender gradient)
  [0x8a, 0x72, 0xc4], // 29 contact shadow violet (fake AO)
  [0xff, 0xdf, 0xb0], // 30 window glow bands
  [0x44, 0x36, 0x88], // 31 deep arch opening
  [0x28, 0x24, 0x5c], // 32 underside navy tip
  [0xae, 0x94, 0xdc] // 33 underside rock lavender
]
// explicit 4 shades (lit top, front, side, back) for the banner look: cream lit, lavender shadows
const CUSTOM: {[c: number]: number[][]} = {
  20: [[0xfb, 0xf3, 0xe6], [0xef, 0xe2, 0xe8], [0xcd, 0xb9, 0xec], [0xa5, 0x92, 0xd4]],
  21: [[0xe4, 0xd8, 0xf6], [0xc9, 0xb6, 0xee], [0xa9, 0x8b, 0xd9], [0x8a, 0x6c, 0xc4]],
  22: [[0xb4, 0x98, 0xe0], [0x9c, 0x7f, 0xd2], [0x82, 0x66, 0xbe], [0x6c, 0x52, 0xaa]],
  23: [[0x6a, 0x4f, 0xa8], [0x52, 0x3e, 0x90], [0x3c, 0x30, 0x78], [0x24, 0x22, 0x56]],
  24: [[0xff, 0xec, 0xf6], [0xff, 0xe3, 0xf1], [0xff, 0xdd, 0xee], [0xff, 0xd6, 0xea]],
  25: [[0x7a, 0x66, 0xb8], [0x6e, 0x5b, 0xb0], [0x64, 0x52, 0xa4], [0x58, 0x48, 0x96]],
  26: [[0xf6, 0xee, 0xf6], [0xe9, 0xdc, 0xf0], [0xd6, 0xc6, 0xe8], [0xc3, 0xad, 0xea]],
  27: [[0xff, 0xf2, 0xd6], [0xff, 0xe9, 0xc2], [0xf4, 0xd6, 0xa8], [0xe0, 0xc0, 0x90]],
  28: [[0xf0, 0xe4, 0xee], [0xdc, 0xcc, 0xee], [0xbc, 0xa6, 0xe4], [0x9a, 0x82, 0xcc]],
  29: [[0x9c, 0x86, 0xd0], [0x8a, 0x72, 0xc4], [0x78, 0x60, 0xb4], [0x66, 0x50, 0xa2]],
  30: [[0xff, 0xe8, 0xc0], [0xff, 0xdf, 0xb0], [0xff, 0xd4, 0xa6], [0xf6, 0xc8, 0x9c]],
  31: [[0x4e, 0x40, 0x98], [0x44, 0x36, 0x88], [0x3c, 0x30, 0x7c], [0x34, 0x2a, 0x70]],
  32: [[0x34, 0x2e, 0x74], [0x2a, 0x26, 0x62], [0x22, 0x20, 0x54], [0x1a, 0x1a, 0x46]],
  33: [[0xc6, 0xb0, 0xec], [0xb0, 0x96, 0xde], [0x98, 0x7e, 0xce], [0x82, 0x68, 0xbe]]
}
const SHADE = [1.0, 0.88, 0.74, 0.6]
const PAL_W = PAL.length * 4

// ---- easing
function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x
}
function easeOutBack(x: number): number {
  const c1 = 1.70158
  const c3 = c1 + 1
  x = clamp01(x)
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2)
}
function easeInOut(x: number): number {
  x = clamp01(x)
  return x * x * (3 - 2 * x)
}
/** 0 -> 1 between a and b. */
function ramp(t: number, a: number, b: number): number {
  return clamp01((t - a) / (b - a))
}

// ---- tiny geometry builder (position3, normal3, uv2); uv.x selects palette colour+shade
class Geo {
  v: number[] = []
  i: number[] = []

  private u(c: number, s: number): number {
    return (c * 4 + s + 0.5) / PAL_W
  }

  quad(ax: number, ay: number, az: number, bx: number, by: number, bz: number,
       cx: number, cy: number, cz: number, dx: number, dy: number, dz: number, col: number, shade: number): void {
    const n = this.v.length / 8
    const u = this.u(col, shade)
    this.v.push(ax, ay, az, 0, 1, 0, u, 0.5, bx, by, bz, 0, 1, 0, u, 0.5,
                cx, cy, cz, 0, 1, 0, u, 0.5, dx, dy, dz, 0, 1, 0, u, 0.5)
    this.i.push(n, n + 1, n + 2, n, n + 2, n + 3)
  }

  tri(ax: number, ay: number, az: number, bx: number, by: number, bz: number,
      cx: number, cy: number, cz: number, col: number, shade: number): void {
    const n = this.v.length / 8
    const u = this.u(col, shade)
    this.v.push(ax, ay, az, 0, 1, 0, u, 0.5, bx, by, bz, 0, 1, 0, u, 0.5, cx, cy, cz, 0, 1, 0, u, 0.5)
    this.i.push(n, n + 1, n + 2)
  }

  /** Axis-aligned box; front (+z, toward viewer) is lit, sides darker. */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, col: number): void {
    this.quad(x0, y1, z0, x1, y1, z0, x1, y1, z1, x0, y1, z1, col, 0) // top
    this.quad(x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1, col, 1) // front
    this.quad(x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0, col, 2) // left
    this.quad(x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1, col, 2) // right
    this.quad(x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0, col, 3) // back
  }

  private sideShade(nx: number, nz: number): number {
    const d = -0.45 * nx + 0.89 * nz // light from front-left
    return d > 0.55 ? 1 : d > 0 ? 2 : 3
  }

  /** Vertical cylinder (or cone if r1 = 0) on the ground at (cx, y0, cz). */
  cyl(cx: number, y0: number, cz: number, r0: number, r1: number, h: number, seg: number, col: number, cap: boolean = true): void {
    const y1 = y0 + h
    for (let k = 0; k < seg; k++) {
      const a0 = (k / seg) * Math.PI * 2
      const a1 = ((k + 1) / seg) * Math.PI * 2
      const am = (a0 + a1) * 0.5
      const s0 = Math.sin(a0), c0 = Math.cos(a0), s1 = Math.sin(a1), c1 = Math.cos(a1)
      const sh = this.sideShade(Math.sin(am), Math.cos(am))
      if (r1 <= 0.001) {
        this.tri(cx + s0 * r0, y0, cz + c0 * r0, cx + s1 * r0, y0, cz + c1 * r0, cx, y1, cz, col, sh)
      } else {
        this.quad(cx + s0 * r0, y0, cz + c0 * r0, cx + s1 * r0, y0, cz + c1 * r0,
                  cx + s1 * r1, y1, cz + c1 * r1, cx + s0 * r1, y1, cz + c0 * r1, col, sh)
        if (cap) this.tri(cx, y1, cz, cx + s0 * r1, y1, cz + c0 * r1, cx + s1 * r1, y1, cz + c1 * r1, col, 0)
      }
    }
  }

  /** Low-poly sphere (flat shaded by facet normal). */
  sphere(cx: number, cy: number, cz: number, r: number, col: number, lat: number = 5, lon: number = 8, sy: number = 1): void {
    for (let j = 0; j < lat; j++) {
      const p0 = (j / lat) * Math.PI - Math.PI / 2
      const p1 = ((j + 1) / lat) * Math.PI - Math.PI / 2
      const pm = (p0 + p1) * 0.5
      for (let k = 0; k < lon; k++) {
        const a0 = (k / lon) * Math.PI * 2
        const a1 = ((k + 1) / lon) * Math.PI * 2
        const am = (a0 + a1) * 0.5
        const ny = Math.sin(pm)
        const sh = ny > 0.55 ? 0 : ny < -0.4 ? 3 : this.sideShade(Math.sin(am), Math.cos(am))
        const P = (p: number, a: number, o: number[]): void => {
          o[0] = cx + Math.cos(p) * Math.sin(a) * r
          o[1] = cy + Math.sin(p) * r * sy
          o[2] = cz + Math.cos(p) * Math.cos(a) * r
        }
        const A = [0, 0, 0], B = [0, 0, 0], C = [0, 0, 0], D = [0, 0, 0]
        P(p0, a0, A); P(p0, a1, B); P(p1, a1, C); P(p1, a0, D)
        this.quad(A[0], A[1], A[2], B[0], B[1], B[2], C[0], C[1], C[2], D[0], D[1], D[2], col, sh)
      }
    }
  }

  /** Flat disc on the ground (y). */
  disc(cx: number, y: number, cz: number, r: number, seg: number, col: number, shade: number = 0): void {
    for (let k = 0; k < seg; k++) {
      const a0 = (k / seg) * Math.PI * 2
      const a1 = ((k + 1) / seg) * Math.PI * 2
      this.tri(cx, y, cz, cx + Math.sin(a0) * r, y, cz + Math.cos(a0) * r, cx + Math.sin(a1) * r, y, cz + Math.cos(a1) * r, col, shade)
    }
  }

  /** Elliptical lathe band between (y0, r0) and (y1, r1); shade < 0 = by facing. */
  band(cx: number, cz: number, sz: number, y0: number, r0: number, y1: number, r1: number, seg: number, col: number, shade: number = -1): void {
    for (let k = 0; k < seg; k++) {
      const a0 = (k / seg) * Math.PI * 2
      const a1 = ((k + 1) / seg) * Math.PI * 2
      const am = (a0 + a1) * 0.5
      const s0 = Math.sin(a0), c0 = Math.cos(a0), s1 = Math.sin(a1), c1 = Math.cos(a1)
      const sh = shade >= 0 ? shade : this.sideShade(Math.sin(am), Math.cos(am))
      this.quad(cx + s0 * r0, y0, cz + c0 * r0 * sz, cx + s1 * r0, y0, cz + c1 * r0 * sz,
                cx + s1 * r1, y1, cz + c1 * r1 * sz, cx + s0 * r1, y1, cz + c0 * r1 * sz, col, sh)
    }
  }

  /** Flat ellipse (top surface). */
  edisc(cx: number, y: number, cz: number, rx: number, rz: number, seg: number, col: number, shade: number = 0): void {
    for (let k = 0; k < seg; k++) {
      const a0 = (k / seg) * Math.PI * 2
      const a1 = ((k + 1) / seg) * Math.PI * 2
      this.tri(cx, y, cz, cx + Math.sin(a0) * rx, y, cz + Math.cos(a0) * rz, cx + Math.sin(a1) * rx, y, cz + Math.cos(a1) * rz, col, shade)
    }
  }

  /** Upper hemisphere (dome) centred at (cx, cy, cz). */
  dome(cx: number, cy: number, cz: number, r: number, col: number, lat: number = 3, lon: number = 10): void {
    for (let j = 0; j < lat; j++) {
      const p0 = (j / lat) * Math.PI * 0.5
      const p1 = ((j + 1) / lat) * Math.PI * 0.5
      const pm = (p0 + p1) * 0.5
      const y0 = cy + Math.sin(p0) * r, y1 = cy + Math.sin(p1) * r
      const q0 = Math.cos(p0) * r, q1 = Math.cos(p1) * r
      for (let k = 0; k < lon; k++) {
        const a0 = (k / lon) * Math.PI * 2
        const a1 = ((k + 1) / lon) * Math.PI * 2
        const am = (a0 + a1) * 0.5
        const sh = Math.sin(pm) > 0.6 ? 0 : this.sideShade(Math.sin(am), Math.cos(am))
        this.quad(cx + Math.sin(a0) * q0, y0, cz + Math.cos(a0) * q0, cx + Math.sin(a1) * q0, y0, cz + Math.cos(a1) * q0,
                  cx + Math.sin(a1) * q1, y1, cz + Math.cos(a1) * q1, cx + Math.sin(a0) * q1, y1, cz + Math.cos(a0) * q1, col, sh)
      }
    }
  }

  /** Tall slab with a round (arched) top, extruded along z; optional dark arch cut-out on the front. */
  archTower(x: number, z: number, w: number, d: number, h: number, col: number, cutCol: number, seg: number = 8): void {
    const r = w * 0.5
    const zb = z - d * 0.5
    const zf = z + d * 0.5
    this.box(x - r, 0, zb, x + r, h, zf, col)
    for (let k = 0; k < seg; k++) {
      const a0 = (k / seg) * Math.PI
      const a1 = ((k + 1) / seg) * Math.PI
      const am = (a0 + a1) * 0.5
      const x0 = x + Math.cos(a0) * r, y0 = h + Math.sin(a0) * r
      const x1 = x + Math.cos(a1) * r, y1 = h + Math.sin(a1) * r
      const sh = Math.sin(am) > 0.5 ? 0 : Math.cos(am) > 0 ? 2 : 1
      this.quad(x0, y0, zf, x0, y0, zb, x1, y1, zb, x1, y1, zf, col, sh)
      this.tri(x, h, zf, x0, y0, zf, x1, y1, zf, col, 1)
      this.tri(x, h, zb, x1, y1, zb, x0, y0, zb, col, 3)
    }
    if (cutCol >= 0) {
      // arch opening: tall rectangle + half circle, a hair in front of the face
      const cr = w * 0.24
      const cy0 = h * 0.22
      const cy1 = h * 0.78
      const zc = zf + 0.08
      this.quad(x - cr, cy0, zc, x + cr, cy0, zc, x + cr, cy1, zc, x - cr, cy1, zc, cutCol, 1)
      for (let k = 0; k < 6; k++) {
        const a0 = (k / 6) * Math.PI
        const a1 = ((k + 1) / 6) * Math.PI
        this.tri(x, cy1, zc, x + Math.cos(a0) * cr, cy1 + Math.sin(a0) * cr, zc, x + Math.cos(a1) * cr, cy1 + Math.sin(a1) * cr, zc, cutCol, 1)
      }
    }
  }

  /**
   * Generic lathe (build time only). prof = [y, r, y, r, ...] relative to (cx, y0, cz); colour per band from col(yMid).
   * ax/az scale the ring (ellipses), jit = per-vertex radius noise, twist = ring rotation per profile step.
   * flatShade: facets shaded by their normal (top = lit, down = dark); false = side shading only (underside gradient).
   */
  lathe(cx: number, y0: number, cz: number, prof: number[], seg: number, col: (y: number) => number,
        ax: number = 1, az: number = 1, jit: number = 0, twist: number = 0, seed: number = 0, flatShade: boolean = true): void {
    const nP = prof.length / 2
    const P: number[] = []
    for (let j = 0; j < nP; j++) {
      for (let k = 0; k < seg; k++) {
        const a = (k / seg) * Math.PI * 2 + twist * j
        const h = Math.sin((j + 1) * 12.9898 + (k + 1) * 78.233 + seed * 37.719) * 43758.5453
        const n = jit > 0 ? 1 + jit * ((h - Math.floor(h)) * 2 - 1) : 1
        const r = prof[j * 2 + 1] * n
        P.push(cx + Math.sin(a) * r * ax, y0 + prof[j * 2], cz + Math.cos(a) * r * az)
      }
    }
    for (let j = 0; j < nP - 1; j++) {
      const c = col(y0 + (prof[j * 2] + prof[j * 2 + 2]) * 0.5)
      for (let k = 0; k < seg; k++) {
        const k1 = (k + 1) % seg
        const A = (j * seg + k) * 3, B = (j * seg + k1) * 3, C = ((j + 1) * seg + k1) * 3, D = ((j + 1) * seg + k) * 3
        // facet normal (outward for rings going up)
        const ux = P[B] - P[A], uy = P[B + 1] - P[A + 1], uz = P[B + 2] - P[A + 2]
        const vx = P[D] - P[A], vy = P[D + 1] - P[A + 1], vz = P[D + 2] - P[A + 2]
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
        const nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1
        nx /= nl; ny /= nl; nz /= nl
        if (prof[j * 2 + 2] < prof[j * 2]) { nx = -nx; ny = -ny; nz = -nz } // profile going down: flip
        let sh: number
        if (flatShade && ny > 0.62) sh = 0
        else if (flatShade && ny < -0.55) sh = 3
        else sh = this.sideShade(nx, nz)
        this.quad(P[A], P[A + 1], P[A + 2], P[B], P[B + 1], P[B + 2], P[C], P[C + 1], P[C + 2], P[D], P[D + 1], P[D + 2], c, sh)
      }
    }
  }

  /** Flat ring (annulus) at height y: halo rings around towers. */
  annulus(cx: number, y: number, cz: number, r0: number, r1: number, seg: number, col: number, thick: number = 0.25): void {
    for (let k = 0; k < seg; k++) {
      const a0 = (k / seg) * Math.PI * 2
      const a1 = ((k + 1) / seg) * Math.PI * 2
      const s0 = Math.sin(a0), c0 = Math.cos(a0), s1 = Math.sin(a1), c1 = Math.cos(a1)
      this.quad(cx + s0 * r1, y, cz + c0 * r1, cx + s1 * r1, y, cz + c1 * r1, cx + s1 * r0, y, cz + c1 * r0, cx + s0 * r0, y, cz + c0 * r0, col, 0)
      this.quad(cx + s0 * r1, y - thick, cz + c0 * r1, cx + s1 * r1, y - thick, cz + c1 * r1, cx + s1 * r1, y, cz + c1 * r1, cx + s0 * r1, y, cz + c0 * r1, col, 1)
    }
  }

  /**
   * Parabolic arch slab (banner signature): tall slab whose sides rise straight then curve into a pointed ogive top,
   * extruded along z; dark arched opening on the front; `lean` shears x with height (tilt toward the centre).
   */
  archSlab(x: number, z: number, w: number, d: number, H: number, lean: number, col: number, cutCol: number): void {
    const hs = H * 0.58
    const half: number[] = [] // right half outline, bottom -> top
    half.push(w * 0.5, 0, w * 0.44, hs * 0.5, w * 0.4, hs)
    const NC = 6
    for (let i = 1; i <= NC; i++) {
      const th = (i / NC) * Math.PI * 0.5
      half.push(w * 0.4 * Math.cos(th) * (1 - 0.15 * Math.sin(th)), hs + (H - hs) * Math.sin(th))
    }
    const out: number[] = [] // full outline, ccw seen from the front
    for (let i = 0; i < half.length; i += 2) out.push(half[i], half[i + 1])
    for (let i = half.length - 4; i >= 0; i -= 2) out.push(-half[i], half[i + 1])
    const n = out.length / 2
    const zf = z + d * 0.5, zb = z - d * 0.5
    const cyc = hs * 0.45
    for (let i = 0; i < n; i++) {
      const i1 = (i + 1) % n
      const x0 = x + out[i * 2] + out[i * 2 + 1] * lean, y0 = out[i * 2 + 1]
      const x1 = x + out[i1 * 2] + out[i1 * 2 + 1] * lean, y1 = out[i1 * 2 + 1]
      const cxl = x + cyc * lean
      this.tri(cxl, cyc, zf, x0, y0, zf, x1, y1, zf, col, y0 + y1 > H * 1.5 ? 0 : 1) // front (fan)
      this.tri(cxl, cyc, zb, x1, y1, zb, x0, y0, zb, col, 3) // back
      if (y0 === 0 && y1 === 0) continue
      const ex = x1 - x0, ey = y1 - y0
      // edge faces up (top of the ogive) = lit; left side = light from front-left; right side darker
      const sh = Math.abs(ey) < Math.abs(ex) * 1.2 ? 0 : (x0 + x1) * 0.5 < x + ((y0 + y1) * 0.5) * lean ? 1 : 2
      this.quad(x0, y0, zf, x0, y0, zb, x1, y1, zb, x1, y1, zf, col, sh)
    }
    if (cutCol >= 0) {
      // arched opening: narrow straight sides + pointed top, a hair in front of the face
      const cw = w * 0.2, cy0 = H * 0.06, cy1 = H * 0.5, ctop = H * 0.74, zc = zf + 0.18
      const pts: number[] = [cw, cy0, cw, cy1]
      for (let i = 1; i <= 5; i++) {
        const th = (i / 5) * Math.PI * 0.5
        pts.push(cw * Math.cos(th), cy1 + (ctop - cy1) * Math.sin(th))
      }
      const m = pts.length / 2
      const ccy = (cy0 + cy1) * 0.5
      for (let i = 0; i < m - 1; i++) {
        for (const sgn of [1, -1]) {
          const ax0 = x + sgn * pts[i * 2] + pts[i * 2 + 1] * lean, ay0 = pts[i * 2 + 1]
          const ax1 = x + sgn * pts[i * 2 + 2] + pts[i * 2 + 3] * lean, ay1 = pts[i * 2 + 3]
          this.tri(x + ccy * lean, ccy, zc, ax0, ay0, zc, ax1, ay1, zc, cutCol, 1)
        }
      }
      this.tri(x + ccy * lean, ccy, zc, x - cw + cy0 * lean, cy0, zc, x + cw + cy0 * lean, cy0, zc, cutCol, 1)
      // glowing sill at the bottom of the opening
      this.quad(x - cw + cy0 * lean, cy0, zc + 0.05, x + cw + cy0 * lean, cy0, zc + 0.05, x + cw + (cy0 + 0.5) * lean, cy0 + 0.5, zc + 0.05,
                x - cw + (cy0 + 0.5) * lean, cy0 + 0.5, zc + 0.05, 30, 0)
    }
  }

  /** Sky bridge: a thin arching deck between two points (slight upward bow). */
  bridge(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, wd: number, bow: number, col: number): void {
    const N = 8
    const dx = x1 - x0, dz = z1 - z0
    const L = Math.sqrt(dx * dx + dz * dz) || 1
    const px = (-dz / L) * wd * 0.5, pz = (dx / L) * wd * 0.5
    let lx = x0, ly = y0, lz = z0
    for (let i = 1; i <= N; i++) {
      const u = i / N
      const x = x0 + dx * u, z = z0 + dz * u, y = y0 + (y1 - y0) * u + Math.sin(u * Math.PI) * bow
      this.quad(lx - px, ly, lz - pz, lx + px, ly, lz + pz, x + px, y, z + pz, x - px, y, z - pz, col, 0) // deck
      this.quad(lx - px, ly - 0.45, lz - pz, lx - px, ly, lz - pz, x - px, y, z - pz, x - px, y - 0.45, z - pz, 30, 1) // glowing edge
      this.quad(lx + px, ly - 0.45, lz + pz, lx + px, ly, lz + pz, x + px, y, z + pz, x + px, y - 0.45, z + pz, col, 2)
      lx = x; ly = y; lz = z
    }
  }

  build(): RenderMesh {
    const mb = new MeshBuilder([
      {name: "position", components: 3},
      {name: "normal", components: 3},
      {name: "texture0", components: 2}
    ])
    mb.topology = MeshTopology.Triangles
    mb.indexType = MeshIndexType.UInt16
    mb.appendVerticesInterleaved(this.v)
    mb.appendIndices(this.i)
    mb.updateMesh()
    return mb.getMesh()
  }
}

function makePaletteTexture(): Texture {
  const h = 2
  const tex = ProceduralTextureProvider.createWithFormat(PAL_W, h, TextureFormat.RGBA8Unorm)
  const px = new Uint8Array(PAL_W * h * 4)
  for (let y = 0; y < h; y++) {
    for (let c = 0; c < PAL.length; c++) {
      for (let s = 0; s < 4; s++) {
        const i = (y * PAL_W + c * 4 + s) * 4
        const cu = CUSTOM[c]
        px[i] = cu ? cu[s][0] : Math.round(PAL[c][0] * SHADE[s])
        px[i + 1] = cu ? cu[s][1] : Math.round(PAL[c][1] * SHADE[s])
        px[i + 2] = cu ? cu[s][2] : Math.round(PAL[c][2] * SHADE[s])
        px[i + 3] = 255
      }
    }
  }
  ;(tex.control as ProceduralTextureProvider).setPixels(0, 0, PAL_W, h, px)
  return tex
}

// ---- scene content
interface GrowItem {
  so: SceneObject
  t: Transform
  start: number // seconds after B_PARK
  x: number
  z: number
}

const N_SPARK = 18
const N_CLOUD = 8
const N_WISP = 4 // cloud wisps that stay around/below the island

export class DreamIntro {
  private parent: SceneObject
  private root: SceneObject = null
  private rootT: Transform
  private diorama: SceneObject
  private dioT: Transform
  private groups: Transform[] = [] // skyline groups (centre first) rise one after another
  private groupStart: number[] = []
  private wisps: Sprite[] = []
  private wispBase: number[] = [] // x, y, z, size
  private underGlow: Sprite
  private tipGlow: Sprite
  private rocks: Transform[] = [] // floating rock fragments under the island (two counter-bobbing sets)
  private heroTip = new vec3(0, 0, 0)
  private heroStart = 0
  private heroShone = false
  private tops: number[] = [] // x, y, z of spire tips for ambient sparkles
  private ambAcc = 0
  private person: Transform
  private meshMat: Material
  private meshColor = new vec4(1, 1, 1, 1)
  private audio: AudioComponent = null

  private clouds: Sprite[] = []
  private cloudBase: number[] = [] // x, y, z, size per cloud
  private star: Sprite
  private title: Sprite
  private subtitle: Text
  private titleT: Transform
  private bubble: SceneObject
  private bubbleText: Text
  private bubbleBg: Sprite
  private portal: Sprite
  private portalGlow: Sprite
  private glow: Sprite
  private turnText: Text
  private sayText: Text
  private hint: Text
  private grow: GrowItem[] = []

  // sparkle pool (parallel arrays, no allocations at runtime)
  private sp: Sprite[] = []
  private spT0: number[] = []
  private spLife: number[] = []
  private spX: number[] = []
  private spY: number[] = []
  private spZ: number[] = []
  private spVy: number[] = []
  private spSize: number[] = []
  private spNext = 0
  private emitAcc = 0

  private tmp = new vec3(0, 0, 0)
  private tmpS = new vec3(1, 1, 1)
  private colTmp = new vec4(1, 1, 1, 1)
  private textCol = new vec4(0.97, 0.92, 0.85, 1)

  private t0 = 0
  private lastT = 0
  private skipT0 = -1
  private onDone: () => void = null
  private _playing = false

  get playing(): boolean {
    return this._playing
  }

  constructor(parent: SceneObject) {
    this.parent = parent
  }

  play(cam: Transform, onDone: () => void): void {
    if (this._playing) this.destroyAll()
    this.onDone = onDone
    this.build()
    // place the diorama in front of the user, upright, facing them (yaw only)
    const camPos = cam.getWorldPosition()
    const f = cam.forward // camera looks along -forward
    let dx = -f.x
    let dz = -f.z
    const len = Math.sqrt(dx * dx + dz * dz)
    if (len < 0.01) {
      dx = 0
      dz = -1
    } else {
      dx /= len
      dz /= len
    }
    this.rootT.setWorldPosition(new vec3(camPos.x + dx * DIST_CM, camPos.y - DROP_CM, camPos.z + dz * DIST_CM))
    this.rootT.setWorldRotation(quat.fromEulerAngles(0, Math.atan2(-dx, -dz), 0))
    this.t0 = getTime()
    this.skipT0 = -1
    this._playing = true
    if (this.audio) this.audio.play(1)
    this.update()
  }

  skip(): void {
    if (!this._playing || this.skipT0 >= 0) return
    this.skipT0 = getTime()
    if (this.audio && this.audio.isPlaying()) this.audio.stop(true)
  }

  update(): void {
    if (!this._playing) return
    const now = getTime()
    const t = now - this.t0
    const dt = Math.min(0.1, Math.max(0, t - this.lastT))
    this.lastT = t
    let master = 1
    if (this.skipT0 >= 0) {
      master = 1 - ramp(now, this.skipT0, this.skipT0 + SKIP_FADE)
      if (master <= 0) {
        this.finish()
        return
      }
    } else if (t >= B_END + END_HOLD) {
      this.finish()
      return
    }
    this.animTitle(t, master)
    this.animCity(t, master, dt)
    this.animPerson(t)
    this.animPortalPark(t, master, dt)
    this.animOutro(t, master, dt)
    this.animSparks(t, master)
  }

  // ------------------------------------------------------------------ timeline pieces
  private animTitle(t: number, m: number): void {
    // title pops at 0.15 s, floats up + fades after the clouds blow away
    const pop = easeOutBack(ramp(t, 0.15, 0.85))
    const out = easeInOut(ramp(t, B_REVEAL + 1.4, B_REVEAL + 2.8))
    const a = clamp01(pop) * (1 - out) * m
    this.tmpS.x = pop
    this.tmpS.y = pop
    this.tmpS.z = 1
    this.titleT.setLocalScale(this.tmpS)
    this.tmp.x = 0
    this.tmp.y = 17 + out * 8 + Math.sin(t * 1.4) * 0.6
    this.tmp.z = 18
    this.titleT.setLocalPosition(this.tmp)
    this.title.setAlpha(a)
    this.setTextAlpha(this.subtitle, a * ramp(t, 0.6, 1.1))
    // star twinkle beside the title
    const tw = 0.75 + 0.25 * Math.sin(t * 7)
    this.star.setAlpha(a * tw)
    const st = this.star.so.getTransform()
    this.tmpS.x = 7 * (0.85 + 0.15 * tw) * pop
    this.tmpS.y = this.tmpS.x
    st.setLocalScale(this.tmpS)
    // clouds: puff in around the title, then the wind blows them sideways
    for (let k = 0; k < N_CLOUD; k++) {
      const c = this.clouds[k]
      const bx = this.cloudBase[k * 4], by = this.cloudBase[k * 4 + 1], bz = this.cloudBase[k * 4 + 2], sz = this.cloudBase[k * 4 + 3]
      const pin = easeOutBack(ramp(t, 0.05 * k, 0.05 * k + 0.7))
      const w = ramp(t, B_REVEAL + 0.04 * k, B_REVEAL + 1.6 + 0.04 * k)
      const dir = bx >= 0 ? 1 : -1
      this.tmp.x = bx + dir * w * w * 70 + Math.sin(t * 0.8 + k) * 1.2
      this.tmp.y = by + w * 6 + Math.cos(t * 0.7 + k * 1.7) * 0.8
      this.tmp.z = bz
      const ct = c.so.getTransform()
      ct.setLocalPosition(this.tmp)
      this.tmpS.x = sz * Math.max(0.01, pin) * (1 + w * 0.3)
      this.tmpS.y = this.tmpS.x * 0.625
      this.tmpS.z = 1
      ct.setLocalScale(this.tmpS)
      c.setAlpha(clamp01(pin) * (1 - w) * 0.95 * m)
      c.so.enabled = w < 1
    }
  }

  private animCity(t: number, m: number, dt: number): void {
    // the island rises out of the clouds, then hovers (bob + slow drift); dream fade lifts and dissolves it
    const rise = 1 - Math.pow(1 - ramp(t, B_REVEAL - 0.2, B_REVEAL + 1.8), 3)
    const dfade = easeInOut(ramp(t, B_TURN, B_TURN + 1.6))
    const hover = ramp(t, B_REVEAL + 1.2, B_REVEAL + 3.0)
    const bob = Math.sin(t * 1.25) * 1.5 * hover
    this.tmp.x = Math.sin(t * 0.23) * 1.2 * hover
    this.tmp.y = -30 * (1 - rise) + bob + dfade * 10
    this.tmp.z = 0
    this.dioT.setLocalPosition(this.tmp)
    this.tmpS.x = 1 - dfade * 0.08
    this.tmpS.y = 1 + dfade * 0.35
    this.tmpS.z = 1 - dfade * 0.08
    this.dioT.setLocalScale(this.tmpS)
    // skyline groups pop up from the island surface, centre first
    for (let g = 0; g < this.groups.length; g++) {
      const st = this.groupStart[g]
      const p = easeOutBack(ramp(t, st, st + 0.75))
      this.tmpS.x = 1
      this.tmpS.y = Math.max(0.01, p)
      this.tmpS.z = 1
      this.groups[g].setLocalScale(this.tmpS)
    }
    const a = clamp01(ramp(t, B_REVEAL - 0.1, B_REVEAL + 0.6)) * (1 - dfade) * m
    this.meshColor.x = 1
    this.meshColor.y = 1
    this.meshColor.z = 1
    this.meshColor.w = a
    this.meshMat.mainPass.baseColor = this.meshColor
    this.diorama.enabled = a > 0.003
    this.underGlow.setAlpha(a * (0.3 + 0.06 * Math.sin(t * 1.7)))
    this.tipGlow.setAlpha(a * (0.55 + 0.25 * Math.sin(t * 2.1)))
    // floating rock fragments: two sets bob in counter-phase under the island
    for (let k = 0; k < this.rocks.length; k++) {
      const ph = k === 0 ? 0 : Math.PI
      this.tmp.x = Math.sin(t * 0.31 + ph) * 1.2
      this.tmp.y = Math.sin(t * 0.9 + ph) * 1.6 - 6 * (1 - rise)
      this.tmp.z = 0
      this.rocks[k].setLocalPosition(this.tmp)
    }
    // the hero megatower arrives last with a little shine at its antenna
    if (!this.heroShone && t > this.heroStart + 0.55 && this.skipT0 < 0) {
      this.heroShone = true
      for (let k = 0; k < 6; k++) {
        this.emit(t, this.heroTip.x + (Math.random() - 0.5) * 2.5, this.heroTip.y + bob - 2 + k * 0.6, this.heroTip.z, 4 + Math.random() * 5, 2.4 + Math.random() * 1.6)
      }
    }
    // cloud wisps drifting around and below the island
    for (let k = 0; k < N_WISP; k++) {
      const w = this.wisps[k]
      const bx = this.wispBase[k * 4], by = this.wispBase[k * 4 + 1], bz = this.wispBase[k * 4 + 2], sz = this.wispBase[k * 4 + 3]
      const win = easeInOut(ramp(t, B_REVEAL + 0.4 + k * 0.15, B_REVEAL + 1.8 + k * 0.15))
      this.tmp.x = bx + Math.sin(t * 0.17 + k * 1.9) * 4
      this.tmp.y = by - 10 * (1 - win) + Math.sin(t * 0.5 + k) * 0.8 + dfade * 8
      this.tmp.z = bz
      const wt = w.so.getTransform()
      wt.setLocalPosition(this.tmp)
      this.tmpS.x = sz * (1 + 0.05 * Math.sin(t * 0.4 + k))
      this.tmpS.y = sz * 0.5
      this.tmpS.z = 1
      wt.setLocalScale(this.tmpS)
      const wa = win * 0.8 * (1 - dfade) * m
      w.so.enabled = wa > 0.003
      w.setAlpha(wa)
    }
    // gentle sparkles around the spire tips while the city is up
    if (a > 0.5 && t > B_REVEAL + 1.5 && t < B_TURN && this.skipT0 < 0 && this.tops.length > 0) {
      this.ambAcc += dt * 2.2
      while (this.ambAcc >= 1) {
        this.ambAcc -= 1
        const i = Math.floor(Math.random() * (this.tops.length / 3)) * 3
        this.emit(t, this.tops[i] + (Math.random() - 0.5) * 3, this.tops[i + 1] + bob, this.tops[i + 2], 2 + Math.random() * 3, 1.6 + Math.random())
      }
    }
  }

  private animPerson(t: number): void {
    // walks in from the left (B_WALK .. +3.6 s), stops in front of the middle house, turns to it
    const walk = ramp(t, B_WALK, B_WALK + 3.6)
    const x = -36 + 36 * easeInOut(walk)
    const moving = walk > 0 && walk < 1
    const bob = moving ? Math.abs(Math.sin(t * 9)) * 0.7 : 0
    this.tmp.x = x
    this.tmp.y = bob
    this.tmp.z = PZ
    this.person.setLocalPosition(this.tmp)
    const turn = easeInOut(ramp(t, B_WALK + 3.6, B_WALK + 4.2))
    // facing +x while walking (yaw +90deg), then the building (-z, yaw 180deg)
    this.person.setLocalRotation(quat.fromEulerAngles(0, Math.PI * 0.5 + turn * Math.PI * 0.5, Math.sin(t * 9) * (moving ? 0.06 : 0)))
    this.person.getSceneObject().enabled = t > B_WALK - 0.1
    // thought bubble with the example dream
    const bIn = easeOutBack(ramp(t, B_EXAMPLE, B_EXAMPLE + 0.5))
    const bOut = ramp(t, B_PARK + 1.2, B_PARK + 1.8)
    const ba = clamp01(bIn) * (1 - bOut)
    this.bubble.enabled = ba > 0.01
    if (this.bubble.enabled) {
      const bt = this.bubble.getTransform()
      this.tmpS.x = Math.max(0.01, bIn)
      this.tmpS.y = this.tmpS.x
      this.tmpS.z = 1
      bt.setLocalScale(this.tmpS)
      this.setTextAlpha(this.bubbleText, ba)
      this.bubbleBg.setAlpha(ba * 0.8)
    }
  }

  private animPortalPark(t: number, m: number, dt: number): void {
    // portal ring opens on the ground around the person
    const pin = easeOutBack(ramp(t, B_PORTAL, B_PORTAL + 0.9))
    const dfade = ramp(t, B_TURN, B_TURN + 1.4)
    const pa = clamp01(pin) * (1 - 0.45 * ramp(t, B_PARK + 1.5, B_PARK + 2.5)) * (1 - dfade) * m
    this.portal.so.enabled = pa > 0.003
    this.portalGlow.so.enabled = this.portal.so.enabled
    if (this.portal.so.enabled) {
      const pt = this.portal.so.getTransform()
      const s = 34 * Math.max(0.01, pin) * (1 + 0.03 * Math.sin(t * 3))
      this.tmpS.x = s
      this.tmpS.y = s
      this.tmpS.z = 1
      pt.setLocalScale(this.tmpS)
      pt.setLocalRotation(quat.fromEulerAngles(-Math.PI * 0.5, t * 0.9, 0))
      this.portal.setAlpha(pa)
      this.portalGlow.setAlpha(pa * 0.45)
      const gt = this.portalGlow.so.getTransform()
      this.tmpS.x = s * 1.25
      this.tmpS.y = this.tmpS.x
      gt.setLocalScale(this.tmpS)
    }
    // the flower park grows in, staggered, with sparkles
    for (let k = 0; k < this.grow.length; k++) {
      const g = this.grow[k]
      const st = B_PARK + g.start
      const p = easeOutBack(ramp(t, st, st + 0.6))
      g.so.enabled = t >= st
      if (!g.so.enabled) continue
      const s = Math.max(0.01, p)
      this.tmpS.x = s
      this.tmpS.y = s
      this.tmpS.z = s
      g.t.setLocalScale(this.tmpS)
      if (t - dt < st && this.skipT0 < 0) {
        for (let e = 0; e < 3; e++) this.emit(t, g.x + (Math.random() - 0.5) * 6, 2 + Math.random() * 6, g.z + (Math.random() - 0.5) * 6, 6 + Math.random() * 6, 2.4)
      }
    }
    // portal sparkles while it is open
    if (pa > 0.2 && t < B_TURN) {
      this.emitAcc += dt * 7
      while (this.emitAcc >= 1) {
        this.emitAcc -= 1
        const a = Math.random() * Math.PI * 2
        this.emit(t, PX + Math.sin(a) * 15, 0.5, PZ + Math.cos(a) * 15, 5 + Math.random() * 5, 1.8)
      }
    }
  }

  private animOutro(t: number, m: number, dt: number): void {
    // lavender dream glow + upward sparkle dissolve
    const gIn = ramp(t, B_TURN - 0.1, B_TURN + 0.8)
    const gOut = ramp(t, B_TURN + 1.4, B_TURN + 3.0)
    const ga = gIn * (1 - gOut) * 0.7 * m
    this.glow.so.enabled = ga > 0.003
    if (this.glow.so.enabled) {
      this.glow.setAlpha(ga)
      const s = 90 + 30 * gIn
      this.tmpS.x = s
      this.tmpS.y = s * 0.8
      this.tmpS.z = 1
      this.glow.so.getTransform().setLocalScale(this.tmpS)
    }
    if (t > B_TURN && t < B_TURN + 1.6 && this.skipT0 < 0) {
      this.emitAcc += dt * 26
      while (this.emitAcc >= 1) {
        this.emitAcc -= 1
        this.emit(t, (Math.random() - 0.5) * 80, Math.random() * 30, -24 + Math.random() * 50, 10 + Math.random() * 14, 2.2)
      }
    }
    // "Now it's your turn" + instruction
    const ta = easeOutBack(ramp(t, B_TURN + 0.5, B_TURN + 1.1))
    this.setTextAlpha(this.turnText, clamp01(ta) * m)
    const tt = this.turnText.getSceneObject().getTransform()
    this.tmpS.x = Math.max(0.01, ta)
    this.tmpS.y = this.tmpS.x
    this.tmpS.z = 1
    tt.setLocalScale(this.tmpS)
    const sa = ramp(t, B_SAY - 0.2, B_SAY + 0.5)
    this.setTextAlpha(this.sayText, sa * m)
    this.setTextAlpha(this.hint, ramp(t, 1.0, 1.8) * (1 - ramp(t, B_TURN, B_TURN + 0.5)) * 0.7 * m)
  }

  // ------------------------------------------------------------------ sparkles
  private emit(t: number, x: number, y: number, z: number, vy: number, size: number): void {
    const k = this.spNext
    this.spNext = (this.spNext + 1) % N_SPARK
    this.spT0[k] = t
    this.spLife[k] = 0.9 + Math.random() * 0.6
    this.spX[k] = x
    this.spY[k] = y
    this.spZ[k] = z
    this.spVy[k] = vy
    this.spSize[k] = size
  }

  private animSparks(t: number, m: number): void {
    for (let k = 0; k < N_SPARK; k++) {
      const s = this.sp[k]
      const age = t - this.spT0[k]
      const life = this.spLife[k]
      if (age < 0 || age > life) {
        if (s.so.enabled) s.so.enabled = false
        continue
      }
      s.so.enabled = true
      const u = age / life
      this.tmp.x = this.spX[k] + Math.sin(age * 5 + k) * 0.8
      this.tmp.y = this.spY[k] + this.spVy[k] * age
      this.tmp.z = this.spZ[k]
      const tr = s.so.getTransform()
      tr.setLocalPosition(this.tmp)
      const sz = this.spSize[k] * (u < 0.2 ? u / 0.2 : 1 - (u - 0.2) * 0.8)
      this.tmpS.x = sz
      this.tmpS.y = sz
      this.tmpS.z = 1
      tr.setLocalScale(this.tmpS)
      s.setAlpha((1 - u) * m)
    }
  }

  // ------------------------------------------------------------------ helpers
  private setTextAlpha(txt: Text, a: number): void {
    const so = txt.getSceneObject()
    so.enabled = a > 0.003
    if (!so.enabled) return
    const c = txt.textFill.color
    this.colTmp.x = c.x
    this.colTmp.y = c.y
    this.colTmp.z = c.z
    this.colTmp.w = a
    txt.textFill.color = this.colTmp
  }

  private finish(): void {
    const cb = this.onDone
    this.onDone = null
    this.destroyAll()
    if (cb) cb()
  }

  private destroyAll(): void {
    this._playing = false
    if (this.audio && this.audio.isPlaying()) this.audio.stop(false)
    if (this.root) this.root.destroy()
    this.root = null
    this.audio = null
    this.clouds = []
    this.sp = []
    this.grow = []
    this.groups = []
    this.groupStart = []
    this.wisps = []
    this.tops = []
    this.rocks = []
    this.heroShone = false
  }

  // ------------------------------------------------------------------ build (once per play)
  private build(): void {
    const sObj = (name: string, parent: SceneObject): SceneObject => {
      const so = global.scene.createSceneObject(name)
      so.setParent(parent)
      return so
    }
    this.root = sObj("DreamIntro", this.parent)
    this.rootT = this.root.getTransform()

    // voice
    try {
      const track = T_VOICE
      this.audio = this.root.createComponent("Component.AudioComponent") as AudioComponent
      this.audio.audioTrack = track
      this.audio.playbackMode = Audio.PlaybackMode.LowPower
    } catch (e) {
      print("[DreamIntro] no intro voice: " + e)
      this.audio = null
    }

    // shared mesh material: unlit sprite shader with the palette texture
    const baseMat = requireAsset("../WorldPatch/Materials/WP_Sprite.mat") as Material
    this.meshMat = baseMat.clone()
    this.meshMat.mainPass.baseTex = makePaletteTexture()
    this.meshMat.mainPass.depthTest = true
    this.meshMat.mainPass.depthWrite = true
    this.meshMat.mainPass.twoSided = true
    this.meshMat.mainPass.baseColor = this.meshColor
    const meshObj = (name: string, parent: SceneObject, g: Geo, order: number): SceneObject => {
      const so = sObj(name, parent)
      const rmv = so.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
      rmv.mesh = g.build()
      rmv.mainMaterial = this.meshMat
      rmv.setRenderOrder(order)
      return so
    }

    // --- diorama: floating dream island (banner style) + skyline
    this.diorama = sObj("Diorama", this.root)
    this.dioT = this.diorama.getTransform()
    this.dioT.setLocalRotation(quat.fromEulerAngles(TILT, 0, 0)) // static tip toward the viewer
    const sz = IRZ / IRX
    const isl = new Geo()
    isl.edisc(0, 0, 0, IRX, IRZ, 40, 20, 0) // cream top
    isl.edisc(PX, 0.06, PZ - 1, 21, 13, 28, 26, 0) // pale plaza in front
    isl.edisc(0, 0.04, -15, 34, 12.5, 28, 29, 0) // fake AO: soft violet shadow under the skyline
    isl.edisc(0, 0.05, -15, 29, 10.5, 28, 28, 1)
    isl.band(0, 0, sz, -0.9, IRX + 0.6, 0.35, IRX + 0.6, 40, 24, 0) // bright rim line
    isl.band(0, 0, sz, -2.2, IRX - 0.5, -0.9, IRX + 0.6, 40, 20) // lip
    // --- underside: deep, twisted, terraced rock spire (lavender -> violet -> navy), ~48 cm deep
    const under = [
      -2.2, IRX - 0.5,
      -4.4, 41,
      -5.8, 38.5, // terrace ledge
      -6.4, 34,
      -10, 30.5,
      -11.6, 28,
      -12.2, 23.5, // ledge
      -17, 19.5,
      -19, 16.5,
      -19.6, 13.5, // ledge
      -25, 10.5,
      -28, 8,
      -28.5, 6.2, // ledge
      -35, 4.2,
      -41, 2.2,
      -48, 0.05
    ]
    const ucol = (y: number): number => (y > -6 ? 33 : y > -13 ? 22 : y > -24 ? 23 : 32)
    isl.lathe(0, 0, 0, under, 26, ucol, 1, sz, 0.09, 0.07, 3, false)
    // vertical fins (ridges) on the upper underside
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2 + 0.2 + 0.15 * Math.sin(k * 3.1)
      const d = 0.05
      const r0 = 40.5, r1 = 21 + 4 * Math.sin(k * 1.7), y1 = -15 - 3 * Math.cos(k * 2.3)
      const P = (aa: number, r: number, y: number, o: number[]): void => {
        o[0] = Math.sin(aa) * r
        o[1] = y
        o[2] = Math.cos(aa) * r * sz
      }
      const A = [0, 0, 0], B = [0, 0, 0], C = [0, 0, 0], D = [0, 0, 0]
      P(a, r0, -4.6, A); P(a, r1, y1, B); P(a - d, 35, -6.2, C); P(a + d, 35, -6.2, D)
      isl.tri(A[0], A[1], A[2], B[0], B[1], B[2], C[0], C[1], C[2], 22, 1)
      isl.tri(A[0], A[1], A[2], D[0], D[1], D[2], B[0], B[1], B[2], 23, 2)
    }
    // hanging stalactites: varied, a few very long and thin
    const stal = [
      // angle, radius, top y, length, top radius
      0.3, 30, -10.5, 9, 2.6,
      1.2, 26, -11.5, 15, 2.2,
      2.1, 33, -8.5, 7, 2.4,
      2.9, 22, -16.5, 22, 1.6,
      3.6, 28, -11, 11, 2.4,
      4.4, 18, -18.5, 26, 1.3,
      5.2, 31, -9.5, 8, 2.2,
      5.9, 24, -14, 17, 1.8,
      0.8, 15, -21, 14, 1.6,
      3.3, 13, -22, 19, 1.4,
      4.9, 36, -7, 6, 2.0,
      1.7, 11, -24, 12, 1.5
    ]
    for (let k = 0; k < stal.length; k += 5) {
      const x = Math.sin(stal[k]) * stal[k + 1]
      const z = Math.cos(stal[k]) * stal[k + 1] * sz
      const L = stal[k + 3], r = stal[k + 4]
      const prof = [1.2, r, -L * 0.25, r * 0.78, -L * 0.6, r * 0.42, -L * 0.85, r * 0.16, -L, 0.02]
      const top = stal[k + 2]
      isl.lathe(x, top, z, prof, 7, (y: number) => (y > top - L * 0.3 ? 22 : y > top - L * 0.7 ? 23 : 32), 1, 1, 0.14, 0.12, k, false)
    }
    meshObj("Island", this.diorama, isl, 1)

    // floating rock fragments below the island (two sets bob in counter-phase)
    const rockSet = (list: number[]): Geo => {
      const g = new Geo()
      for (let k = 0; k < list.length; k += 4) {
        const x = list[k], y = list[k + 1], z = list[k + 2], r = list[k + 3]
        g.lathe(x, y, z, [r * 0.55, 0.02, r * 0.35, r * 0.75, 0, r, -r * 0.5, r * 0.7, -r * 1.5, 0.02], 7,
                (yy: number) => (yy > y ? 33 : 23), 1, 1, 0.22, 0.4, k + 11, true)
      }
      return g
    }
    for (const set of [[-33, -27, 6, 3.2, 18, -40, 10, 2.2], [31, -33, -3, 2.8, -15, -44, 12, 1.8]]) {
      const so = meshObj("Rocks", this.diorama, rockSet(set), 1)
      this.rocks.push(so.getTransform())
    }

    // ---------------- skyline: retro-futuristic art-deco utopia (banner style)
    const NG = 6 // 0..4 by distance from the centre (centre rises first), 5 = hero megatower (last, with a shine)
    const geos: Geo[] = []
    for (let g = 0; g < NG; g++) geos.push(new Geo())
    const tops = this.tops
    const groupOf = (x: number): number => Math.min(NG - 2, Math.floor(Math.abs(x) / 7.5))
    const occ: number[] = [] // x, z, r of placed buildings (fillers avoid them)
    const take = (x: number, z: number, r: number): void => {
      occ.push(x, z, r)
    }
    const free = (x: number, z: number, r: number): boolean => {
      for (let i = 0; i < occ.length; i += 3) {
        const dx = x - occ[i], dz = z - occ[i + 1]
        if (dx * dx + dz * dz < (r + occ[i + 2] + 0.6) * (r + occ[i + 2] + 0.6)) return false
      }
      const ex = x / (IRX * 0.88), ez = z / (IRZ * 0.88)
      return ex * ex + ez * ez < 1 && z < -3.5 && !(Math.abs(x - PX) < 9 && z > -11)
    }
    // vertical gradient: lighter top, lavender base
    const grad = (y0: number, H: number) => (y: number): number => (y - y0 < H * 0.28 ? 28 : 20)
    const contact = (g: Geo, x: number, z: number, r: number): void => {
      g.lathe(x, 0, z, [0, r * 1.22, 0.7, r * 1.02, 0.7, 0.01], 10, () => 29, 1, 1, 0, 0, 0, true) // fake AO skirt
    }
    const tip = (g: Geo, x: number, y: number, z: number, len: number, col: number): void => {
      g.cyl(x, y, z, 0.22, 0, len, 5, col)
      tops.push(x, y + len, z)
    }

    // hero megatower: slender tapered needle, stacked collars, window bands, long antenna (~1.7x the rest)
    const hx = 2, hz = -20
    const hero = geos[NG - 1]
    contact(hero, hx, hz, 3.4)
    hero.lathe(hx, 0, hz, [
      0, 3.4, 5, 3.0, 5, 3.9, 5.8, 3.9, 5.8, 2.8, // base + first collar
      13, 2.4, 13, 3.2, 13.8, 3.2, 13.8, 2.2, // collar 2
      20, 1.85, 20, 2.6, 20.7, 2.6, 20.7, 1.6, // collar 3
      26, 1.2, 26, 1.9, 26.6, 1.9, 26.6, 1.0, // collar 4 (observation ring)
      31.5, 0.45, 31.5, 0.01
    ], 14, grad(0, 31.5))
    const bands = [8.5, 2.74, 16.6, 2.12, 23.5, 1.46] // y, radius just outside the tapered shaft
    for (let i = 0; i < bands.length; i += 2) hero.lathe(hx, bands[i], hz, [0, 0, 0, bands[i + 1], 0.45, bands[i + 1], 0.45, 0], 14, () => 30)
    hero.annulus(hx, 21.6, hz, 3.0, 4.4, 18, 24, 0.2) // halo
    hero.cyl(hx, 31.5, hz, 0.28, 0.05, 7.5, 5, 27) // antenna
    this.heroTip = new vec3(hx, 39.2, hz)
    tops.push(hx, 39, hz)
    take(hx, hz, 4.2)

    // the dream building (front centre): big parabolic arch slab the person stands in front of
    const g0 = geos[0]
    g0.archSlab(0, -6.8, 11, 4.4, 20, 0, 20, 31)
    g0.lathe(0, 0, -6.8, [0, 6.6, 0.6, 6.0, 0.6, 0.01], 12, () => 29, 1, 0.45)
    tip(g0, 0, 20, -6.8, 3.2, 27)
    take(0, -6.8, 5.5)
    // flanking observatory domes of the dream building
    const domeT = (g: Geo, x: number, z: number, r: number, base: number, spire: boolean, slit: boolean): void => {
      contact(g, x, z, r)
      g.lathe(x, 0, z, [0, r, base, r, base, r * 1.08, base + 0.35, r * 1.08, base + 0.35, r * 0.98], 14, () => 28)
      const pr: number[] = []
      for (let i = 0; i <= 5; i++) {
        const th = (i / 5) * Math.PI * 0.5
        pr.push(base + 0.35 + Math.sin(th) * r * 0.98, Math.max(0.01, Math.cos(th) * r * 0.98))
      }
      g.lathe(x, 0, z, pr, 14, () => 20)
      if (slit) {
        // observatory slit on the front of the dome (elevation 0.3 .. 1.0 rad), a hair outside the surface
        const R = r * 0.98 + 0.12, yc = base + 0.35
        g.quad(x - 0.4, yc + R * Math.sin(0.3), z + R * Math.cos(0.3), x + 0.4, yc + R * Math.sin(0.3), z + R * Math.cos(0.3),
               x + 0.3, yc + R * Math.sin(1.0), z + R * Math.cos(1.0), x - 0.3, yc + R * Math.sin(1.0), z + R * Math.cos(1.0), 31, 1)
      }
      if (spire) tip(g, x, base + 0.35 + r * 0.98, z, 2 + r * 0.4, 27)
      take(x, z, r)
    }
    domeT(geos[1], -9.5, -8.2, 2.7, 3.2, true, false)
    domeT(geos[1], 9.5, -8.2, 2.7, 3.2, true, false)

    // secondary needles (different heights)
    const needle = (g: Geo, x: number, z: number, r: number, H: number): void => {
      contact(g, x, z, r)
      g.lathe(x, 0, z, [0, r, H * 0.35, r * 0.82, H * 0.35, r * 1.15, H * 0.38, r * 1.15, H * 0.38, r * 0.72,
                        H * 0.7, r * 0.5, H * 0.7, r * 0.78, H * 0.73, r * 0.78, H * 0.73, r * 0.42, H, 0.01], 12, grad(0, H))
      g.lathe(x, H * 0.52, z, [0, 0, 0, r * 0.68, 0.35, r * 0.68, 0.35, 0], 12, () => 30)
      tip(g, x, H, z, 2.2, 24)
      take(x, z, r * 1.15)
    }
    needle(geos[1], -11, -17, 2.0, 27)
    needle(geos[1], 12.5, -22.5, 1.8, 24)
    needle(geos[2], -19.5, -23, 1.6, 21)

    // signature arch slabs (various widths/heights, leaning toward the centre)
    const arch = (g: Geo, x: number, z: number, w: number, H: number, lean: number): void => {
      g.lathe(x + (H * 0.04) * lean, 0, z, [0, w * 0.62, 0.6, w * 0.55, 0.6, 0.01], 12, () => 29, 1, 0.5)
      g.archSlab(x, z, w, w * 0.42, H, lean, 20, 31)
      tops.push(x + H * lean, H, z)
      take(x, z, w * 0.5)
    }
    arch(geos[0], -5, -15.5, 6, 22.5, 0.05)
    arch(geos[1], 7.5, -14.5, 5, 19, -0.06)
    arch(geos[3], -26, -14.5, 5.2, 15, 0.07)
    arch(geos[2], 21.5, -16, 6, 17, -0.06)
    arch(geos[4], 30.5, -9, 4, 11, -0.08)

    // onion / bulb towers
    const onion = (g: Geo, x: number, z: number, r: number, h: number): void => {
      contact(g, x, z, r)
      g.lathe(x, 0, z, [0, r, h, r * 0.9, h, r * 1.12, h + 0.4 * r, r * 1.7, h + 1.1 * r, r * 1.62, h + 1.7 * r, r * 0.95,
                        h + 2.2 * r, r * 0.28, h + 2.4 * r, 0.01], 12, grad(0, h + 2.4 * r))
      g.lathe(x, h * 0.55, z, [0, 0, 0, r * 0.99, 0.35, r * 0.99, 0.35, 0], 12, () => 30)
      tip(g, x, h + 2.4 * r, z, 2.2, 27)
      take(x, z, r * 1.7)
    }
    onion(geos[2], -16, -10.5, 1.7, 9)
    onion(geos[2], 16.5, -9, 1.5, 7.5)
    onion(geos[3], 26.5, -21, 1.3, 9)

    // tiered ziggurat towers with rounded tiers
    const zig = (g: Geo, x: number, z: number, r: number, H: number): void => {
      contact(g, x, z, r)
      const pr: number[] = [0, r]
      const tiers = 5
      for (let i = 0; i < tiers; i++) {
        const y1 = (H * (i + 1)) / tiers
        const rr = r * (1 - i * 0.17)
        pr.push(y1 - 0.5, rr * 0.97, y1, rr * 0.88, y1, rr * 0.8)
      }
      pr.push(H + 1.4, 0.01)
      g.lathe(x, 0, z, pr, 12, grad(0, H))
      tip(g, x, H + 1.4, z, 1.6, 24)
      take(x, z, r)
    }
    zig(geos[3], 20, -24, 3.0, 14)
    zig(geos[3], -24.5, -6.5, 2.6, 9)

    // big observatory dome (+ small domes)
    domeT(geos[2], -13.5, -24.5, 5.2, 1.6, true, true)
    domeT(geos[4], 32, -16, 2.8, 2.2, false, false)
    domeT(geos[4], -31, -10, 2.4, 1.8, true, false)

    // cylinder towers with floating halo rings
    const halo = (g: Geo, x: number, z: number, r: number, H: number, rings: number): void => {
      contact(g, x, z, r)
      g.lathe(x, 0, z, [0, r, H, r * 0.86, H, r * 1.1, H + 0.5, r * 1.1, H + 0.5, 0.6 * r, H + 1.6, 0.01], 12, grad(0, H))
      for (let i = 0; i < rings; i++) {
        const y = H * (0.42 + i * 0.2)
        g.annulus(x, y, z, r * (1.55 + i * 0.25), r * (1.9 + i * 0.3), 18, 24, 0.18)
      }
      tip(g, x, H + 1.6, z, 1.8, 27)
      take(x, z, r * 1.2)
    }
    halo(geos[0], -3.5, -25.5, 2.1, 19, 3)
    halo(geos[3], 26, -13.5, 1.5, 13, 2)
    halo(geos[2], -21, -16.5, 1.4, 11, 2)

    // sky bridges / arcs linking towers
    g0.bridge(-11 + 1.4, 12.5, -17, -5 - 2.6, 11.5, -15.5, 1.0, 1.2, 20)
    hero.bridge(hx - 2.2, 17.5, hz + 0.8, 12.5 - 1.4, 14.5, -22.5, 1.0, 1.6, 20)
    geos[2].bridge(21.5 - 2.4, 9, -16, 16.5 + 1.4, 7, -9, 0.9, 0.8, 20)

    // fillers: slim towers + low curved (pill) buildings filling the base, irregular spacing
    let seed = 11
    const rnd = (): number => {
      seed = (seed * 16807) % 2147483647
      return (seed - 1) / 2147483646
    }
    for (let tries = 0, placed = 0; tries < 400 && placed < 26; tries++) {
      const x = (rnd() * 2 - 1) * IRX * 0.82
      const z = -3.5 - rnd() * (IRZ * 0.85)
      const back = Math.min(1, -z / 24)
      const centre = 1 - Math.min(1, Math.abs(x) / 36)
      const tall = rnd() < 0.35 * back + 0.15
      const r = tall ? 0.9 + rnd() * 0.9 : 1.6 + rnd() * 1.6
      if (!free(x, z, r)) continue
      const g = geos[groupOf(x)]
      if (tall) {
        const H = (5 + 9 * back * (0.4 + 0.6 * centre)) * (0.75 + 0.5 * rnd())
        contact(g, x, z, r)
        g.lathe(x, 0, z, [0, r, H * 0.8, r * 0.85, H * 0.8, r * 1.05, H * 0.84, r * 1.05, H * 0.84, r * 0.6, H, 0.01], 10, grad(0, H))
        if (rnd() < 0.5) g.lathe(x, H * 0.5, z, [0, 0, 0, r * 0.95, 0.3, r * 0.95, 0.3, 0], 10, () => 30)
        tip(g, x, H, z, 1.2 + rnd() * 1.4, rnd() < 0.5 ? 27 : 24)
      } else {
        // low pill / curved building, elongated along x
        const h = 1.8 + rnd() * 2.6 * (0.5 + back)
        const ax = 1.2 + rnd() * 0.7
        contact(g, x, z, r)
        g.lathe(x, 0, z, [0, r, h * 0.62, r, h * 0.9, r * 0.75, h, r * 0.35, h, 0.01], 12, () => 20, ax, 0.8)
        if (rnd() < 0.45) g.lathe(x, h * 0.35, z, [0, 0, 0, r * 1.01, 0.3, r * 1.01, 0.3, 0], 12, () => 30, ax, 0.8)
      }
      take(x, z, tall ? r * 1.1 : r * 1.4)
      placed++
    }
    // small framing buildings at the island's sides (front)
    domeT(geos[4], -33, 1, 2.1, 1.6, true, false)
    domeT(geos[4], 33.5, 0, 2.3, 1.4, false, false)
    const pill = (g: Geo, x: number, z: number, r: number, h: number, ax: number): void => {
      contact(g, x, z, r)
      g.lathe(x, 0, z, [0, r, h * 0.62, r, h * 0.9, r * 0.75, h, r * 0.35, h, 0.01], 12, () => 20, ax, 0.8)
      g.lathe(x, h * 0.35, z, [0, 0, 0, r * 1.01, 0.3, r * 1.01, 0.3, 0], 12, () => 30, ax, 0.8)
    }
    pill(geos[4], -27, 6, 2.2, 2.6, 1.6)
    pill(geos[4], 28, 5, 2.0, 2.2, 1.8)

    for (let g = 0; g < NG; g++) {
      if (geos[g].v.length === 0) continue
      const tr = meshObj("Skyline" + g, this.diorama, geos[g], 2).getTransform()
      tr.setLocalScale(new vec3(1, 0.01, 1))
      this.groups.push(tr)
      const st = g === NG - 1 ? B_REVEAL + 2.4 : B_REVEAL + 0.7 + g * 0.24
      this.groupStart.push(st)
      if (g === NG - 1) this.heroStart = st
    }

    // violet glow under the island + glowing tip of the spire
    this.underGlow = new Sprite(this.diorama, "UnderGlow", T_GLOW, 1, new vec4(0.62, 0.45, 0.95, 0), 0)
    this.underGlow.so.getTransform().setLocalPosition(new vec3(0, -16, 0))
    this.underGlow.so.getTransform().setLocalScale(new vec3(120, 64, 1))
    this.underGlow.visual.setRenderOrder(0)
    this.tipGlow = new Sprite(this.diorama, "TipGlow", T_GLOW, 1, new vec4(0.95, 0.6, 1.0, 0), 0)
    this.tipGlow.so.getTransform().setLocalPosition(new vec3(0, -46, 2))
    this.tipGlow.so.getTransform().setLocalScale(new vec3(16, 16, 1))
    this.tipGlow.visual.setRenderOrder(0)

    // --- person (capsule + sphere head), local +z is "face"
    const pg = new Geo()
    pg.cyl(0, 0, 0, 1.0, 0.9, 1.8, 6, 6) // legs
    pg.cyl(0, 1.8, 0, 1.6, 1.15, 3.6, 8, 10) // coat
    pg.sphere(0, 5.4, 0, 1.15, 10, 3, 8, 0.6) // shoulders
    pg.sphere(0, 6.9, 0, 1.25, 11, 4, 8) // head
    pg.box(-0.5, 6.4, 0.9, 0.5, 6.8, 1.25, 10) // scarf tip
    this.person = meshObj("Person", this.diorama, pg, 3).getTransform()

    // --- flower park pieces (each its own object for the staggered grow)
    const addGrow = (name: string, g: Geo, x: number, z: number, start: number): void => {
      const so = meshObj(name, this.diorama, g, 3)
      const tr = so.getTransform()
      tr.setLocalPosition(new vec3(x, 0, z))
      tr.setLocalScale(new vec3(0.01, 0.01, 0.01))
      so.enabled = false
      this.grow.push({so: so, t: tr, start: start, x: x, z: z})
    }
    const lawn = new Geo()
    lawn.disc(0, 0.9, 0, 15.5, 20, 13, 1)
    lawn.disc(0, 1.0, 0, 3.6, 12, 19, 0) // path circle around the person
    for (let k = 0; k < 4; k++) {
      const a = k * Math.PI * 0.5 + Math.PI * 0.25
      lawn.quad(Math.sin(a - 0.12) * 3.4, 1.0, Math.cos(a - 0.12) * 3.4, Math.sin(a + 0.12) * 3.4, 1.0, Math.cos(a + 0.12) * 3.4,
                Math.sin(a + 0.08) * 15, 1.0, Math.cos(a + 0.08) * 15, Math.sin(a - 0.08) * 15, 1.0, Math.cos(a - 0.08) * 15, 19, 0)
    }
    addGrow("Lawn", lawn, PX, PZ, 0)
    const tree = (round: boolean): Geo => {
      const g = new Geo()
      g.cyl(0, 0.9, 0, 0.7, 0.5, 5, 6, 14)
      if (round) {
        g.sphere(0, 8.5, 0, 3.6, 12, 4, 8)
        g.sphere(1.6, 7.0, 1.2, 2.4, 13, 3, 7)
      } else {
        g.cyl(0, 4.5, 0, 3.8, 0, 6, 8, 13)
        g.cyl(0, 7.5, 0, 2.9, 0, 5, 8, 12)
      }
      return g
    }
    addGrow("Tree1", tree(true), PX - 11.5, PZ - 4, 0.25)
    addGrow("Tree2", tree(false), PX + 11.5, PZ - 4.5, 0.4)
    addGrow("Tree3", tree(false), PX - 10, PZ + 9, 0.55)
    addGrow("Tree4", tree(true), PX + 10.5, PZ + 8.5, 0.7)
    const bushes = (seed: number): Geo => {
      const g = new Geo()
      for (let k = 0; k < 3; k++) g.sphere(k * 2.2 - 2.2, 1.9, Math.sin(k + seed) * 0.8, 1.7 + 0.3 * Math.sin(seed + k * 2), k % 2 ? 12 : 13, 3, 7)
      return g
    }
    addGrow("Bush1", bushes(1), PX - 6, PZ - 10, 0.5)
    addGrow("Bush2", bushes(2), PX + 6, PZ - 10, 0.6)
    addGrow("Bush3", bushes(3), PX - 13.5, PZ + 2.5, 0.75)
    addGrow("Bush4", bushes(4), PX + 13.5, PZ + 2, 0.85)
    const flowers = (seed: number): Geo => {
      const g = new Geo()
      for (let k = 0; k < 9; k++) {
        const a = k * 2.4 + seed
        const r = 0.8 + (k % 3) * 1.1
        const fx = Math.sin(a) * r
        const fz = Math.cos(a) * r
        g.cyl(fx, 0.9, fz, 0.12, 0.12, 1.6, 3, 13, false)
        g.sphere(fx, 2.7, fz, 0.6, (k + seed) % 2 ? 15 : 16, 2, 5)
      }
      return g
    }
    addGrow("Flowers1", flowers(0), PX - 6.5, PZ + 3.5, 0.35)
    addGrow("Flowers2", flowers(1), PX + 6.5, PZ + 3.5, 0.45)
    addGrow("Flowers3", flowers(2), PX - 4, PZ + 12, 0.65)
    addGrow("Flowers4", flowers(3), PX + 4, PZ + 12.5, 0.8)
    const fountain = new Geo()
    fountain.cyl(0, 0.9, 0, 3.2, 3.2, 1.3, 10, 18)
    fountain.disc(0, 2.25, 0, 2.7, 10, 17, 0)
    fountain.cyl(0, 2.2, 0, 0.5, 0.4, 2.2, 6, 18)
    fountain.sphere(0, 4.6, 0, 0.9, 17, 3, 6)
    addGrow("Fountain", fountain, PX + 6.8, PZ - 4.5, 0.95)

    // --- portal ring on the ground around the person
    const ringTex = T_RING
    const glowTex = T_GLOW
    const starTex = T_STAR
    this.portalGlow = new Sprite(this.diorama, "PortalGlow", glowTex, 1, new vec4(0.75, 0.55, 1, 0), 0)
    this.portalGlow.so.getTransform().setLocalPosition(new vec3(PX, 1.3, PZ))
    this.portalGlow.so.getTransform().setLocalRotation(quat.fromEulerAngles(-Math.PI * 0.5, 0, 0))
    this.portalGlow.visual.setRenderOrder(20)
    this.portal = new Sprite(this.diorama, "PortalRing", ringTex, 1, new vec4(1, 1, 1, 0), 0)
    this.portal.so.getTransform().setLocalPosition(new vec3(PX, 1.5, PZ))
    this.portal.visual.setRenderOrder(21)

    // thought bubble above the person
    this.bubble = sObj("Bubble", this.diorama)
    this.bubble.getTransform().setLocalPosition(new vec3(PX, 17, PZ + 2))
    this.bubbleBg = new Sprite(this.bubble, "BubbleBg", glowTex, 1, new vec4(0.12, 0.12, 0.3, 0), 0)
    this.bubbleBg.so.getTransform().setLocalScale(new vec3(66, 22, 1))
    this.bubbleBg.visual.setRenderOrder(30)
    this.bubbleText = makeText(this.bubble, "BubbleText", 64, new vec4(0.97, 0.92, 0.85, 1), Rect.create(-30, 30, -6, 6), 0.3)
    this.bubbleText.text = "“I dream of a flower park\nin front of this building”"
    this.bubbleText.depthTest = false
    this.bubbleText.setRenderOrder(31)
    this.bubble.enabled = false

    // --- title + clouds + star
    const titleSo = sObj("Title", this.root)
    this.titleT = titleSo.getTransform()
    // banner-style title image (Futura, cream + violet glow): Text at this size did not render
    this.title = new Sprite(titleSo, "TitleImg", T_TITLE, 1, new vec4(1, 1, 1, 0), 0.5)
    this.title.so.getTransform().setLocalScale(new vec3(56, 17.5, 1))
    this.title.visual.setRenderOrder(41)
    this.subtitle = makeText(titleSo, "Subtitle", 60, new vec4(0.86, 0.78, 0.98, 1), Rect.create(-40, 40, -4, 4), 0.5)
    this.subtitle.text = "Remixing Reality"
    this.subtitle.depthTest = false
    this.subtitle.setRenderOrder(41)
    this.subtitle.getSceneObject().getTransform().setLocalPosition(new vec3(0, -12, 0.5))
    this.star = new Sprite(titleSo, "Star", starTex, 7, new vec4(1, 1, 1, 0), 0.8)
    this.star.so.getTransform().setLocalPosition(new vec3(33, 8, 0.8))
    this.star.visual.setRenderOrder(42)
    const cloudTex = [T_C1, T_C2, T_C3]
    // x, y, z, size  (around the title, some in front, some behind)
    this.cloudBase = [
      -34, 12, 14, 34,
      30, 11, 12, 38,
      -18, 30, 10, 30,
      22, 32, 11, 28,
      -42, 24, 20, 24,
      40, 24, 21, 26,
      -12, 6, 24, 26,
      14, 7, 25, 24
    ]
    for (let k = 0; k < N_CLOUD; k++) {
      const c = new Sprite(this.root, "Cloud" + k, cloudTex[k % 3], 1, new vec4(1, 1, 1, 0), 0)
      c.visual.setRenderOrder(this.cloudBase[k * 4 + 2] > 18 ? 43 : 39)
      this.clouds.push(c)
    }

    // x, y, z, size: wisps below / beside the island (stay after the title clouds blow away)
    this.wispBase = [-42, -14, 24, 34, 42, -16, 26, 38, -16, -34, 30, 30, 18, -24, -24, 50]
    for (let k = 0; k < N_WISP; k++) {
      const w = new Sprite(this.root, "Wisp" + k, cloudTex[(k + 1) % 3], 1, new vec4(1, 1, 1, 0), 0)
      w.visual.setRenderOrder(this.wispBase[k * 4 + 2] > 0 ? 39 : 0)
      w.so.enabled = false
      this.wisps.push(w)
    }

    // --- outro: dream glow + texts
    this.glow = new Sprite(this.root, "DreamGlow", glowTex, 1, new vec4(0.66, 0.55, 0.85, 0), 0)
    this.glow.so.getTransform().setLocalPosition(new vec3(0, 18, 0))
    this.glow.visual.setRenderOrder(25)
    this.glow.so.enabled = false
    const txtSo = sObj("TurnTexts", this.root)
    txtSo.getTransform().setLocalPosition(new vec3(0, 30, 16))
    this.turnText = makeText(txtSo, "Turn", 110, new vec4(0.97, 0.92, 0.85, 1), Rect.create(-45, 45, -5, 6), 0.3)
    this.turnText.text = "Now it's your turn"
    this.turnText.depthTest = false
    this.turnText.setRenderOrder(45)
    this.sayText = makeText(txtSo, "Say", 64, new vec4(0.9, 0.84, 1, 1), Rect.create(-50, 50, -10, 5), 0.3)
    this.sayText.text = "Say “I dream of …” and describe your change,\nthen look up for the photo"
    this.sayText.depthTest = false
    this.sayText.setRenderOrder(45)
    this.sayText.getSceneObject().getTransform().setLocalPosition(new vec3(0, -10, 0.3))
    this.hint = makeText(this.root, "SkipHint", 48, new vec4(0.9, 0.85, 1, 1), Rect.create(-35, 35, -2.5, 2.5), 0)
    this.hint.text = "say “skip” to skip"
    this.hint.depthTest = false
    this.hint.setRenderOrder(45)
    this.hint.getSceneObject().getTransform().setLocalPosition(new vec3(0, -4, 36))
    this.setTextAlpha(this.turnText, 0)
    this.setTextAlpha(this.sayText, 0)
    this.setTextAlpha(this.hint, 0)

    // --- sparkle pool
    for (let k = 0; k < N_SPARK; k++) {
      const s = new Sprite(this.root, "Spark" + k, starTex, 2, k % 3 === 0 ? new vec4(1, 0.8, 0.95, 1) : new vec4(0.85, 0.78, 1, 1), 0)
      s.visual.setRenderOrder(44)
      s.so.enabled = false
      this.sp.push(s)
      this.spT0.push(-100)
      this.spLife.push(1)
      this.spX.push(0)
      this.spY.push(0)
      this.spZ.push(0)
      this.spVy.push(0)
      this.spSize.push(2)
    }
    this.spNext = 0
    this.emitAcc = 0
    this.lastT = 0
  }
}
