// Generates small white/grey RGBA sprites for WPDreamLife (tinted at runtime by the palette).
// usage: node gen-life-sprites.js <outDir>
const fs = require("fs")
const path = require("path")
const zlib = require("zlib")

const out = process.argv[2]
if (!out) throw new Error("outDir required")

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(buf) {
  let c = 0xffffffff
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
function png(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h)
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw, {level: 9})),
    chunk("IEND", Buffer.alloc(0))
  ])
}

const clamp = (x) => Math.max(0, Math.min(1, x))
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

/** fn(x, y) -> [alpha, lum], x,y in -1..1 (y up, aspect-corrected on x). 4x4 supersampling. */
function render(name, w, h, fn) {
  const S = 4
  const buf = Buffer.alloc(w * h * 4)
  const asp = w / h
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      let a = 0
      let l = 0
      for (let sy = 0; sy < S; sy++) {
        for (let sx = 0; sx < S; sx++) {
          const x = (((px + (sx + 0.5) / S) / w) * 2 - 1) * asp
          const y = 1 - ((py + (sy + 0.5) / S) / h) * 2
          const [sa, sl] = fn(x, y)
          a += clamp(sa)
          l += clamp(sa) * clamp(sl)
        }
      }
      a /= S * S
      const lum = a > 0 ? clamp(l / (S * S) / a) : 0
      // soft border so glows never end in a hard square edge
      const bu = Math.min(px + 0.5, w - px - 0.5) / w
      const bv = Math.min(py + 0.5, h - py - 0.5) / h
      a *= smooth(0, 0.1, bu) * smooth(0, 0.1, bv)
      const i = (py * w + px) * 4
      const v = Math.round(lum * 255)
      buf[i] = v
      buf[i + 1] = v
      buf[i + 2] = v
      buf[i + 3] = Math.round(a * 255)
    }
  }
  const file = path.join(out, name + ".png")
  fs.writeFileSync(file, png(w, h, buf))
  console.log(file, fs.statSync(file).size + " B")
}

// 4-point twinkle star with a soft halo and faint diagonal rays
render("life_star", 128, 128, (x, y) => {
  const r2 = x * x + y * y
  const core = Math.exp(-r2 / 0.006)
  const ray = (u, v, len, th) => Math.exp(-((v / (th * (1 - Math.min(1, Math.abs(u) / len)) + 1e-4)) ** 2)) * (1 - smooth(0, len, Math.abs(u)))
  const main = Math.max(ray(x, y, 0.95, 0.07), ray(y, x, 0.95, 0.07))
  const dx = (x + y) * Math.SQRT1_2
  const dy = (x - y) * Math.SQRT1_2
  const diag = 0.45 * Math.max(ray(dx, dy, 0.45, 0.05), ray(dy, dx, 0.45, 0.05))
  const halo = 0.35 * Math.exp(-r2 / 0.06)
  return [core + main + diag + halo, 1]
})

// Heart with a soft glow and a highlight on the upper-left lobe
render("life_heart", 96, 96, (x, y) => {
  const X = x * 1.45
  const Y = y * 1.45 + 0.2
  const f = Math.pow(X * X + Y * Y - 1, 3) - X * X * Y * Y * Y
  const inside = f <= 0 ? 1 : 0
  const glow = 0.28 * Math.exp(-Math.max(0, f) * 6)
  const hl = Math.exp(-(((x + 0.32) / 0.2) ** 2 + ((y - 0.25) / 0.14) ** 2))
  const lum = 0.8 + 0.2 * (1 - (y + 1) / 2) * 0 + 0.2 * hl
  return inside ? [1, Math.min(1, lum - 0.12 * (1 - y) * 0.5)] : [glow, 1]
})

// Leaf with stem, midrib and veins (64x96)
render("life_leaf", 64, 96, (x, y) => {
  const t = (y + 0.85) / 1.75 // 0 at the base, 1 at the tip
  let a = 0
  let lum = 0.95
  if (t >= 0 && t <= 1) {
    const half = 0.56 * Math.pow(Math.sin(Math.PI * t), 0.85) * (1.05 - 0.25 * t)
    a = 1 - smooth(half - 0.04, half + 0.01, Math.abs(x))
    const rib = 1 - smooth(0.015, 0.035, Math.abs(x))
    const vv = (y - Math.abs(x) * 0.9) * 5.5
    const vein = (1 - smooth(0.04, 0.12, Math.abs(vv - Math.round(vv)))) * smooth(0.04, 0.1, Math.abs(x))
    lum = 0.95 - 0.12 * Math.abs(x) / Math.max(0.05, half) - 0.28 * rib - 0.18 * vein
  }
  if (y < -0.8 && y > -0.98 && Math.abs(x + (y + 0.8) * 0.15) < 0.025) {
    a = 1
    lum = 0.6
  }
  return [a, lum]
})

