// Dream Labs animated 3D intro (self-contained).
//   const intro = new DreamIntro(parentSceneObject)
//   intro.play(camTransform, () => { ...start live mode... })
//   every frame: intro.update();   say "skip": intro.skip()
// Story (beats from scripts/gen-intro-voice.sh, ElevenLabs with-timestamps):
//   title in pastel clouds -> clouds blow away, a floating dream-island city rises -> person walks in ->
//   "I dream of a flower park..." -> purple portal ring -> flower park grows -> dream fade ->
//   "Now it's your turn" + instruction -> onDone.
// Perf: one palette texture + one material for all meshes, ~24 mesh draw calls (city: island + 6 skyline groups),
// ~9k tris, 12 clouds/wisps batched into 3 draw calls (one mesh per texture), 18 sparkles in 1 GPU-faced mesh (was 12 + 18
// sprite draws). Everything destroyed on done.

import {WPStyle} from "./WPStyle"
import {Sprite, makeText} from "./WPSpriteKit"
import {SpriteBatch} from "./WPSpriteBatch"
import {CpuGlints} from "./WPGpuParticles"

// requireAsset needs literal paths (compile-time bundling) - never pass a variable
const T_RING: Texture = requireAsset("../Intro/intro_portal_ring.png") as Texture
const T_GLOW: Texture = requireAsset("../Intro/intro_glow.png") as Texture
const T_STAR: Texture = requireAsset("../Intro/intro_star.png") as Texture
const T_C1: Texture = requireAsset("../Intro/intro_cloud1.png") as Texture
const T_C2: Texture = requireAsset("../Intro/intro_cloud2.png") as Texture
const T_C3: Texture = requireAsset("../Intro/intro_cloud3.png") as Texture
const T_TITLE: Texture = requireAsset("../Intro/intro_title.png") as Texture
const T_VOICE: AudioTrackAsset = requireAsset("../Intro/intro_voice.mp3") as AudioTrackAsset

// ---- voice beats (seconds into intro_voice.wav, 14.7 s) - night polish 12-11: 3 sentences, one call to action.
// The voice is cut from the long ElevenLabs take by tools/gen_audio.py (long take: tools/audio_src/).
// Between the two voice parts the diorama demo plays silently (walk -> "I dream of a flower park" bubble -> park).
const B_REVEAL = 1.94 // "Here, you can remix the reality around you."
const B_WALK = 4.4 // (silent demo starts)
const B_EXAMPLE = 5.4 // speech bubble: "I dream of a flower park..."
const B_PORTAL = 6.6
const B_PARK = 7.6
const B_SWIPE = 999 // swipe / leave / visit demos dropped from the short intro
const B_LEAVE = 999
const B_VISIT = 999
const B_TURN = 9.2
const B_SAY = 9.65 // "Say: I dream of, and tell me how you would change this place."
const B_END = 14.41
const END_HOLD = 0.9 // keep the instruction a moment after the voice ends
const SKIP_FADE = 0.5

const DIST_CM = 165 // diorama distance in front of the user
const DROP_CM = 37 // island top below eye level (Nigel 12-11: intro was too high -> lowered 22 cm, whole diorama incl. title)
const TILT = 0.14 // rad: island tipped toward the viewer so the plaza reads
const IRX = 46 // island radius (x), cm
const IRZ = 30 // island radius (depth), cm
const PX = 0 // plaza spot: person, portal, flower park
const PZ = 13
const RING_S = 10.5 // portal sprite size: ring radius ~4.65 cm, about the park's sandy path circle (dream stays big)
const RING_R = 4.65
const OX = 28 // "someone else's" circle on the right of the plaza lane
const OZ = 13.5
// swipe demo: flower park -> winter garden -> pond with bridge -> back to the flower park
const SW1 = B_SWIPE + 0.35
const SW2 = B_SWIPE + 1.55
const SW3 = B_SWIPE + 2.75
const SW_T = 0.55 // morph time
const SWS = [SW1, SW2, SW3]
// visit demo: walk out of the own circle, along the lane, into the other circle
const OUT_T0 = B_LEAVE + 0.2
const OUT_T1 = B_LEAVE + 1.6 // own circle left (x ~ +9)
const VIS_T0 = B_VISIT + 0.1
const VIS_T1 = B_VISIT + 2.6 // arrives in the other circle

// ---- palette: column = colour * 4 + shade (shade 0 = lit top .. 3 = darkest side)
const PAL: number[][] = [
  [0xd9, 0x6a, 0x4a], // 0 wall peach
  [0xf2, 0xc4, 0x4f], // 1 wall pink
  [0xf4, 0xe6, 0xc8], // 2 wall cream
  [0x3f, 0x7f, 0xc8], // 3 wall lavender
  [0x7d, 0xb8, 0x8a], // 4 wall mint
  [0x8e, 0x6c, 0xc8], // 5 trim violet
  [0x2a, 0x3a, 0x6a], // 6 window navy
  [0xff, 0xd8, 0x5a], // 7 window glow
  [0x8a, 0x8f, 0x9c], // 8 street cobble
  [0xd2, 0xcc, 0xc2], // 9 sidewalk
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
  [0xae, 0x94, 0xdc], // 33 underside rock lavender
  [0xf6, 0xf0, 0xfa], // 34 Atomium silver (pink sheen)
  [0xb8, 0xe2, 0xd6], // 35 Koekelberg copper-mint dome
  [0xf7, 0xeb, 0xd8] // 36 mannequin cream-white (gentle lavender shading)
]
// explicit 4 shades (lit top, front, side, back) for the banner look: cream lit, lavender shadows
const CUSTOM: {[c: number]: number[][]} = {
  20: [[0xf7, 0xd9, 0x8f], [0xee, 0xc8, 0x78], [0xd2, 0xa9, 0x66], [0xb0, 0x8a, 0x58]],
  21: [[0x6f, 0x82, 0xb0], [0x5a, 0x6c, 0x9c], [0x48, 0x58, 0x86], [0x3a, 0x48, 0x70]],
  22: [[0x8c, 0x98, 0xb4], [0x78, 0x84, 0xa2], [0x64, 0x70, 0x90], [0x52, 0x5e, 0x7e]],
  23: [[0x56, 0x62, 0x86], [0x46, 0x52, 0x74], [0x38, 0x44, 0x64], [0x2c, 0x36, 0x54]],
  24: [[0xff, 0xec, 0xf6], [0xff, 0xe3, 0xf1], [0xff, 0xdd, 0xee], [0xff, 0xd6, 0xea]],
  25: [[0x3a, 0x4a, 0x7a], [0x34, 0x42, 0x6e], [0x2e, 0x3a, 0x62], [0x28, 0x32, 0x56]],
  26: [[0xe6, 0xe1, 0xd8], [0xd8, 0xd2, 0xc8], [0xc4, 0xbe, 0xb6], [0xb0, 0xa9, 0xa2]],
  27: [[0xff, 0xd8, 0x4a], [0xf5, 0xc8, 0x3a], [0xdc, 0xae, 0x30], [0xc0, 0x96, 0x28]],
  28: [[0xe4, 0xe2, 0xdc], [0xd2, 0xd0, 0xca], [0xb8, 0xb6, 0xb2], [0x9c, 0x9a, 0x98]],
  29: [[0xa6, 0xae, 0xbe], [0x96, 0x9e, 0xb0], [0x86, 0x8e, 0xa2], [0x76, 0x7e, 0x94]],
  30: [[0xff, 0xe8, 0xc0], [0xff, 0xdf, 0xb0], [0xff, 0xd4, 0xa6], [0xf6, 0xc8, 0x9c]],
  31: [[0x2e, 0x3a, 0x64], [0x28, 0x34, 0x5a], [0x22, 0x2e, 0x50], [0x1e, 0x28, 0x46]],
  32: [[0x34, 0x3e, 0x60], [0x2a, 0x34, 0x52], [0x22, 0x2a, 0x46], [0x1a, 0x22, 0x3a]],
  33: [[0xb8, 0xc0, 0xd0], [0xa0, 0xaa, 0xbe], [0x88, 0x94, 0xaa], [0x70, 0x7c, 0x96]],
  34: [[0xf4, 0xf6, 0xfa], [0xdc, 0xe2, 0xec], [0xb8, 0xc2, 0xd4], [0x96, 0xa2, 0xb8]],
  35: [[0x8e, 0xd0, 0xb8], [0x6e, 0xb8, 0xa0], [0x58, 0x9e, 0x8a], [0x46, 0x84, 0x74]],
  36: [[0xfb, 0xf4, 0xea], [0xf3, 0xe8, 0xe4], [0xe4, 0xd8, 0xec], [0xcf, 0xc2, 0xe8]]
}
const SHADE = [1.0, 0.92, 0.82, 0.72] // ligne claire: flat colour, gentle shade steps
const PAL_W = PAL.length * 4

// ---- easing
function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x
}
// gentle overshoot (c1 1.4 instead of the classic 1.70158): juicy but calm
function easeOutBack(x: number, c1: number = 1.4): number {
  const c3 = c1 + 1
  x = clamp01(x)
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2)
}
function easeOutCubic(x: number): number {
  x = clamp01(x)
  return 1 - Math.pow(1 - x, 3)
}
// text transition tuning (see textVis)
const TXT_RISE = 2.5 // cm the text rises while fading in
const TXT_DRIFT = 1.8 // cm it drifts up while dissolving out
const T_IN = 0.5 // fade-in seconds
const T_OUT = 0.45 // dissolve-out seconds
// Text slots (index into DreamIntro.texts)
const TX_SUB = 0
const TX_BUBBLE = 1
const TX_IDX = 2
const TX_NAME = 3
const TX_TURN = 4
const TX_SAY = 5
const TX_HINT = 6
function easeInOut(x: number): number {
  x = clamp01(x)
  return x * x * (3 - 2 * x)
}
/** 0 -> 1 between a and b. */
function ramp(t: number, a: number, b: number): number {
  return clamp01((t - a) / (b - a))
}

// ---- tiny geometry builder (position3, normal3, uv2); uv.x selects palette colour+shade
// classic (pastel) palette, kept for the debug Style switch (packed into texture1)
const PAL_OLD: number[][] = [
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
  [0xae, 0x94, 0xdc], // 33 underside rock lavender
  [0xf6, 0xf0, 0xfa], // 34 Atomium silver (pink sheen)
  [0xb8, 0xe2, 0xd6], // 35 Koekelberg copper-mint dome
  [0xf7, 0xeb, 0xd8] // 36 mannequin cream-white (gentle lavender shading)
]
// explicit 4 shades (lit top, front, side, back) for the banner look: cream lit, lavender shadows
const CUSTOM_OLD: {[c: number]: number[][]} = {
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
  33: [[0xc6, 0xb0, 0xec], [0xb0, 0x96, 0xde], [0x98, 0x7e, 0xce], [0x82, 0x68, 0xbe]],
  34: [[0xff, 0xf2, 0xfa], [0xf2, 0xe6, 0xf6], [0xd2, 0xc0, 0xee], [0xae, 0x98, 0xdc]],
  35: [[0xcc, 0xf0, 0xe4], [0xaa, 0xdc, 0xd2], [0x8e, 0xc0, 0xc6], [0x76, 0xa2, 0xb6]],
  36: [[0xfb, 0xf4, 0xea], [0xf3, 0xe8, 0xe4], [0xe4, 0xd8, 0xec], [0xcf, 0xc2, 0xe8]]
}
const SHADE_OLD = [1.0, 0.88, 0.74, 0.6]
// colour lookup (palette colour * 4 + shade -> rgb 0..1), shared by every Geo
const COLF: number[] = []
for (let c = 0; c < PAL.length; c++) {
  for (let s = 0; s < 4; s++) {
    const cu = CUSTOM[c]
    for (let k = 0; k < 3; k++) COLF.push((cu ? cu[s][k] : Math.round(PAL[c][k] * SHADE[s])) / 255)
  }
}
// classic colour packed in 2 floats: x = r * 256 + g, y = b (all 0..255)
const COLC: number[] = []
for (let c = 0; c < PAL_OLD.length; c++) {
  for (let s = 0; s < 4; s++) {
    const cu = CUSTOM_OLD[c]
    const r = cu ? cu[s][0] : Math.round(PAL_OLD[c][0] * SHADE_OLD[s])
    const g = cu ? cu[s][1] : Math.round(PAL_OLD[c][1] * SHADE_OLD[s])
    const b = cu ? cu[s][2] : Math.round(PAL_OLD[c][2] * SHADE_OLD[s])
    COLC.push(r * 256 + g, b)
  }
}
// vertices: position3, normal3, uv2 (edge coords for the comic ink lines, see WP_Comic.graphShader), uv2 (classic colour, packed), colour4 (comic)
// qm/tm = edge mode for quads/triangles: 0 box edges, 2 all tri edges, 4 fan outer edge (centre first),
// 6 horizontal edges only (round things), 8 no lines
class Geo {
  v: number[] = []
  i: number[] = []
  qm = 0
  tm = 4

