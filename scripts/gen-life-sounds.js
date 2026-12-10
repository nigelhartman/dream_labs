// Generates the short, soft "dream life" sounds for p1-worldpatch (WPDreamLife.soundFor picks one per dream).
// 16 kHz mono 16-bit WAV, 2.5 s, ~80 KB each, peak -8 dB, soft fade in/out.
// usage: node scripts/gen-life-sounds.js projects/p1-worldpatch/Assets/GeneratedSFX
const fs = require("fs")
const path = require("path")

const out = process.argv[2]
if (!out) throw new Error("outDir required")

const SR = 16000
const DUR = 2.5
const N = Math.floor(SR * DUR)
let seed = 12345
const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) // deterministic
const noise = () => rand() * 2 - 1

function wav(name, samples) {
  // fade in 30 ms / out 400 ms, normalize to -8 dB peak
  let peak = 1e-6
  for (let i = 0; i < N; i++) {
    const fi = Math.min(1, i / (0.03 * SR))
    const fo = Math.min(1, (N - i) / (0.4 * SR))
    samples[i] *= fi * fo
    peak = Math.max(peak, Math.abs(samples[i]))
  }
  const g = 0.4 / peak
  const buf = Buffer.alloc(44 + N * 2)
  buf.write("RIFF", 0)
  buf.writeUInt32LE(36 + N * 2, 4)
  buf.write("WAVEfmt ", 8)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(SR, 24)
  buf.writeUInt32LE(SR * 2, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write("data", 36)
  buf.writeUInt32LE(N * 2, 40)
  for (let i = 0; i < N; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i] * g)) * 32767), 44 + i * 2)
  const file = path.join(out, name + ".wav")
  fs.writeFileSync(file, buf)
  console.log(file, buf.length + " B")
}

/** Adds a decaying inharmonic bell at time t (s). */
function bell(s, t, f, amp, decay) {
  const parts = [[1, 1], [2.76, 0.4], [5.4, 0.15]]
  for (let i = Math.floor(t * SR); i < N; i++) {
    const x = i / SR - t
    const env = Math.exp(-x / decay) * Math.min(1, x / 0.004)
    if (env < 1e-4) break
    for (const [m, a] of parts) s[i] += amp * a * env * Math.sin(2 * Math.PI * f * m * x)
  }
}

// chime: soft pentatonic wind-chime strikes
{
  const s = new Float32Array(N)
  const notes = [1046.5, 1174.7, 1318.5, 1568, 1760, 2093]
  const times = [0.02, 0.28, 0.5, 0.85, 1.1, 1.45]
  times.forEach((t, k) => bell(s, t, notes[Math.floor(rand() * notes.length)], 0.6 - k * 0.05, 0.9))
  wav("life_chime", s)
}

// birds: two short phrases of upward chirps
{
  const s = new Float32Array(N)
  const chirp = (t, f0, f1, len) => {
    for (let i = Math.floor(t * SR); i < Math.floor((t + len) * SR) && i < N; i++) {
      const x = (i / SR - t) / len
      const f = f0 + (f1 - f0) * x * x
      const env = Math.sin(Math.PI * x)
      s[i] += env * Math.sin(2 * Math.PI * f * (i / SR)) * (0.8 + 0.2 * Math.sin(2 * Math.PI * 60 * (i / SR)))
    }
  }
  for (const [t, k] of [[0.1, 0], [0.22, 1], [0.34, 2], [1.0, 0], [1.1, 1], [1.2, 1], [1.33, 2]]) chirp(t, 2400 + k * 250, 3800 + k * 200, 0.08)
  wav("life_birds", s)
}

// rain: filtered noise bed + droplet ticks
{
  const s = new Float32Array(N)
  let lp = 0
  let prev = 0
  for (let i = 0; i < N; i++) {
    lp += 0.35 * (noise() - lp)
    const hp = lp - prev
    prev = lp
    s[i] = 0.5 * hp + 0.15 * lp
  }
  for (let d = 0; d < 60; d++) bell(s, rand() * DUR, 1500 + rand() * 2500, 0.08, 0.015)
  wav("life_rain", s)
}

// wind: noise through a slowly sweeping low-pass, with swells
{
  const s = new Float32Array(N)
  let lp = 0
  for (let i = 0; i < N; i++) {
    const x = i / SR
    const a = 0.02 + 0.05 * (0.5 + 0.5 * Math.sin(2 * Math.PI * 0.6 * x))
    lp += a * (noise() - lp)
    s[i] = lp * (0.6 + 0.4 * Math.sin(2 * Math.PI * 0.4 * x + 1))
  }
  // a few leaf rustles
  for (let r = 0; r < 5; r++) {
    const t = 0.3 + rand() * 1.6
    for (let i = Math.floor(t * SR); i < Math.floor((t + 0.12) * SR); i++) s[i] += 0.08 * noise() * Math.sin(Math.PI * (i / SR - t) / 0.12)
  }
  wav("life_wind", s)
}

// bubbles: rising blips
{
  const s = new Float32Array(N)
  for (let b = 0; b < 12; b++) {
    const t = 0.05 + rand() * 1.8
    const f0 = 250 + rand() * 300
    const len = 0.05 + rand() * 0.05
    let ph = 0
    for (let i = Math.floor(t * SR); i < Math.floor((t + len) * SR) && i < N; i++) {
      const x = (i / SR - t) / len
      ph += (2 * Math.PI * f0 * (1 + 2.5 * x)) / SR
      s[i] += 0.6 * Math.sin(ph) * Math.sin(Math.PI * x)
    }
  }
  wav("life_bubbles", s)
}

// crackle: low warm rumble + random pops
{
  const s = new Float32Array(N)
  let lp = 0
  for (let i = 0; i < N; i++) {
    lp += 0.02 * (noise() - lp)
    s[i] = 0.6 * lp
  }
  for (let p = 0; p < 45; p++) {
    const t = rand() * DUR
    const len = 0.002 + rand() * 0.006
    const a = 0.2 + rand() * 0.5
    for (let i = Math.floor(t * SR); i < Math.floor((t + len) * SR) && i < N; i++) s[i] += a * noise() * (1 - (i / SR - t) / len)
  }
  wav("life_crackle", s)
}