// Rain streak (16x128): bright head at the bottom, fading tail
render("life_rain", 16, 128, (x, y) => {
  const head = (1 - y) / 2 // 1 at the bottom
  const w = 0.12 + 0.08 * head
  return [(1 - smooth(w * 0.3, w, Math.abs(x))) * Math.pow(head, 1.6), 1]
})

// Glowing jellyfish: translucent bell with bright rim, wavy tentacles (96x128)
render("life_jelly", 96, 128, (x, y) => {
  let a = 0.22 * Math.exp(-(x * x + (y - 0.3) * (y - 0.3)) / 0.25) // glow
  let lum = 1
  const by = y - 0.25
  const bellR = (x / 0.62) ** 2 + (Math.max(0, by) / 0.55) ** 2
  const skirt = by > -0.1 + 0.04 * Math.sin(x * 22)
  if (bellR < 1 && skirt) {
    const rim = smooth(0.55, 1, bellR)
    a = Math.max(a, 0.5 + 0.45 * rim)
    lum = 0.85 + 0.15 * rim
    const core = Math.exp(-((x / 0.25) ** 2 + ((by - 0.18) / 0.18) ** 2))
    a = Math.max(a, 0.5 + 0.4 * core)
  }
  for (let i = 0; i < 5; i++) {
    const x0 = -0.4 + i * 0.2
    const ty = y - 0.15
    if (ty > 0 || ty < -1.05) continue
    const k = -ty / 1.05 // 0 top, 1 bottom
    const tx = x0 * (1 - 0.3 * k) + 0.07 * Math.sin(ty * 9 + i * 1.7)
    const th = 0.035 * (1 - 0.7 * k)
    const ta = (1 - smooth(th * 0.4, th, Math.abs(x - tx))) * (1 - smooth(0.6, 1, k)) * 0.8
    if (ta > a) {
      a = ta
      lum = 0.9
    }
  }
  return [a, lum]
})

// Paper lantern: glowing barrel body with ribs, dark caps, outer glow (64x96)
render("life_lantern", 64, 96, (x, y) => {
  let a = 0.3 * Math.exp(-(x * x / 0.3 + y * y / 0.45))
  let lum = 1
  const bodyH = 0.62
  if (Math.abs(y) < bodyH) {
    const half = 0.5 * Math.sqrt(1 - (y / (bodyH + 0.12)) ** 2)
    if (Math.abs(x) < half) {
      const core = Math.exp(-(x * x / 0.06 + y * y / 0.15))
      const u = x / half
      const rib = 1 - smooth(0.02, 0.07, Math.abs(Math.abs(u) - 0.55))
      a = 1
      lum = 0.72 + 0.28 * core - 0.12 * rib
    }
  }
  const cap = (Math.abs(y - 0.68) < 0.07 || Math.abs(y + 0.68) < 0.07) && Math.abs(x) < 0.2
  if (cap) {
    a = 1
    lum = 0.45
  }
  if (y < -0.75 && y > -0.95 && Math.abs(x) < 0.02) {
    a = 0.8
    lum = 0.7
  }
  return [a, lum]
})

// Butterfly with patterned wings: darker border, veins, bright eyespots (128x128)
render("life_butterfly", 128, 128, (x, y) => {
  const ax = Math.abs(x)
  const ell = (cx, cy, rx, ry, rot) => {
    const c = Math.cos(rot)
    const s = Math.sin(rot)
    const dx = ax - cx
    const dy = y - cy
    const u = (dx * c + dy * s) / rx
    const v = (-dx * s + dy * c) / ry
    return u * u + v * v
  }
  const up = ell(0.45, 0.3, 0.46, 0.55, 0.5)
  const lo = ell(0.3, -0.38, 0.3, 0.4, -0.3)
  const body = (x / 0.05) ** 2 + (y / 0.6) ** 2
  if (body < 1) return [1, 0.4]
  const ant = ax < 0.3 && y > 0.55 && Math.abs(y - 0.55 - ax * 1.3) < 0.025
  if (ant) return [1, 0.4]
  const d = Math.min(up, lo)
  if (d >= 1) return [0, 0]
  const edge = smooth(0.62, 0.8, d)
  const ang = Math.atan2(y, ax)
  const vein = (1 - smooth(0.03, 0.09, Math.abs(Math.sin(ang * 6)))) * smooth(0.1, 0.3, Math.sqrt(x * x + y * y))
  const eye = Math.sqrt((ax - 0.55) ** 2 + (y - 0.42) ** 2)
  const eyespot = 1 - smooth(0.06, 0.09, eye)
  const eyering = (1 - smooth(0.1, 0.13, eye)) * (1 - eyespot)
  let lum = 0.98 - 0.35 * edge - 0.18 * vein - 0.35 * eyering
  lum = Math.max(lum, eyespot)
  return [1 - smooth(0.93, 1, d), lum]
})