  private pv(x: number, y: number, z: number, eu: number, ev: number, ci: number): void {
    const cc = (ci / 3) * 2
    this.v.push(x, y, z, 0, 1, 0, eu, ev, COLC[cc], COLC[cc + 1], COLF[ci], COLF[ci + 1], COLF[ci + 2], 1)
  }

  quad(ax: number, ay: number, az: number, bx: number, by: number, bz: number,
       cx: number, cy: number, cz: number, dx: number, dy: number, dz: number, col: number, shade: number): void {
    const n = this.v.length / 14
    const ci = (col * 4 + shade) * 3
    const m = this.qm
    if (m === 0) {
      this.pv(ax, ay, az, 0, 0, ci); this.pv(bx, by, bz, 1, 0, ci); this.pv(cx, cy, cz, 1, 1, ci); this.pv(dx, dy, dz, 0, 1, ci)
    } else {
      const e = m + 0.5
      this.pv(ax, ay, az, e, 0, ci); this.pv(bx, by, bz, e, 0, ci); this.pv(cx, cy, cz, e, 1, ci); this.pv(dx, dy, dz, e, 1, ci)
    }
    this.i.push(n, n + 1, n + 2, n, n + 2, n + 3)
  }

  tri(ax: number, ay: number, az: number, bx: number, by: number, bz: number,
      cx: number, cy: number, cz: number, col: number, shade: number): void {
    const n = this.v.length / 14
    const ci = (col * 4 + shade) * 3
    const m = this.tm
    if (m === 2) {
      this.pv(ax, ay, az, 3, 0, ci); this.pv(bx, by, bz, 2, 1, ci); this.pv(cx, cy, cz, 2, 0, ci)
    } else if (m === 4) {
      this.pv(ax, ay, az, 5, 0, ci); this.pv(bx, by, bz, 4, 0, ci); this.pv(cx, cy, cz, 4, 0, ci)
    } else {
      this.pv(ax, ay, az, 8.5, 0, ci); this.pv(bx, by, bz, 8.5, 0, ci); this.pv(cx, cy, cz, 8.5, 0, ci)
    }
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
    const qm0 = this.qm
    this.qm = 6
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
    this.qm = qm0
  }

  /** Low-poly sphere (flat shaded by facet normal). */
  sphere(cx: number, cy: number, cz: number, r: number, col: number, lat: number = 5, lon: number = 8, sy: number = 1): void {
    const qm0 = this.qm
    this.qm = 6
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
    this.qm = qm0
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
    const qm0 = this.qm
    this.qm = 6
    for (let k = 0; k < seg; k++) {
      const a0 = (k / seg) * Math.PI * 2
      const a1 = ((k + 1) / seg) * Math.PI * 2
      const am = (a0 + a1) * 0.5
      const s0 = Math.sin(a0), c0 = Math.cos(a0), s1 = Math.sin(a1), c1 = Math.cos(a1)
      const sh = shade >= 0 ? shade : this.sideShade(Math.sin(am), Math.cos(am))
      this.quad(cx + s0 * r0, y0, cz + c0 * r0 * sz, cx + s1 * r0, y0, cz + c1 * r0 * sz,
                cx + s1 * r1, y1, cz + c1 * r1 * sz, cx + s0 * r1, y1, cz + c0 * r1 * sz, col, sh)
    }
    this.qm = qm0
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
    const qm0 = this.qm
    this.qm = 6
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
    this.qm = qm0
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
    const qm0 = this.qm
    this.qm = 6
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
    this.qm = qm0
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
      {name: "texture0", components: 2},
      {name: "texture1", components: 2},
      {name: "color", components: 4}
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

const GLINT_MAT: Material = requireAsset("../WorldPatch/Materials/WP_Particles.mat") as Material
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
  private cbatch: SpriteBatch[] = [] // one batch (= 1 draw call) per cloud texture; holds clouds + wisps
  private cBat: number[] = []
  private cSlot: number[] = []
  private wBat: number[] = []
  private wSlot: number[] = []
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
  private pBody: Transform // white cartoon mannequin: torso (pivot at the hips), head (neck), upper/lower limbs
  private pHead: Transform
  private pArmL: Transform
  private pArmR: Transform
  private pForeL: Transform
  private pForeR: Transform
  private pLegL: Transform
  private pLegR: Transform
  private pShinL: Transform
  private pShinR: Transform
  private handX = 3 // swipe hand offset (for the raised arm)
  private meshMat: Material
  private meshColor = new vec4(1, 1, 1, 1)
  private audio: AudioComponent = null

  private glints: CpuGlints = null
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
  // swipe + visit demo
  private parkMat: Material
  private parkColor = new vec4(1, 1, 1, 1)
  private parkDW = true
  private otherMat: Material
  private otherColor = new vec4(1, 1, 1, 0)
  private otherDW = false
  private designs: Transform[] = [] // 0 flower park (grow items), 1 winter garden, 2 pond with bridge
  private other: Transform // "someone else's" dream (beach)
  private ring2: Sprite
  private idxText: Text
  private idxShown = -1
  private nameText: Text
  private nameBg: Sprite
  private cityA = 0
  private px = -36 // person position on the island (diorama coords)
  private pz = PZ
  private ownVis = 1 // own dream visibility (person inside the own ring)
  private otherVis = 0

  // sparkle pool (parallel arrays, no allocations at runtime)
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
  private texts: Text[] = [] // transition-managed texts (TX_* slots) with cached base local transform
  private textT: Transform[] = []
  private textBP: number[] = [] // base local position x, y, z per text
  private textBS: number[] = [] // base local scale x, y, z per text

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
    this.animSwipeVisit(t, master, dt)
    this.animOutro(t, master, dt)
    this.animSparks(t, master)
    for (let b = 0; b < this.cbatch.length; b++) this.cbatch[b].commit()
    this.glints.commit()
  }

  // ------------------------------------------------------------------ timeline pieces
  private animTitle(t: number, m: number): void {
    // title pops at 0.15 s, floats up + fades after the clouds blow away
    const pop = easeOutBack(ramp(t, 0.15, 1.0))
    const out = easeInOut(ramp(t, B_REVEAL + 1.4, B_REVEAL + 3.1))
    const a = clamp01(pop) * (1 - out) * m
    this.tmpS.x = pop
    this.tmpS.y = pop
    this.tmpS.z = 1
    this.titleT.setLocalScale(this.tmpS)
    this.tmp.x = 0
    this.tmp.y = 17 + out * 8 + Math.sin(t * 1.6 + 0.7) * 0.9 // soft float, ~3.9 s period
    this.tmp.z = 18
    this.titleT.setLocalPosition(this.tmp)
    this.title.setAlpha(a)
    this.textVis(TX_SUB, ramp(t, 0.6, 0.6 + T_IN), ramp(t, B_REVEAL + 1.4, B_REVEAL + 1.4 + T_OUT), m)
    // star twinkle beside the title
    const tw = 0.75 + 0.25 * Math.sin(t * 6)
    this.star.setAlpha(a * tw)
    const st = this.star.so.getTransform()
    this.tmpS.x = 7 * (0.85 + 0.15 * tw) * pop
    this.tmpS.y = this.tmpS.x
    st.setLocalScale(this.tmpS)
    // clouds: puff in around the title, then the wind blows them sideways
    for (let k = 0; k < N_CLOUD; k++) {
      const cb = this.cbatch[this.cBat[k]]
      const bx = this.cloudBase[k * 4], by = this.cloudBase[k * 4 + 1], bz = this.cloudBase[k * 4 + 2], sz = this.cloudBase[k * 4 + 3]
      const pin = easeOutBack(ramp(t, 0.05 * k, 0.05 * k + 0.85))
      const w = ramp(t, B_REVEAL + 0.04 * k, B_REVEAL + 1.85 + 0.04 * k)
      const dir = bx >= 0 ? 1 : -1
      this.tmp.x = bx + dir * w * w * 70 + Math.sin(t * 0.68 + k) * 1.2
      this.tmp.y = by + w * 6 + Math.cos(t * 1.7 + k * 1.7) * 0.9 // soft bob, ~3.7 s period
      this.tmp.z = bz
      if (w >= 1) {
        cb.hide(this.cSlot[k])
        continue
      }
      // fade = shrink (the batch shares one alpha)
      const cs = sz * Math.max(0.01, pin) * (1 + w * 0.3) * (1 - w * w)
      cb.set(this.cSlot[k], this.tmp.x, this.tmp.y, this.tmp.z, cs, cs * 0.625)
    }
    for (let b = 0; b < this.cbatch.length; b++) this.cbatch[b].setAlpha(0.9 * m)
  }

  private animCity(t: number, m: number, dt: number): void {
    // the island rises out of the clouds, then hovers (bob + slow drift); dream fade lifts and dissolves it
    const rise = easeOutBack(ramp(t, B_REVEAL - 0.2, B_REVEAL + 2.1), 1.3) // soft overshoot = a little bounce on arrival
    const dfade = easeInOut(ramp(t, B_TURN, B_TURN + 1.85))
    const hover = ramp(t, B_REVEAL + 1.2, B_REVEAL + 3.3)
    const bob = Math.sin(t * 1.6) * 1.1 * hover // ~3.9 s period
    this.tmp.x = Math.sin(t * 0.2) * 1.2 * hover
    this.tmp.y = -30 * (1 - rise) + bob + dfade * 10
    this.tmp.z = 0
    this.dioT.setLocalPosition(this.tmp)
    this.tmpS.x = 1 - dfade * 0.08
    this.tmpS.y = 1 + dfade * 0.35
    this.tmpS.z = 1 - dfade * 0.08
    this.dioT.setLocalScale(this.tmpS)
    // skyline groups pop up from the island surface, centre first (gentle overshoot + slight squash on the overshoot)
    for (let g = 0; g < this.groups.length; g++) {
      const st = this.groupStart[g]
      const p = easeOutBack(ramp(t, st, st + 0.9))
      const sq = p > 1 ? 1 - 0.3 * (p - 1) : 1
      this.tmpS.x = sq
      this.tmpS.y = Math.max(0.01, p)
      this.tmpS.z = sq
      this.groups[g].setLocalScale(this.tmpS)
    }
    const a = clamp01(ramp(t, B_REVEAL - 0.1, B_REVEAL + 0.6)) * (1 - dfade) * m
    this.meshColor.x = 1
    this.meshColor.y = 1
    this.meshColor.z = 1
    this.meshColor.w = a
    this.meshMat.mainPass.show = this.meshColor
    const lv = WPStyle.comic ? 1 : 0 // debug Style switch: comic ink lines vs classic pastel
    this.meshMat.mainPass.live = lv
    this.parkMat.mainPass.live = lv
    this.otherMat.mainPass.live = lv
    this.cityA = a
    this.diorama.enabled = a > 0.003
    this.underGlow.setAlpha(a * (0.3 + 0.06 * Math.sin(t * 1.45)))
    this.tipGlow.setAlpha(a * (0.55 + 0.25 * Math.sin(t * 1.8)))
    // floating rock fragments: two sets bob in counter-phase under the island
    for (let k = 0; k < this.rocks.length; k++) {
      const ph = k === 0 ? 0 : Math.PI
      this.tmp.x = Math.sin(t * 0.26 + ph) * 1.2
      this.tmp.y = Math.sin(t * 1.9 + ph) * 1.1 - 6 * (1 - rise) // ~3.3 s period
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
      const wb = this.cbatch[this.wBat[k]]
      const bx = this.wispBase[k * 4], by = this.wispBase[k * 4 + 1], bz = this.wispBase[k * 4 + 2], sz = this.wispBase[k * 4 + 3]
      const win = easeInOut(ramp(t, B_REVEAL + 0.4 + k * 0.17, B_REVEAL + 2.05 + k * 0.17))
      this.tmp.x = bx + Math.sin(t * 0.145 + k * 1.9) * 4
      this.tmp.y = by - 10 * (1 - win) + Math.sin(t * 1.75 + k * 1.7) * 0.9 + dfade * 8 // ~3.6 s bob
      this.tmp.z = bz
      const wa = win * (1 - dfade) // fade = shrink (batch alpha is shared with the clouds)
      if (wa * m <= 0.003) wb.hide(this.wSlot[k])
      else {
        const ws = sz * (1 + 0.05 * Math.sin(t * 0.34 + k)) * (0.35 + 0.65 * wa)
        wb.set(this.wSlot[k], this.tmp.x, this.tmp.y, this.tmp.z, ws, ws * 0.5)
      }
    }
    // gentle sparkles around the spire tips while the city is up
    if (a > 0.5 && t > B_REVEAL + 1.5 && t < B_TURN && this.skipT0 < 0 && this.tops.length > 0) {
      this.ambAcc += dt * 1.9
      while (this.ambAcc >= 1) {
        this.ambAcc -= 1
        const i = Math.floor(Math.random() * (this.tops.length / 3)) * 3
        this.emit(t, this.tops[i] + (Math.random() - 0.5) * 3, this.tops[i + 1] + bob, this.tops[i + 2], 2 + Math.random() * 3, 1.6 + Math.random())
      }
    }
  }

  private animPerson(t: number): void {
    // walk in from the left, face the building; later walk out of the own circle and over into "someone else's" circle
    let x = -36
    let z = PZ
    let yaw = Math.PI * 0.5 // facing +x
    let moving = false
    if (t < B_WALK + 3.6) {
      const w = ramp(t, B_WALK, B_WALK + 3.6)
      x = -36 + 36 * easeInOut(w)
      moving = w > 0 && w < 1
    } else if (t < OUT_T0) {
      x = 0
      const turnIn = easeInOut(ramp(t, B_WALK + 3.6, B_WALK + 4.3)) // to the building
      const faceV = easeInOut(ramp(t, B_PARK - 0.3, B_PARK + 0.4)) // turn round to the viewer: cheer + swipe
      const turnOut = easeInOut(ramp(t, OUT_T0 - 0.45, OUT_T0)) // to +x, walk out
      yaw = Math.PI * 0.5 + turnIn * Math.PI * 0.5 + faceV * Math.PI + turnOut * Math.PI * 0.5
    } else if (t < VIS_T0) {
      const w = ramp(t, OUT_T0, OUT_T1)
      x = 9 * easeInOut(w)
      moving = w > 0 && w < 1
    } else {
      const w = ramp(t, VIS_T0, VIS_T1)
      const e = easeInOut(w)
      x = 9 + (OX - 9) * e
      z = PZ + (OZ - PZ) * e
      moving = w > 0 && w < 1
      yaw = Math.PI * 0.5 - easeInOut(ramp(t, VIS_T1, VIS_T1 + 0.5)) * Math.PI * 0.5 // turn to the viewer
    }
    this.px = x
    this.pz = z
    const ph = t * 7.2 // walk-cycle frequency -15%
    const bob = moving ? Math.abs(Math.sin(ph)) * 0.45 : 0
    this.person.setLocalRotation(quat.fromEulerAngles(0, yaw, Math.sin(ph) * (moving ? 0.07 : 0)))
    this.person.getSceneObject().enabled = t > B_WALK - 0.1
    // the person pops in with a gentle overshoot
    const pp = Math.max(0.01, easeOutBack(ramp(t, B_WALK - 0.1, B_WALK + 0.65)))
    this.tmpS.x = pp
    this.tmpS.y = pp
    this.tmpS.z = pp
    this.person.setLocalScale(this.tmpS)
    // limbs: walk cycle (arm swing + knee bend), idle breathing + look-around, cheers, raised pinch arm
    const sw = moving ? Math.sin(ph) : 0
    const cheer1 = easeOutBack(ramp(t, B_PARK + 0.1, B_PARK + 0.6)) * (1 - easeInOut(ramp(t, B_PARK + 2.2, B_PARK + 2.9)))
    const cheer2 = easeOutBack(ramp(t, VIS_T1 + 0.5, VIS_T1 + 1.0)) * (1 - easeInOut(ramp(t, VIS_T1 + 2.6, VIS_T1 + 3.3)))
    const cheer = Math.max(cheer1, cheer2)
    const c = clamp01(cheer)
    const cT = cheer2 > cheer1 ? VIS_T1 + 0.5 : B_PARK + 0.1
    const raise = easeInOut(ramp(t, B_SWIPE - 0.6, B_SWIPE - 0.1)) * (1 - easeInOut(ramp(t, SW3 + 1.0, SW3 + 1.5)))
    const hop = c > 0.05 ? Math.max(0, Math.sin((t - cT) * 6)) * 0.7 * c : 0
    this.tmp.x = x
    this.tmp.y = bob + hop
    this.tmp.z = z
    this.person.setLocalPosition(this.tmp)
    this.pLegL.setLocalRotation(quat.fromEulerAngles(-sw * 0.5, 0, 0))
    this.pLegR.setLocalRotation(quat.fromEulerAngles(sw * 0.5, 0, 0))
    this.pShinL.setLocalRotation(quat.fromEulerAngles(moving ? 0.1 + Math.max(0, sw) * 0.85 : hop * 0.5, 0, 0))
    this.pShinR.setLocalRotation(quat.fromEulerAngles(moving ? 0.1 + Math.max(0, -sw) * 0.85 : hop * 0.5, 0, 0))
    const idle = moving ? 0 : 1
    const breathe = Math.sin(t * 1.95) * idle
    // left arm: swing / rest -> cheer up-left
    this.pArmL.setLocalRotation(quat.fromEulerAngles(sw * 0.55 * (1 - c), 0, -0.1 - 0.03 * breathe - 2.55 * c))
    this.pForeL.setLocalRotation(quat.fromEulerAngles(-0.25 - 0.2 * c, 0, 0))
    // right arm: swing / rest -> cheer up-right -> raised forward, pinching, dragged sideways for the swipe
    const rz = 0.1 + 0.03 * breathe + 2.55 * c + raise * (0.55 - this.handX * 0.16)
    this.pArmR.setLocalRotation(quat.fromEulerAngles(-sw * 0.55 * (1 - c) * (1 - raise) - 1.3 * raise, 0, rz))
    this.pForeR.setLocalRotation(quat.fromEulerAngles(-0.25 - 0.2 * c - 0.7 * raise, 0, 0))
    this.tmpS.x = 1 + 0.012 * breathe
    this.tmpS.y = 1 + 0.025 * breathe
    this.tmpS.z = this.tmpS.x
    this.pBody.setLocalScale(this.tmpS)
    this.pBody.setLocalRotation(quat.fromEulerAngles(moving ? 0.06 : -0.08 * c, moving ? Math.sin(ph) * 0.08 : 0, 0))
    const look = idle * (1 - raise) * (1 - c) * 0.4 * Math.sin(t * 0.64) * ramp(t, B_WALK + 4.2, B_WALK + 5)
    this.pHead.setLocalRotation(quat.fromEulerAngles(-0.15 * c + (moving ? 0.05 : 0), look, moving ? Math.sin(ph) * 0.05 : 0.04 * Math.sin(t * 0.77)))
    // like the app: a dream shows only while you stand inside its circle
    const dOwn = Math.sqrt((x - PX) * (x - PX) + (z - PZ) * (z - PZ))
    this.ownVis = 1 - clamp01((dOwn - RING_R * 0.85) / 4.5)
    const dOth = Math.sqrt((x - OX) * (x - OX) + (z - OZ) * (z - OZ))
    this.otherVis = 1 - clamp01((dOth - RING_R * 0.85) / 4.5)
    // thought bubble with the example dream
    const bIn = easeOutBack(ramp(t, B_EXAMPLE, B_EXAMPLE + 0.6))
    const bOutT = ramp(t, B_PARK + 1.2, B_PARK + 1.8)
    const bOut = easeInOut(bOutT)
    const ba = clamp01(bIn) * (1 - bOut)
    this.bubble.enabled = ba > 0.01
    if (this.bubble.enabled) {
      const bt = this.bubble.getTransform()
      this.tmpS.x = Math.max(0.01, bIn) * (1 + 0.04 * bOut)
      this.tmpS.y = this.tmpS.x
      this.tmpS.z = 1
      bt.setLocalScale(this.tmpS)
      // soft float: 0.8 cm bob (~3.2 s) + a rise while it dissolves
      this.tmp.x = PX
      this.tmp.y = 17 + Math.sin(t * 1.95) * 0.8 + bOut * 1.5
      this.tmp.z = PZ + 2
      bt.setLocalPosition(this.tmp)
      // text: fades in a beat after the bubble pops, dissolves with it
      this.textVis(TX_BUBBLE, ramp(t, B_EXAMPLE + 0.15, B_EXAMPLE + 0.15 + T_IN), ramp(t, B_PARK + 1.2, B_PARK + 1.2 + T_OUT), 1)
      this.bubbleBg.setAlpha(ba * 0.8)
    }
  }

  private animPortalPark(t: number, m: number, dt: number): void {
    // portal ring opens on the ground around the person
    const pin = easeOutBack(ramp(t, B_PORTAL, B_PORTAL + 1.05))
    const dfade = ramp(t, B_TURN, B_TURN + 1.4)
    const pa = clamp01(pin) * (1 - 0.3 * ramp(t, B_PARK + 1.5, B_PARK + 2.5)) * (0.4 + 0.6 * this.ownVis) * (1 - dfade) * m
    this.portal.so.enabled = pa > 0.003
    this.portalGlow.so.enabled = this.portal.so.enabled
    if (this.portal.so.enabled) {
      const pt = this.portal.so.getTransform()
      const s = RING_S * Math.max(0.01, pin) * (1 + 0.03 * Math.sin(t * 2.5))
      this.tmpS.x = s
      this.tmpS.y = s
      this.tmpS.z = 1
      pt.setLocalScale(this.tmpS)
      pt.setLocalRotation(quat.fromEulerAngles(-Math.PI * 0.5, t * 0.77, 0))
      this.portal.setAlpha(pa)
      this.portalGlow.setAlpha(pa * 0.45)
      const gt = this.portalGlow.so.getTransform()
      this.tmpS.x = s * 1.6
      this.tmpS.y = this.tmpS.x
      gt.setLocalScale(this.tmpS)
    }
    // the flower park grows in, staggered, with sparkles
    for (let k = 0; k < this.grow.length; k++) {
      const g = this.grow[k]
      const st = B_PARK + g.start
      const p = easeOutBack(ramp(t, st, st + 0.72))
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
    if (pa > 0.2 && t < B_TURN && this.ownVis > 0.5) {
      this.emitAcc += dt * 5
      while (this.emitAcc >= 1) {
        this.emitAcc -= 1
        const a = Math.random() * Math.PI * 2
        this.emit(t, PX + Math.sin(a) * RING_R, 1.0, PZ + Math.cos(a) * RING_R, 5 + Math.random() * 5, 1.6)
      }
    }
  }

  /** Scale of design d during the swipe demo (0 -> 1 -> 2 -> 0); the current one shrinks, the next pops in. */
  private designScale(d: number, t: number): number {
    let from = 0
    let to = 0
    let k = -1
    if (t >= SW3) {
      from = 2; to = 0; k = t - SW3
    } else if (t >= SW2) {
      from = 1; to = 2; k = t - SW2
    } else if (t >= SW1) {
      from = 0; to = 1; k = t - SW1
    }
    if (k < 0) return d === 0 ? 1 : 0
    if (d === from) return 1 - easeInOut(clamp01(k / (SW_T * 0.45)))
    if (d === to) return Math.max(0, easeOutBack(ramp(k, SW_T * 0.3, SW_T)))
    return 0
  }

  private animSwipeVisit(t: number, m: number, dt: number): void {
    const dfade = ramp(t, B_TURN, B_TURN + 1.4)
    // --- own dream (all three designs share parkMat): fades with the city and when the person steps out
    const pa = this.cityA * this.ownVis
    this.parkColor.w = pa
    this.parkMat.mainPass.show = this.parkColor
    const dw = pa > 0.97
    if (dw !== this.parkDW) {
      this.parkDW = dw
      this.parkMat.mainPass.depthWrite = dw // no see-through holes while half transparent
    }
    for (let d = 0; d < this.designs.length; d++) {
      const sc = this.designScale(d, t)
      const tr = this.designs[d]
      const on = sc > 0.005 && pa > 0.003 && (d > 0 || t >= B_PARK)
      const so = tr.getSceneObject()
      if (so.enabled !== on) so.enabled = on
      if (!on) continue
      this.tmpS.x = sc
      this.tmpS.y = sc
      this.tmpS.z = sc
      tr.setLocalScale(this.tmpS)
    }
    // sparkle burst when a new design pops in
    if (this.skipT0 < 0) {
      for (const T of SWS) {
        const ts = T + SW_T * 0.3
        if (t >= ts && t - dt < ts) {
          for (let e = 0; e < 7; e++) {
            const a = Math.random() * Math.PI * 2
            const r = 3 + Math.random() * 10
            this.emit(t, PX + Math.sin(a) * r, 1.5 + Math.random() * 3, PZ + Math.cos(a) * r, 7 + Math.random() * 6, 2.4)
          }
        }
      }
    }
    // --- "1/3" indicator above the person
    const ia = ramp(t, B_SWIPE - 0.2, B_SWIPE - 0.2 + T_IN) * (1 - ramp(t, OUT_T0, OUT_T0 + T_OUT)) * m
    this.textVis(TX_IDX, ramp(t, B_SWIPE - 0.2, B_SWIPE - 0.2 + T_IN), ramp(t, OUT_T0, OUT_T0 + T_OUT), m)
    if (ia > 0.003) {
      let idx = 0
      if (t >= SW3 + SW_T * 0.3) idx = 0
      else if (t >= SW2 + SW_T * 0.3) idx = 2
      else if (t >= SW1 + SW_T * 0.3) idx = 1
      if (idx !== this.idxShown) {
        this.idxShown = idx
        this.idxText.text = "\u2039  " + (idx + 1) + " / 3  \u203a" // one string per design change only
      }
    }
    // --- pinching hand next to the person: drags left on every swipe, drifts back in between
    const hIn = easeOutBack(ramp(t, B_SWIPE - 0.4, B_SWIPE + 0.1))
    const hOut = ramp(t, SW3 + 0.9, SW3 + 1.3)
    const ha = clamp01(hIn) * (1 - hOut) * (1 - dfade)
    if (ha > 0.01 && this.cityA > 0.01) {
      let hx = 3
      for (const T of SWS) {
        if (t >= T - 0.2 && t < T + 1.2) {
          hx = 3 - 6 * easeInOut(ramp(t, T - 0.2, T + 0.35)) + 6 * easeInOut(ramp(t, T + 0.5, T + 1.05))
          if (t > T - 0.15 && t < T + 0.35 && this.skipT0 < 0) {
            this.emitAcc += dt * 18
            while (this.emitAcc >= 1) {
              this.emitAcc -= 1
              this.emit(t, PX + 2.2 + hx * 0.45, 7.4 + Math.random() * 0.6, PZ + 2.2, 1 + Math.random() * 2, 1.3)
            }
          }
        }
      }
      this.handX = hx
    } else this.handX = 3
    // --- "someone else's" circle: ring + name tag appear when the person leaves; the beach fades in as they step in
    const r2 = ramp(t, B_LEAVE - 0.2, B_LEAVE + 0.8) * (1 - dfade) * m
    const r2a = r2 * (0.45 + 0.55 * this.otherVis)
    this.ring2.so.enabled = r2a > 0.003
    if (this.ring2.so.enabled) this.ring2.setAlpha(r2a)
    const oa = this.cityA * this.otherVis
    this.otherColor.w = oa
    this.otherMat.mainPass.show = this.otherColor
    const odw = oa > 0.97
    if (odw !== this.otherDW) {
      this.otherDW = odw
      this.otherMat.mainPass.depthWrite = odw
    }
    const oso = this.other.getSceneObject()
    oso.enabled = oa > 0.003
    if (oso.enabled) {
      const os = 0.8 + 0.2 * easeOutBack(this.otherVis)
      this.tmpS.x = os
      this.tmpS.y = os
      this.tmpS.z = os
      this.other.setLocalScale(this.tmpS)
    }
    const na = r2 * (0.75 + 0.25 * this.otherVis)
    this.textVis(TX_NAME, ramp(t, B_LEAVE - 0.2, B_LEAVE - 0.2 + T_IN), ramp(t, B_TURN, B_TURN + T_OUT), (0.75 + 0.25 * this.otherVis) * m)
    this.nameBg.so.enabled = false
    if (this.nameBg.so.enabled) this.nameBg.setAlpha(na * 0.75)
    // sparkles around the other ring while someone is inside
    if (this.otherVis > 0.5 && t < B_TURN && this.skipT0 < 0) {
      this.ambAcc += dt * 4
      while (this.ambAcc >= 1) {
        this.ambAcc -= 1
        const a = Math.random() * Math.PI * 2
        this.emit(t, OX + Math.sin(a) * RING_R, 1.0, OZ + Math.cos(a) * RING_R, 5 + Math.random() * 4, 1.5)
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
    this.textVis(TX_TURN, ramp(t, B_TURN + 0.5, B_TURN + 0.5 + T_IN), 0, m)
    this.textVis(TX_SAY, ramp(t, B_SAY - 0.2, B_SAY - 0.2 + T_IN), 0, m)
    this.textVis(TX_HINT, ramp(t, 1.0, 1.0 + T_IN), ramp(t, B_TURN, B_TURN + T_OUT), 0.7 * m)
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
    const g = this.glints
    for (let k = 0; k < N_SPARK; k++) {
      const age = t - this.spT0[k]
      const life = this.spLife[k]
      if (age < 0 || age > life) {
        g.hide(k)
        continue
      }
      const u = age / life
      const sz = this.spSize[k] * (u < 0.2 ? u / 0.2 : 1 - (u - 0.2) * 0.8) // fade = shrink
      g.set(k, this.spX[k] + Math.sin(age * 4.2 + k) * 0.8, this.spY[k] + this.spVy[k] * 0.85 * age, this.spZ[k], sz) // sparkle rise/sway -15%
    }
    g.setAlpha(m)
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

  /**
   * Text transition. tin / tout = raw 0..1 progress of the fade-in / dissolve-out (use ramp over T_IN / T_OUT seconds).
   * In: fade + rise TXT_RISE cm + scale 0.94 -> 1 (easeOutCubic). Out: fade + drift up TXT_DRIFT cm + scale 1 -> 1.03.
   * amp = extra alpha factor (master fade etc). Uses the base local position / scale cached at build time; no allocations.
   */
  private textVis(idx: number, tin: number, tout: number, amp: number): void {
    const txt = this.texts[idx]
    if (!txt) return
    const i = easeOutCubic(tin)
    const o = easeOutCubic(tout)
    this.setTextAlpha(txt, i * (1 - o) * amp)
    if (!txt.getSceneObject().enabled) return
    const k = idx * 3
    this.tmp.x = this.textBP[k]
    this.tmp.y = this.textBP[k + 1] - (1 - i) * TXT_RISE + o * TXT_DRIFT
    this.tmp.z = this.textBP[k + 2]
    this.textT[idx].setLocalPosition(this.tmp)
    const s = (0.94 + 0.06 * i) * (1 + 0.03 * o)
    this.tmpS.x = this.textBS[k] * s
    this.tmpS.y = this.textBS[k + 1] * s
    this.tmpS.z = this.textBS[k + 2] * s
    this.textT[idx].setLocalScale(this.tmpS)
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
    this.cbatch = []
    this.cBat = []
    this.cSlot = []
    this.wBat = []
    this.wSlot = []
    this.glints = null
    this.grow = []
    this.groups = []
    this.groupStart = []
    this.tops = []
    this.rocks = []
    this.heroShone = false
    this.designs = []
    this.idxShown = -1
    this.ownVis = 1
    this.otherVis = 0
    this.px = -36
    this.pz = PZ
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
    // comic look (ligne claire): vertex colours + boiling white ink lines (WP_Comic.graphShader), same draw calls
    const baseMat = requireAsset("../WorldPatch/Materials/WP_Comic.mat") as Material
    this.meshMat = baseMat.clone()
    this.meshMat.mainPass.live = 1
    this.meshMat.mainPass.depthTest = true
    this.meshMat.mainPass.depthWrite = true
    this.meshMat.mainPass.twoSided = true
    this.meshMat.mainPass.show = this.meshColor
    // own dream (all designs) and "someone else's" dream fade on their own (like the app's circles)
    this.parkMat = this.meshMat.clone()
    this.parkMat.mainPass.show = this.parkColor
    this.parkDW = true
    this.otherMat = this.meshMat.clone()
    this.otherMat.mainPass.show = this.otherColor
    this.otherMat.mainPass.depthWrite = false
    this.otherDW = false
    const meshObj = (name: string, parent: SceneObject, g: Geo, order: number, mat: Material = null): SceneObject => {
      const so = sObj(name, parent)
      const rmv = so.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
      rmv.mesh = g.build()
      rmv.mainMaterial = mat ? mat : this.meshMat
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

    // ---------------- skyline: Brussels (plain low-poly, cream lit / lavender shade / gold accents)
    // groups: 0-2 city carpet rings (ripple out from the centre), 3 Grand-Place + cathedral, 4 Palace of Justice +
    // Koekelberg, 5 business district, 6 Atomium, 7 Town Hall (hero, last, with a shine). 8 draw calls.
    const NG = 8
    const G_GP = 3, G_PJ = 4, G_BIZ = 5, G_ATOM = 6, G_TH = 7
    const geos: Geo[] = []
    for (let g = 0; g < NG; g++) geos.push(new Geo())
    const tops = this.tops
    let seed = 7
    const rnd = (): number => {
      seed = (seed * 16807) % 2147483647
      return (seed - 1) / 2147483646
    }
    const contact = (g: Geo, x: number, z: number, r: number): void => {
      g.lathe(x, 0, z, [0, r * 1.2, 0.5, r * 1.02, 0.5, 0.01], 10, () => 29, 1, 1, 0, 0, 0, true) // fake AO skirt
    }
    const tip = (g: Geo, x: number, y: number, z: number, len: number, r: number, col: number): void => {
      g.cyl(x, y, z, r, 0, len, 5, col)
      tops.push(x, y + len, z)
    }
    // front-facing outline (x, y pairs, ccw seen from the viewer) extruded from z0 (back) to z1 (front); fan from (cx, cy)
    const extrudeZ = (g: Geo, pts: number[], z0: number, z1: number, col: number, cx: number, cy: number): void => {
      const n = pts.length / 2
      for (let i = 0; i < n; i++) {
        const i1 = (i + 1) % n
        const x0 = pts[i * 2], y0 = pts[i * 2 + 1], x1 = pts[i1 * 2], y1 = pts[i1 * 2 + 1]
        g.tri(cx, cy, z1, x0, y0, z1, x1, y1, z1, col, 1)
        if (y0 < 0.001 && y1 < 0.001) continue
        const ex = x1 - x0, ey = y1 - y0
        const l = Math.sqrt(ex * ex + ey * ey) || 1
        const nx = ey / l, ny = -ex / l
        const sh = ny > 0.45 ? 0 : ny < -0.5 ? 3 : nx < 0 ? 2 : 3
        g.quad(x0, y0, z1, x0, y0, z0, x1, y1, z0, x1, y1, z1, col, sh)
      }
    }
    // vertical prism from a ccw (seen from above) xz polygon
    const extrudeY = (g: Geo, pts: number[], y0: number, y1: number, col: number): void => {
      const n = pts.length / 2
      let cx = 0, cz = 0
      for (let i = 0; i < n; i++) {
        cx += pts[i * 2] / n
        cz += pts[i * 2 + 1] / n
      }
      for (let i = 0; i < n; i++) {
        const i1 = (i + 1) % n
        const x0 = pts[i * 2], z0 = pts[i * 2 + 1], x1 = pts[i1 * 2], z1 = pts[i1 * 2 + 1]
        g.tri(cx, y1, cz, x1, y1, z1, x0, y1, z0, col, 0)
        const ex = x1 - x0, ez = z1 - z0
        const l = Math.sqrt(ex * ex + ez * ez) || 1
        const nx = ez / l, nz = -ex / l
        const d = -0.45 * nx + 0.89 * nz
        g.quad(x0, y0, z0, x1, y0, z1, x1, y1, z1, x0, y1, z0, col, d > 0.55 ? 1 : d > 0 ? 2 : 3)
      }
    }
    // oriented box (Berlaymont wings): centre, length along angle a, width, height
    const obox = (g: Geo, x: number, z: number, len: number, w: number, h: number, a: number, col: number): void => {
      const ux = Math.cos(a) * len * 0.5, uz = -Math.sin(a) * len * 0.5
      const vx = Math.sin(a) * w * 0.5, vz = Math.cos(a) * w * 0.5
      extrudeY(g, [x - ux + vx, z - uz + vz, x + ux + vx, z + uz + vz, x + ux - vx, z + uz - vz, x - ux - vx, z - uz - vz], 0, h, col)
    }
    // pitched roofs: ridge along x / along z
    const roofX = (g: Geo, x0: number, x1: number, zc: number, d: number, y: number, rh: number, col: number): void => {
      const tm0 = g.tm
      g.tm = 2
      const zf = zc + d * 0.5, zb = zc - d * 0.5
      g.quad(x0, y, zf, x1, y, zf, x1, y + rh, zc, x0, y + rh, zc, col, 0)
      g.quad(x1, y, zb, x0, y, zb, x0, y + rh, zc, x1, y + rh, zc, col, 3)
      g.tri(x0, y, zb, x0, y, zf, x0, y + rh, zc, col, 2)
      g.tri(x1, y, zf, x1, y, zb, x1, y + rh, zc, col, 3)
      g.tm = tm0
    }
    const roofZ = (g: Geo, xc: number, w: number, z0: number, z1: number, y: number, rh: number, col: number): void => {
      const tm0 = g.tm
      g.tm = 2
      const xl = xc - w * 0.5, xr = xc + w * 0.5
      g.quad(xl, y, z1, xl, y, z0, xc, y + rh, z0, xc, y + rh, z1, col, 1)
      g.quad(xr, y, z0, xr, y, z1, xc, y + rh, z1, xc, y + rh, z0, col, 2)
      g.tri(xl, y, z1, xr, y, z1, xc, y + rh, z1, col, 0)
      g.tm = tm0
    }
    // thin tube between two points (Atomium)
    const tube = (g: Geo, ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number, col: number): void => {
      const qm0 = g.qm
      g.qm = 6
      let dx = bx - ax, dy = by - ay, dz = bz - az
      const L = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1
      dx /= L; dy /= L; dz /= L
      const ux = Math.abs(dy) < 0.9 ? 0 : 1, uy = Math.abs(dy) < 0.9 ? 1 : 0
      let px = dy * 0 - dz * uy, py = dz * ux - dx * 0, pz = dx * uy - dy * ux
      const pl = Math.sqrt(px * px + py * py + pz * pz) || 1
      px /= pl; py /= pl; pz /= pl
      const qx = dy * pz - dz * py, qy = dz * px - dx * pz, qz = dx * py - dy * px
      const S = 5
      for (let k = 0; k < S; k++) {
        const a0 = (k / S) * Math.PI * 2, a1 = ((k + 1) / S) * Math.PI * 2
        const c0 = Math.cos(a0) * r, s0 = Math.sin(a0) * r, c1 = Math.cos(a1) * r, s1 = Math.sin(a1) * r
        const nx = Math.cos((a0 + a1) * 0.5) * px + Math.sin((a0 + a1) * 0.5) * qx
        const ny = Math.cos((a0 + a1) * 0.5) * py + Math.sin((a0 + a1) * 0.5) * qy
        const nz = Math.cos((a0 + a1) * 0.5) * pz + Math.sin((a0 + a1) * 0.5) * qz
        const d = -0.45 * nx + 0.89 * nz
        const sh = ny > 0.6 ? 0 : d > 0.55 ? 1 : d > 0 ? 2 : 3
        g.quad(ax + c0 * px + s0 * qx, ay + c0 * py + s0 * qy, az + c0 * pz + s0 * qz,
               ax + c1 * px + s1 * qx, ay + c1 * py + s1 * qy, az + c1 * pz + s1 * qz,
               bx + c1 * px + s1 * qx, by + c1 * py + s1 * qy, bz + c1 * pz + s1 * qz,
               bx + c0 * px + s0 * qx, by + c0 * py + s0 * qy, bz + c0 * pz + s0 * qz, col, sh)
      }
      g.qm = qm0
    }
    // Brussels gable outlines (house centred at x, wall height h, gable height rh); returns fan centre y
    const gable = (type: number, x: number, hw: number, h: number, rh: number, out: number[]): number => {
      out.length = 0
      out.push(x - hw, 0, x + hw, 0)
      const R: number[] = [] // right half above the eave, bottom -> top (x offsets, y)
      if (type === 0) {
        // stepped (crow-stepped) gable
        const n = 4, sh = rh / n
        R.push(hw, h)
        for (let i = 0; i < n; i++) {
          const xo = hw * (1 - i / n)
          const xi = hw * (1 - (i + 1) / n) + (i === n - 1 ? hw * 0.12 : 0)
          R.push(xo, h + (i + 1) * sh, xi, h + (i + 1) * sh)
        }
      } else if (type === 1) {
        // curved / bell (baroque) gable
        R.push(hw, h, hw * 0.86, h + rh * 0.12, hw * 0.55, h + rh * 0.3, hw * 0.42, h + rh * 0.55, hw * 0.4, h + rh * 0.78, hw * 0.22, h + rh * 0.95, 0.001, h + rh)
      } else if (type === 2) {
        // pointed gable
        R.push(hw, h, 0.001, h + rh)
      } else if (type === 3) {
        // mansard
        R.push(hw, h, hw + 0.15, h, hw * 0.78, h + rh * 0.75, hw * 0.45, h + rh)
      } else {
        // flat (modern / neoclassical) with cornice
        R.push(hw, h, hw + 0.18, h, hw + 0.18, h + 0.35)
      }
      for (let i = 0; i < R.length; i += 2) out.push(x + R[i], R[i + 1])
      for (let i = R.length - 2; i >= 0; i -= 2) {
        if (R[i] < 0.01 && i === R.length - 2) continue // apex shared
        out.push(x - R[i], R[i + 1])
      }
      return h * 0.55
    }
    const outline: number[] = []
    const darkQuad = (g: Geo, x0: number, y0: number, x1: number, y1: number, z: number, col: number): void => {
      g.quad(x0, y0, z, x1, y0, z, x1, y1, z, x0, y1, z, col, 1)
    }

    // landmark footprints the city carpet keeps clear of: x0, x1, z0, z1
    const keep: number[] = [
      -12.6, 12.6, -7.4, 30, // Grand-Place row + plaza
      -11, 11, -20.2, -13.2, // Town Hall
      -37, -21.5, -9, 5, // Atomium
      -29, -13, -26.6, -15.6, // Palace of Justice
      11.8, 18.4, -16.6, -5.2, // Cathedral
      19.4, 35, -25, -2.5, // business district
      -10.5, 4.5, -30, -23.8 // Koekelberg
    ]
    const clear = (x0: number, x1: number, z0: number, z1: number): boolean => {
      for (let i = 0; i < keep.length; i += 4) {
        if (x1 > keep[i] && x0 < keep[i + 1] && z1 > keep[i + 2] && z0 < keep[i + 3]) return false
      }
      const ex = Math.max(Math.abs(x0), Math.abs(x1)) / (IRX * 0.93)
      const ez = Math.max(Math.abs(z0), Math.abs(z1)) / (IRZ * 0.93)
      return ex * ex + ez * ez < 1 // all four corners on the island
    }
    // boulevards: open streets leading out from the plaza (segments x0, z0, x1, z1, half width)
    const blvd = [
      -12.6, -5.5, -44, -21, 1.8, // diagonal left
      12.6, -5.5, 44, -21, 1.8, // diagonal right
      -19.5, -2, -19.5, -30, 1.4, // north-south avenues
      19, -2, 19, -30, 1.4,
      -46, -12.5, 46, -12.5, 1.2 // cross street behind the Grand-Place
    ]
    const onBlvd = (x: number, z: number, hw: number): boolean => {
      for (let i = 0; i < blvd.length; i += 5) {
        const ax = blvd[i], az = blvd[i + 1], bx = blvd[i + 2], bz = blvd[i + 3]
        const ex = bx - ax, ez = bz - az
        const u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)))
        const dx = x - (ax + ex * u), dz = z - (az + ez * u)
        if (dx * dx + dz * dz < (blvd[i + 4] + hw) * (blvd[i + 4] + hw)) return true
      }
      return false
    }
    // walking lane of the person (z = PZ) stays free
    const laneFree = (z0: number, z1: number): boolean => z1 < PZ - 4.5 || z0 > PZ + 4.5

    // ---- 1) city carpet: terraced rows of narrow houses, taller toward the back
    const carpetCols = [20, 20, 20, 28, 28, 26, 3, 1]
    let houses = 0
    for (let z = -4.6; z > -29.5; z -= 4.5) {
      const d = 2.4 + rnd() * 0.6
      const back = Math.min(1, -z / 26)
      let x = -IRX
      let run = 0
      while (x < IRX) {
        const w = 1.7 + rnd() * 1.4
        if (run > 2 + rnd() * 3) {
          x += 1.6 + rnd() * 0.9 // street
          run = 0
          continue
        }
        const x0 = x, x1 = x + w
        x += w + (rnd() < 0.15 ? 0.25 : 0.02)
        if (!clear(x0, x1, z - d, z) || onBlvd((x0 + x1) * 0.5, z - d * 0.5, w * 0.5) || rnd() < 0.22) {
          run = 0
          continue
        }
        const cxh = (x0 + x1) * 0.5
        const dist = Math.sqrt(cxh * cxh + (z + 15) * (z + 15))
        const g = geos[dist < 17 ? 0 : dist < 31 ? 1 : 2]
        const modern = back > 0.55 && rnd() < 0.12
        const h = modern ? 5 + rnd() * 4 : 1.9 + rnd() * 1.6 + back * 1.8
        const type = modern ? 4 : Math.floor(rnd() * 4.6)
        const col = carpetCols[Math.floor(rnd() * carpetCols.length)]
        if (type === 2) {
          // pointed: cream wall + lavender roof prism
          extrudeZ(g, [x0, 0, x1, 0, x1, h, x0, h], z - d, z, col, cxh, h * 0.5)
          extrudeZ(g, [x0 - 0.08, h, x1 + 0.08, h, cxh, h + w * 0.55], z - d, z + 0.05, 21, cxh, h + w * 0.2)
        } else {
          const cy = gable(type, cxh, w * 0.5, h, type === 4 ? 0 : w * (type === 0 ? 0.7 : 0.6), outline)
          extrudeZ(g, outline, z - d, z, type === 4 ? 28 : col, cxh, cy)
          if (type === 1 && rnd() < 0.5) tip(g, cxh, h + w * 0.6, z - 0.05, 0.6, 0.12, 27)
        }
        // windows on every house (12-11 polish): small panes per floor, some warm-lit; a door at street level
        {
          const rows = Math.max(1, Math.floor((h - 0.9) / 1.25))
          const cols = w > 2.3 ? 2 : 1
          const pw = Math.min(0.42, w * 0.2)
          for (let r = 0; r < rows; r++) {
            const y0 = 1.25 + r * 1.25
            if (y0 + 0.55 > h - 0.2) break
            for (let c = 0; c < cols; c++) {
              const wx = cols === 1 ? cxh : cxh + (c === 0 ? -1 : 1) * w * 0.22
              darkQuad(g, wx - pw * 0.5, y0, wx + pw * 0.5, y0 + 0.55, z + 0.04, rnd() < 0.25 ? 30 : 31)
            }
          }
          if (type !== 4) darkQuad(g, cxh - 0.28, 0.02, cxh + 0.28, 0.85, z + 0.04, 31)
        }
        houses++
        run++
      }
    }
    // side quarters in front (left/right of the plaza, behind the walking lane)
    for (const side of [-1, 1]) {
      for (let z = 5.4; z > 0; z -= 4.2) {
        let x = side < 0 ? -IRX : 13
        const xEnd = side < 0 ? -13 : IRX
        while (x < xEnd) {
          const w = 1.5 + rnd() * 1.1
          const x0 = x, x1 = x + w
          x += w + 0.04
          const d = 2.3
          if (!clear(x0, x1, z - d, z) || !laneFree(z - d, z) || onBlvd((x0 + x1) * 0.5, z - d * 0.5, w * 0.5) || rnd() < 0.3) continue
          const cxh = (x0 + x1) * 0.5
          const h = 1.7 + rnd() * 1.4
          const type = Math.floor(rnd() * 4)
          const g = geos[2]
          const col = carpetCols[Math.floor(rnd() * carpetCols.length)]
          const cy = gable(type, cxh, w * 0.5, h, w * 0.6, outline)
          extrudeZ(g, outline, z - d, z, col, cxh, cy)
          houses++
        }
      }
    }

    // street trees on the open cream ground in front (12-11 polish): lollipop + cone mix, mint/lavender
    {
      const g = geos[2]
      let placed = 0
      for (let k = 0; k < 140 && placed < 18; k++) {
        const tx = (rnd() * 2 - 1) * IRX * 0.92
        const tz = 1 + rnd() * (IRZ * 0.9 - 1)
        const e = (tx / (IRX * 0.88)) * (tx / (IRX * 0.88)) + (tz / (IRZ * 0.88)) * (tz / (IRZ * 0.88))
        if (e > 1) continue
        if (Math.abs(tx - PX) < 18.5 && Math.abs(tz - PZ) < 12.5) continue // plaza + flower park
        if (Math.abs(tx - OX) < 8.5 && Math.abs(tz - OZ) < 8.5) continue // someone else's circle
        if (!laneFree(tz - 1.2, tz + 1.2)) continue
        if (tz < 6.5 && Math.abs(tx) > 12) continue // side quarters (houses)
        if (!clear(tx - 0.9, tx + 0.9, tz - 0.9, tz + 0.9)) continue
        g.cyl(tx, 0, tz, 0.22, 0.16, 1.4, 5, 14)
        if (rnd() < 0.5) g.sphere(tx, 2.2, tz, 1.05, rnd() < 0.5 ? 12 : 4, 3, 7)
        else g.cyl(tx, 1.1, tz, 1.0, 0, 2.6, 7, 13)
        placed++
      }
    }

    // ---- 2) Grand-Place guild houses: ornate gables with gold trim, framing the plaza (the person faces them)
    {
      const g = geos[G_GP]
      const ws = [2.4, 2.2, 2.7, 2.3, 3.0, 2.3, 2.6, 2.2, 2.5]
      let total = 0
      for (const w of ws) total += w
      let x = -total * 0.5
      const zf = -3.6, zb = -7.2
      for (let i = 0; i < ws.length; i++) {
        const w = ws[i]
        const cxh = x + w * 0.5
        const mid = i === 4
        const h = mid ? 8.2 : 5.6 + ((i * 37) % 5) * 0.55
        const type = mid ? 1 : [0, 1, 0, 2, 1, 0, 1, 2, 0][i]
        const rh = w * (type === 0 ? 0.95 : type === 1 ? 1.15 : 0.75)
        const cy = gable(type, cxh, w * 0.5, h, rh, outline)
        extrudeZ(g, outline, zb, zf, i % 3 === 1 ? 28 : 20, cxh, cy)
        // gold cornice band + gable finial
        g.quad(x + 0.05, h - 0.3, zf + 0.06, x + w - 0.05, h - 0.3, zf + 0.06, x + w - 0.05, h + 0.05, zf + 0.06, x + 0.05, h + 0.05, zf + 0.06, 27, 0)
        tip(g, cxh, h + rh, zf - 0.3, mid ? 1.6 : 0.9, mid ? 0.28 : 0.18, 27)
        if (mid) g.sphere(cxh, h + rh + 0.3, zf - 0.3, 0.45, 27, 3, 6)
        // window grid (dark, with a glowing row) + ground-floor arcade
        const cols = w > 2.5 ? 3 : 2
        for (let r = 0; r < 3; r++) {
          for (let c = 0; c < cols; c++) {
            const wx = x + (w * (c + 0.5)) / cols
            darkQuad(g, wx - 0.22, 2.2 + r * 1.55, wx + 0.22, 3.0 + r * 1.55, zf + 0.05, r === 1 ? 30 : 31)
          }
        }
        darkQuad(g, cxh - w * 0.3, 0, cxh + w * 0.3, 1.4, zf + 0.05, 31)
        g.tri(cxh - w * 0.3, 1.4, zf + 0.05, cxh + w * 0.3, 1.4, zf + 0.05, cxh, 1.9, zf + 0.05, 31, 1)
        x += w
      }
    }

    // ---- 3) Town Hall (Hôtel de Ville): long arcaded Gothic base + tall slender tower + openwork spire + St Michael
    {
      const g = geos[G_TH]
      const TX = 0, TZ = -17
      contact(g, TX, TZ, 7)
      g.box(-10, 0, -19.6, 10, 8, -14.4, 20)
      roofX(g, -10.2, 10.2, -17, 5.6, 8, 3.4, 21)
      for (let i = 0; i < 11; i++) {
        const ax = -8.6 + i * 1.72
        darkQuad(g, ax - 0.5, 0, ax + 0.5, 2.3, -14.35, 31) // arcade
        g.tri(ax - 0.5, 2.3, -14.35, ax + 0.5, 2.3, -14.35, ax, 3.0, -14.35, 31, 1)
        darkQuad(g, ax - 0.25, 4.0, ax + 0.25, 5.6, -14.35, i % 2 === 0 ? 30 : 31) // windows
      }
      for (const cx of [-10, 10]) {
        for (const cz of [-19.6, -14.4]) {
          g.cyl(cx, 0, cz, 0.65, 0.6, 9.6, 8, 20)
          g.cyl(cx, 9.6, cz, 0.75, 0, 2.4, 8, 21)
        }
      }
      // tower: square shaft -> octagonal stages -> openwork spire -> gold St Michael
      g.box(TX - 1.7, 8, TZ - 1.7, TX + 1.7, 18, TZ + 1.7, 20)
      for (let i = 0; i < 3; i++) darkQuad(g, TX - 1.1 + i * 1.1 - 0.2, 10.5, TX - 1.1 + i * 1.1 + 0.2, 16.5, TZ + 1.75, 31)
      for (const sx of [-1.7, 1.7]) for (const sz of [-1.7, 1.7]) g.cyl(TX + sx, 18, TZ + sz, 0.32, 0, 2.2, 5, 20)
      g.lathe(TX, 18, TZ, [0, 1.55, 3.2, 1.4, 3.2, 1.7, 3.6, 1.7, 3.6, 1.3, 6.6, 1.15, 6.6, 1.45, 7.0, 1.45, 7.0, 1.05], 8, () => 20)
      g.lathe(TX, 25, TZ, [0, 1.05, 8.2, 0.08], 8, () => 20)
      for (const [yy, rr] of [[26.6, 0.9], [28.4, 0.7], [30.2, 0.48], [31.6, 0.3]]) g.annulus(TX, yy, TZ, rr, rr + 0.32, 10, 27, 0.18)
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2
        g.cyl(TX + Math.sin(a) * 1.5, 25, TZ + Math.cos(a) * 1.5, 0.12, 0, 1.6, 4, 20) // gallery pinnacles
      }
      // St Michael (gold)
      g.cyl(TX, 33.2, TZ, 0.22, 0.16, 1.2, 5, 27)
      g.sphere(TX, 34.6, TZ, 0.3, 27, 3, 5)
      g.tri(TX - 0.9, 34.4, TZ, TX, 34.0, TZ, TX - 0.2, 35.4, TZ, 27, 0)
      g.tri(TX + 0.9, 34.4, TZ, TX + 0.2, 35.4, TZ, TX, 34.0, TZ, 27, 0)
      this.heroTip = new vec3(TX, 35.2, TZ)
      tops.push(TX, 35, TZ)
    }

    // ---- 4) Atomium: 9 spheres (cube on its body diagonal) + tubes + tripod, front-left
    {
      const g = geos[G_ATOM]
      const AX = -29.5, AZ = -2, s = 3.5, R = 1.5
      const yb = 6.2 + Math.sqrt(3) * s // centre sphere height
      contact(g, AX, AZ, 3.2)
      const ex = [1 / Math.SQRT2, -1 / Math.SQRT2, 0]
      const ey = [1 / Math.sqrt(3), 1 / Math.sqrt(3), 1 / Math.sqrt(3)]
      const ez = [1 / Math.sqrt(6), 1 / Math.sqrt(6), -2 / Math.sqrt(6)]
      const P: number[] = []
      for (let i = 0; i < 8; i++) {
        const v = [i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1]
        P.push(AX + (v[0] * ex[0] + v[1] * ex[1] + v[2] * ex[2]) * s,
               yb + (v[0] * ey[0] + v[1] * ey[1] + v[2] * ey[2]) * s,
               AZ + (v[0] * ez[0] + v[1] * ez[1] + v[2] * ez[2]) * s)
      }
      P.push(AX, yb, AZ) // centre
      for (let i = 0; i < 8; i++) {
        for (let j = i + 1; j < 8; j++) {
          const dif = i ^ j
          if (dif === 1 || dif === 2 || dif === 4) tube(g, P[i * 3], P[i * 3 + 1], P[i * 3 + 2], P[j * 3], P[j * 3 + 1], P[j * 3 + 2], 0.3, 18)
        }
        tube(g, P[i * 3], P[i * 3 + 1], P[i * 3 + 2], AX, yb, AZ, 0.3, 18)
      }
      for (let i = 0; i < 9; i++) g.sphere(P[i * 3], P[i * 3 + 1], P[i * 3 + 2], R, 34, 5, 9)
      // bottom sphere (corner 0) on a column; the three lower spheres (one +1 coordinate) on bipod legs
      tube(g, P[0], 0, P[2], P[0], P[1] - R * 0.8, P[2], 0.45, 18)
      g.box(AX - 1.6, 0, AZ - 1.2, AX + 1.6, 0.9, AZ + 1.2, 20) // entrance pavilion
      for (const i of [1, 2, 4]) {
        const lx = P[i * 3] - AX, lz = P[i * 3 + 2] - AZ
        const k = 1.35
        tube(g, AX + lx * k, 0, AZ + lz * k, P[i * 3], P[i * 3 + 1] - R * 0.7, P[i * 3 + 2], 0.28, 18)
      }
      tops.push(P[7 * 3], P[7 * 3 + 1] + R, P[7 * 3 + 2])
    }

    // ---- 5) Palace of Justice: massive stepped base, portico, tall drum + dome + crown (left-back)
    {
      const g = geos[G_PJ]
      const X = -21, Z = -21
      contact(g, X, Z, 7)
      g.box(X - 7.6, 0, Z - 5, X + 7.6, 5, Z + 5, 28)
      g.box(X - 5.2, 5, Z - 3.6, X + 5.2, 9.2, Z + 3.6, 20)
      darkQuad(g, X - 3.6, 5.4, X + 3.6, 8.4, Z + 3.65, 31)
      for (let i = 0; i < 7; i++) g.box(X - 3.5 + i * 1.12, 5, Z + 3.65, X - 3.1 + i * 1.12, 8.6, Z + 4.1, 20)
      extrudeZ(g, [X - 4, 9.2, X + 4, 9.2, X, 10.8], Z + 3.0, Z + 4.1, 20, X, 9.7)
      for (let i = 0; i < 6; i++) darkQuad(g, X - 7 + i * 2.8, 1.4, X - 6.2 + i * 2.8, 3.6, Z + 5.05, 31)
      g.lathe(X, 9.2, Z, [0, 3.4, 0.6, 3.4, 0.6, 3.0, 4.6, 3.0, 4.6, 3.35, 5.1, 3.35, 5.1, 2.9], 14, () => 20)
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2
        g.cyl(X + Math.sin(a) * 3.05, 9.8, Z + Math.cos(a) * 3.05, 0.18, 0.18, 3.9, 4, 18) // drum columns
      }
      g.dome(X, 14.3, Z, 2.9, 20, 4, 14)
      g.cyl(X, 17.1, Z, 0.75, 0.6, 1.8, 8, 20)
      g.sphere(X, 19.3, Z, 0.55, 27, 3, 6)
      tip(g, X, 19.7, Z, 1.2, 0.2, 27)
    }

    // ---- 6) Koekelberg basilica: wide base, copper-green dome, two side towers (far back)
    {
      const g = geos[G_PJ]
      const X = -3, Z = -26.6
      g.box(X - 7, 0, Z - 2.4, X + 7, 4.2, Z + 2.4, 28)
      g.box(X - 3.2, 4.2, Z - 2.2, X + 3.2, 8.2, Z + 2.2, 20)
      for (let i = 0; i < 5; i++) darkQuad(g, X - 2.4 + i * 1.2 - 0.2, 4.8, X - 2.4 + i * 1.2 + 0.2, 7.4, Z + 2.25, 31)
      g.lathe(X, 8.2, Z, [0, 2.6, 2.6, 2.6, 2.6, 2.85], 12, () => 20)
      g.dome(X, 10.8, Z, 2.85, 35, 4, 12)
      g.cyl(X, 13.6, Z, 0.55, 0.45, 1.4, 8, 20)
      tip(g, X, 15.0, Z, 1.4, 0.4, 35)
      for (const sx of [-5.6, 5.6]) {
        g.box(X + sx - 0.8, 0, Z - 0.8, X + sx + 0.8, 8.8, Z + 0.8, 20)
        tip(g, X + sx, 8.8, Z, 2.2, 1.0, 35)
      }
    }

    // ---- 7) St Michael and St Gudula cathedral: two square flat-topped Gothic towers (right-mid)
    {
      const g = geos[G_GP]
      const X = 15.1, Zf = -5.6
      contact(g, X, Zf - 4, 3.4)
      g.box(X - 2.1, 0, Zf - 10, X + 2.1, 6.4, Zf - 2.3, 28)
      roofZ(g, X, 4.3, Zf - 10, Zf - 2.3, 6.4, 2.6, 21)
      for (const sx of [-2.15, 2.15]) {
        const tx = X + sx
        g.box(tx - 1.15, 0, Zf - 2.5, tx + 1.15, 13.2, Zf, 20)
        g.box(tx - 1.25, 13.2, Zf - 2.6, tx + 1.25, 13.6, Zf + 0.1, 20) // parapet
        for (const px of [-1.0, 1.0]) for (const pz of [-2.35, -0.15]) g.cyl(tx + px, 13.6, Zf + pz, 0.16, 0, 1.0, 4, 20)
        darkQuad(g, tx - 0.55, 7.5, tx - 0.2, 12.2, Zf + 0.05, 31)
        darkQuad(g, tx + 0.2, 7.5, tx + 0.55, 12.2, Zf + 0.05, 31)
        tops.push(tx, 14.4, Zf - 1.2)
      }
      g.box(X - 1.0, 0, Zf - 2.3, X + 1.0, 8.6, Zf - 0.1, 20)
      extrudeZ(g, [X - 1.0, 8.6, X + 1.0, 8.6, X, 10.2], Zf - 2.3, Zf - 0.1, 20, X, 9.1)
      darkQuad(g, X - 0.55, 2.6, X + 0.55, 6.8, Zf - 0.05, 31)
      g.tri(X - 0.55, 6.8, Zf - 0.05, X + 0.55, 6.8, Zf - 0.05, X, 7.8, Zf - 0.05, 31, 1)
      darkQuad(g, X - 0.5, 0, X + 0.5, 1.8, Zf - 0.05, 31)
    }

    // ---- 8) business district (back-right): Finance Tower, WTC twins, Tour du Midi, Berlaymont
    {
      const g = geos[G_BIZ]
      const slab = (x0: number, x1: number, z0: number, z1: number, h: number, col: number, bands: boolean, stripes: number): void => {
        g.box(x0, 0, z0, x1, h, z1, col)
        if (bands) for (let y = 2; y < h - 1; y += 2.1) g.quad(x0 + 0.15, y, z1 + 0.04, x1 - 0.15, y, z1 + 0.04, x1 - 0.15, y + 0.35, z1 + 0.04, x0 + 0.15, y + 0.35, z1 + 0.04, 30, 1)
        for (let k = 1; k <= stripes; k++) {
          const sx = x0 + ((x1 - x0) * k) / (stripes + 1)
          darkQuad(g, sx - 0.12, 1, sx + 0.12, h - 0.6, z1 + 0.05, 31)
        }
      }
      contact(g, 26, -18, 6)
      slab(26.6, 29.8, -21.6, -18.4, 25, 28, true, 0) // Finance Tower (tallest)
      g.box(27.2, 25, -21.0, 29.2, 26.2, -19.0, 20)
      tops.push(28.2, 26.4, -20)
      slab(19.8, 22.3, -24.4, -22.2, 19, 20, false, 3) // WTC 1
      slab(22.9, 25.4, -24.4, -22.2, 19, 20, false, 3) // WTC 2
      slab(30.6, 33.4, -14.4, -11.6, 17, 20, true, 0) // Tour du Midi
      g.box(31.0, 17, -14.0, 33.0, 17.9, -12.0, 28)
      tops.push(32, 18.2, -13)
      for (const a of [0.62, -0.62, Math.PI * 0.5 + 0.62, Math.PI * 0.5 - 0.62]) obox(g, 25.2 + Math.cos(a) * 2.2, -6.6 - Math.sin(a) * 1.4, 4.6, 1.5, 6.4, a, 20)
      g.cyl(25.2, 0, -6.6, 1.3, 1.3, 7.0, 8, 28) // Berlaymont core
      // a few mid-rise blocks between them
      slab(20.0, 22.2, -19.6, -17.4, 11, 28, true, 0)
      slab(29.6, 32.6, -24.6, -22.2, 13, 20, false, 2)
      slab(20.4, 23.4, -14.6, -12.2, 9, 20, true, 0)
    }

    const starts = [0.55, 0.8, 1.05, 1.35, 1.65, 1.95, 2.25, 2.6]
    for (let g = 0; g < NG; g++) {
      if (geos[g].v.length === 0) continue
      const tr = meshObj("Skyline" + g, this.diorama, geos[g], 2).getTransform()
      tr.setLocalScale(new vec3(1, 0.01, 1))
      this.groups.push(tr)
      const st = B_REVEAL + starts[g]
      this.groupStart.push(st)
      if (g === G_TH) this.heroStart = st
    }
    print("[DreamIntro] Brussels skyline: " + houses + " houses")

    // violet glow under the island + glowing tip of the spire
    this.underGlow = new Sprite(this.diorama, "UnderGlow", T_GLOW, 1, new vec4(0.62, 0.45, 0.95, 0), 0)
    this.underGlow.so.getTransform().setLocalPosition(new vec3(0, -16, 0))
    this.underGlow.so.getTransform().setLocalScale(new vec3(120, 64, 1))
    this.underGlow.visual.setRenderOrder(0)
    this.tipGlow = new Sprite(this.diorama, "TipGlow", T_GLOW, 1, new vec4(0.95, 0.6, 1.0, 0), 0)
    this.tipGlow.so.getTransform().setLocalPosition(new vec3(0, -46, 2))
    this.tipGlow.so.getTransform().setLocalScale(new vec3(16, 16, 1))
    this.tipGlow.visual.setRenderOrder(0)

    // --- person: smooth white cartoon mannequin (no face, no clothes), ~9 cm tall, local +z = front
    const personSo = sObj("Person", this.diorama)
    this.person = personSo.getTransform()
    const M = 36
    const part = (name: string, parent: SceneObject, g: Geo, x: number, y: number, z: number): Transform => {
      const tr = meshObj(name, parent, g, 3).getTransform()
      tr.setLocalPosition(new vec3(x, y, z))
      return tr
    }
    // smooth capsule hanging down from its pivot: radius r0 at the top, r1 at the bottom
    const limb = (len: number, r0: number, r1: number): Geo => {
      const g = new Geo()
      g.lathe(0, -len - r1 * 0.6, 0, [0, 0.02, r1 * 0.3, r1 * 0.78, r1 * 0.9, r1, len + r1 * 0.6 - r0 * 0.3, r0, len + r1 * 0.6 + r0 * 0.35, r0 * 0.72, len + r1 * 0.6 + r0 * 0.7, 0.02],
              12, () => M, 1, 1, 0, 0, 0, false)
      return g
    }
    // torso (pivot at the hips, y 3.9): tapered capsule, broader chest, short neck
    const tg = new Geo()
    tg.lathe(0, -0.35, 0, [0, 0.05, 0.25, 0.85, 0.8, 1.0, 1.6, 0.95, 2.3, 1.12, 2.7, 1.08, 2.95, 0.72, 3.05, 0.42, 3.55, 0.4, 3.7, 0.05],
             14, () => M, 1.12, 0.78, 0, 0, 0, false)
    const torsoSo = sObj("PTorso", personSo)
    torsoSo.getTransform().setLocalPosition(new vec3(0, 3.9, 0))
    meshObj("PTorsoMesh", torsoSo, tg, 3)
    this.pBody = torsoSo.getTransform()
    // head (pivot at the top of the neck): big smooth egg, no face
    const hg2 = new Geo()
    hg2.sphere(0, 1.2, 0.05, 1.3, M, 8, 16, 1.12)
    this.pHead = part("PHead", torsoSo, hg2, 0, 3.4, 0)
    // arms: upper (pivot at the shoulder) -> forearm (elbow) with a mitten hand + thumb
    const fore = (side: number): Geo => {
      const g = limb(1.15, 0.33, 0.3)
      g.sphere(0, -1.9, 0.02, 0.44, M, 5, 10, 1.25) // mitten
      g.sphere(-side * 0.3, -1.7, 0.22, 0.19, M, 3, 6) // thumb
      return g
    }
    const armRoot = (name: string, side: number): Transform[] => {
      const up = part(name, torsoSo, limb(1.25, 0.38, 0.34), side * 1.3, 2.55, 0)
      const lo = part(name + "Fore", up.getSceneObject(), fore(side), 0, -1.55, 0)
      return [up, lo]
    }
    const aL = armRoot("PArmL", -1)
    const aR = armRoot("PArmR", 1)
    this.pArmL = aL[0]
    this.pForeL = aL[1]
    this.pArmR = aR[0]
    this.pForeR = aR[1]
    // legs: thigh (pivot at the hip) -> shin (knee) with an oversized rounded shoe
    const shin = (): Geo => {
      const g = limb(1.3, 0.38, 0.33)
      g.sphere(0, -1.78, 0.18, 0.56, M, 4, 8, 0.62) // shoe heel
      g.sphere(0, -1.8, 0.62, 0.5, M, 4, 8, 0.55) // shoe toe
      return g
    }
    const legRoot = (name: string, side: number): Transform[] => {
      const up = part(name, personSo, limb(1.4, 0.48, 0.4), side * 0.55, 3.95, 0)
      const lo = part(name + "Shin", up.getSceneObject(), shin(), 0, -1.85, 0)
      return [up, lo]
    }
    const lL = legRoot("PLegL", -1)
    const lR = legRoot("PLegR", 1)
    this.pLegL = lL[0]
    this.pShinL = lL[1]
    this.pLegR = lR[0]
    this.pShinR = lR[1]

    // --- flower park pieces (each its own object for the staggered grow)
    const designRoot = (name: string, x: number, z: number): Transform => {
      const so = sObj(name, this.diorama)
      const tr = so.getTransform()
      tr.setLocalPosition(new vec3(x, 0, z))
      so.enabled = false
      return tr
    }
    const park0 = designRoot("Design0_FlowerPark", PX, PZ)
    this.designs.push(park0)
    const addGrow = (name: string, g: Geo, x: number, z: number, start: number): void => {
      const so = meshObj(name, park0.getSceneObject(), g, 3, this.parkMat)
      const tr = so.getTransform()
      tr.setLocalPosition(new vec3(x - PX, 0, z - PZ))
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
    // benches facing the path circle + two lanterns with warm glow heads (12-11 polish)
    const bench = new Geo()
    bench.box(-1.5, 1.7, -0.45, 1.5, 1.95, 0.45, 14) // seat
    bench.box(-1.5, 1.95, 0.3, 1.5, 3.0, 0.45, 14) // back rest
    for (const lx of [-1.25, 1.25]) bench.box(lx - 0.12, 0.9, -0.35, lx + 0.12, 1.7, 0.35, 18) // legs
    addGrow("Bench1", bench, PX - 5.2, PZ - 3.2, 0.6)
    addGrow("Bench2", bench, PX + 3.4, PZ + 6.5, 0.9)
    const lantern = new Geo()
    lantern.cyl(0, 0.9, 0, 0.22, 0.16, 6.2, 6, 18)
    lantern.cyl(0, 7.0, 0, 0.45, 0.45, 0.25, 6, 18)
    lantern.sphere(0, 7.75, 0, 0.75, 30, 3, 6)
    addGrow("Lantern1", lantern, PX - 3.3, PZ - 6.2, 0.7)
    addGrow("Lantern2", lantern, PX + 3.6, PZ - 6.4, 0.8)

    // --- swipe demo designs 1 + 2 (same spot, same size as the flower park; one merged mesh each)
    const pine = (g: Geo, x: number, z: number, k: number): void => {
      g.cyl(x, 0.9, z, 0.6, 0.45, 2.2, 6, 14)
      g.cyl(x, 2.6, z, 3.4 * k, 0, 4.2 * k, 8, 13)
      g.cyl(x, 2.6 + 3.0 * k, z, 2.5 * k, 0, 3.6 * k, 8, 13)
      g.cyl(x, 2.6 + 5.6 * k, z, 1.6 * k, 0, 2.8 * k, 8, 34) // snowy top
      g.annulus(x, 2.7, z, 2.2 * k, 3.35 * k, 8, 34, 0.35) // snow skirt on the lowest tier
    }
    const winter = new Geo()
    winter.disc(0, 0.9, 0, 15.5, 20, 34, 0)
    winter.disc(0, 1.0, 0, 3.6, 12, 26, 0)
    pine(winter, -11.5, -4, 1.0)
    pine(winter, 11.5, -4.5, 1.15)
    pine(winter, -10, 9, 0.85)
    pine(winter, 10.5, 8.5, 0.95)
    pine(winter, -4, -11, 0.7)
    winter.disc(6.8, 1.02, -4.5, 3.4, 14, 17, 0) // frozen pond
    winter.annulus(6.8, 1.0, -4.5, 3.4, 3.9, 14, 34, 0.2)
    for (const [sx, sz] of [[-6.5, 4], [5.5, 10]]) {
      winter.sphere(sx, 2.5, sz, 1.6, 34, 4, 8)
      winter.sphere(sx, 4.6, sz, 1.1, 34, 4, 8)
      winter.sphere(sx, 6.1, sz, 0.75, 34, 3, 7)
      winter.cyl(sx, 6.0, sz + 0.6, 0.18, 0, 0.9, 4, 0) // carrot (peach)
      winter.box(sx - 0.7, 6.75, sz - 0.55, sx + 0.7, 7.45, sz + 0.55, 23) // hat
    }
    for (const [bx, bz] of [[-13.5, 2.5], [13.5, 2], [-6, -10], [6, -10.5]]) {
      winter.sphere(bx, 1.6, bz, 1.6, 34, 3, 7)
      winter.sphere(bx + 1.8, 1.4, bz + 0.4, 1.2, 34, 3, 7)
    }
    const d1 = designRoot("Design1_Winter", PX, PZ)
    meshObj("Winter", d1.getSceneObject(), winter, 3, this.parkMat)
    this.designs.push(d1)

    const pond = new Geo()
    pond.disc(0, 0.9, 0, 15.5, 20, 13, 1)
    pond.disc(0, 1.0, 0, 3.6, 12, 19, 0)
    pond.edisc(-1, 1.02, -9.5, 8.5, 4.6, 18, 17, 0) // pond behind the person
    pond.annulus(-1, 0.98, -9.5, 4.5, 5.0, 18, 26, 0.15)
    // arched wooden bridge across the pond (deck strips + cream rails)
    const BS = 10
    for (let i = 0; i < BS; i++) {
      const u0 = i / BS, u1 = (i + 1) / BS
      const x0 = -9.5 + 17 * u0, x1 = -9.5 + 17 * u1
      const y0 = 1.2 + 3.0 * Math.sin(Math.PI * u0), y1 = 1.2 + 3.0 * Math.sin(Math.PI * u1)
      pond.quad(x0, y0, -8.3, x1, y1, -8.3, x1, y1, -10.7, x0, y0, -10.7, 14, 0)
      pond.quad(x0, y0 - 0.35, -8.3, x1, y1 - 0.35, -8.3, x1, y1, -8.3, x0, y0, -8.3, 14, 1)
      for (const rz of [-8.4, -10.6]) tube(pond, x0, y0 + 1.2, rz, x1, y1 + 1.2, rz, 0.14, 20)
      if (i % 2 === 0) for (const rz of [-8.4, -10.6]) pond.cyl(x0, y0, rz, 0.12, 0.12, 1.25, 4, 20)
    }
    for (const [lx, lz, lr] of [[-5, -7.2, 0.9], [3.5, -11.8, 1.0], [5.5, -7.8, 0.75], [-6.5, -11.6, 0.8]]) {
      pond.disc(lx, 1.1, lz, lr, 8, 12, 0)
      pond.sphere(lx + 0.2, 1.45, lz, 0.35, 15, 2, 5)
    }
    for (let k = 0; k < 9; k++) {
      const a = 2.4 + k * 0.17
      pond.cyl(-1 + Math.cos(a) * 8.6, 0.9, -9.5 + Math.sin(a) * 4.7, 0.09, 0.05, 2.2 + (k % 3) * 0.6, 3, 13, false)
    }
    pond.cyl(11.5, 0.9, -5, 0.7, 0.5, 5, 6, 14) // willow
    pond.sphere(11.5, 7.6, -5, 3.6, 12, 4, 8, 0.9)
    pond.sphere(-11.5, 7.2, 4, 3.2, 13, 4, 8)
    pond.cyl(-11.5, 0.9, 4, 0.6, 0.45, 4.5, 6, 14)
    for (const bx of [7.5, -7.5]) {
      pond.box(bx - 1.6, 1.8, 7.4, bx + 1.6, 2.2, 8.6, 14) // benches
      pond.box(bx - 1.6, 2.2, 8.3, bx + 1.6, 3.4, 8.6, 14)
    }
    for (const [fx, fz] of [[-4, 8], [4, 9], [0, 11.5], [-9, -1], [9, 0]]) {
      for (let k = 0; k < 5; k++) pond.sphere(fx + Math.sin(k * 2.4) * 1.1, 1.5, fz + Math.cos(k * 2.4) * 1.1, 0.5, k % 2 ? 15 : 16, 2, 5)
    }
    const d2 = designRoot("Design2_Pond", PX, PZ)
    meshObj("Pond", d2.getSceneObject(), pond, 3, this.parkMat)
    this.designs.push(d2)

    // --- "someone else's" dream: a little beach (fades in when the person steps into that circle)
    const beach = new Geo()
    beach.disc(0, 0.9, 0, 8.2, 20, 19, 0)
    beach.edisc(3.6, 0.95, -3.4, 4.2, 3.3, 14, 17, 0)
    beach.annulus(3.6, 0.93, -3.4, 3.4, 4.0, 14, 34, 0.12)
    const palm = (x: number, z: number, lean: number, h: number): void => {
      let lx = x, ly = 0.9
      for (let i = 1; i <= 5; i++) {
        const u = i / 5
        const nx = x + lean * u * u * 3, ny = 0.9 + h * u
        tube(beach, lx, ly, z, nx, ny, z, 0.42 - u * 0.12, 14)
        lx = nx
        ly = ny
      }
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2 + 0.3
        const mx = lx + Math.cos(a) * 2.0, mz = z + Math.sin(a) * 2.0
        tube(beach, lx, ly, z, mx, ly + 0.7, mz, 0.34, 12)
        tube(beach, mx, ly + 0.7, mz, lx + Math.cos(a) * 4.0, ly - 1.0, z + Math.sin(a) * 4.0, 0.26, k % 2 ? 12 : 13)
      }
      beach.sphere(lx + 0.3, ly - 0.45, z + 0.2, 0.36, 14, 2, 5)
      beach.sphere(lx - 0.3, ly - 0.5, z - 0.1, 0.36, 14, 2, 5)
    }
    palm(-4.5, -3.5, 1.2, 8.5)
    palm(5.6, 2.8, -1.0, 7.2)
    beach.cyl(-3.4, 0.9, 3.6, 0.12, 0.12, 5.2, 5, 18) // parasol
    beach.cyl(-3.4, 5.0, 3.6, 2.9, 0, 1.3, 10, 15)
    beach.box(-6.6, 1.1, 1.8, -4.8, 1.5, 4.4, 1) // deck chair
    beach.quad(-6.6, 1.5, 1.8, -4.8, 1.5, 1.8, -4.8, 3.4, 0.9, -6.6, 3.4, 0.9, 1, 1)
    beach.quad(1.6, 0.96, 3.8, 4.0, 0.96, 3.8, 4.0, 0.96, 6.4, 1.6, 0.96, 6.4, 24, 0) // towel
    beach.sphere(3.2, 1.6, 1.2, 0.7, 16, 3, 7) // beach ball
    beach.sphere(-1.5, 1.2, -6.5, 0.6, 1, 2, 5) // shells
    beach.sphere(0.6, 1.15, -6.8, 0.45, 0, 2, 5)
    const otherSo = sObj("OtherDream_Beach", this.diorama)
    this.other = otherSo.getTransform()
    this.other.setLocalPosition(new vec3(OX, 0, OZ))
    meshObj("Beach", otherSo, beach, 3, this.otherMat)
    otherSo.enabled = false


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
    this.ring2 = new Sprite(this.diorama, "Ring2", ringTex, 1, new vec4(1, 1, 1, 0), 0)
    const r2t = this.ring2.so.getTransform()
    r2t.setLocalPosition(new vec3(OX, 1.5, OZ))
    r2t.setLocalRotation(quat.fromEulerAngles(-Math.PI * 0.5, 0.7, 0))
    r2t.setLocalScale(new vec3(RING_S, RING_S, 1))
    this.ring2.visual.setRenderOrder(21)
    this.ring2.so.enabled = false
    // swipe indicator above the person + name tag above "someone else's" circle
    this.idxText = makeText(this.diorama, "SwipeIdx", 56, new vec4(0.97, 0.92, 0.85, 1), Rect.create(-14, 14, -3, 3), 0)
    this.idxText.getSceneObject().getTransform().setLocalPosition(new vec3(PX, 13.5, PZ + 1))
    this.idxText.depthTest = false
    this.idxText.setRenderOrder(31)
    this.idxText.text = "\u2039  1 / 3  \u203a"
    this.idxShown = 0
    const nameSo = sObj("NameTag", this.diorama)
    nameSo.getTransform().setLocalPosition(new vec3(OX, 11.5, OZ + 1))
    this.nameBg = new Sprite(nameSo, "NameBg", glowTex, 1, new vec4(0.12, 0.12, 0.3, 0), 0)
    this.nameBg.so.getTransform().setLocalScale(new vec3(34, 10, 1))
    this.nameBg.visual.setRenderOrder(30)
    this.nameText = makeText(nameSo, "NameText", 50, new vec4(0.97, 0.9, 1, 1), Rect.create(-18, 18, -3, 3), 0.3)
    this.nameText.text = "" // 12-11 Nigel: the voice says it
    this.nameText.depthTest = false
    this.nameText.setRenderOrder(31)
    this.setTextAlpha(this.idxText, 0)
    this.setTextAlpha(this.nameText, 0)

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
    this.subtitle.text = "" // 12-11 Nigel: the voice says it, no subtitle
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
    // one SpriteBatch per cloud texture (clouds + wisps share it): assign slots first, then build
    const bc = [0, 0, 0]
    for (let k = 0; k < N_CLOUD; k++) {
      this.cBat.push(k % 3)
      this.cSlot.push(bc[k % 3]++)
    }

    // x, y, z, size: wisps below / beside the island (stay after the title clouds blow away)
    this.wispBase = [-42, -14, 24, 34, 42, -16, 26, 38, -16, -34, 30, 30, 18, -24, -24, 50]
    for (let k = 0; k < N_WISP; k++) {
      this.wBat.push((k + 1) % 3)
      this.wSlot.push(bc[(k + 1) % 3]++)
    }
    for (let b = 0; b < 3; b++) {
      this.cbatch.push(new SpriteBatch(this.root, "CloudBatch" + b, cloudTex[b], new vec4(1, 1, 1, 0), bc[b], 39))
    }

    // --- outro: dream glow + texts
    this.glow = new Sprite(this.root, "DreamGlow", glowTex, 1, new vec4(0.66, 0.55, 0.85, 0), 0)
    this.glow.so.getTransform().setLocalPosition(new vec3(0, 18, 0))
    this.glow.visual.setRenderOrder(25)
    this.glow.so.enabled = false
    const txtSo = sObj("TurnTexts", this.root)
    txtSo.getTransform().setLocalPosition(new vec3(0, 30, 16))
    this.turnText = makeText(txtSo, "Turn", 110, new vec4(0.97, 0.92, 0.85, 1), Rect.create(-45, 45, -5, 6), 0.3)
    this.turnText.text = "Your turn!"
    this.turnText.depthTest = false
    this.turnText.setRenderOrder(45)
    this.sayText = makeText(txtSo, "Say", 64, new vec4(0.9, 0.84, 1, 1), Rect.create(-50, 50, -10, 5), 0.3)
    this.sayText.text = "Say “I dream of …”\nthen look up for the photo"
    this.sayText.depthTest = false
    this.sayText.setRenderOrder(45)
    this.sayText.getSceneObject().getTransform().setLocalPosition(new vec3(0, -10, 0.3))
    this.hint = makeText(this.root, "SkipHint", 48, new vec4(0.9, 0.85, 1, 1), Rect.create(-35, 35, -2.5, 2.5), 0)
    this.hint.text = "" // the controller shows a fading "Pinch and hold to skip the intro" caption
    this.hint.depthTest = false
    this.hint.setRenderOrder(45)
    this.hint.getSceneObject().getTransform().setLocalPosition(new vec3(0, -4, 36))
    this.setTextAlpha(this.turnText, 0)
    this.setTextAlpha(this.sayText, 0)
    this.setTextAlpha(this.hint, 0)
    // cache base local transforms for the text transitions (TX_* order)
    this.texts = [this.subtitle, this.bubbleText, this.idxText, this.nameText, this.turnText, this.sayText, this.hint]
    this.textT = []
    this.textBP = []
    this.textBS = []
    for (const tx of this.texts) {
      const tr = tx.getSceneObject().getTransform()
      const p = tr.getLocalPosition()
      const s = tr.getLocalScale()
      this.textT.push(tr)
      this.textBP.push(p.x, p.y, p.z)
      this.textBS.push(s.x, s.y, s.z)
    }

    // --- sparkle pool
    // one mesh, GPU camera-facing star glints (WP_Particles mode 3)
    this.glints = new CpuGlints(this.root, "Sparks", GLINT_MAT, N_SPARK, 44)
    for (let k = 0; k < N_SPARK; k++) {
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
