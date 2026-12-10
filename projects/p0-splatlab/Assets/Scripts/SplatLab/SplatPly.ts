/**
 * SplatPly: minimal binary_little_endian 3DGS .ply parser for Lens runtime (no deps).
 * Works with Apple SHARP output (extra elements after `vertex` are ignored) and standard INRIA layout.
 * Output buffers match GaussianSplattingAsset.createFromBuffers():
 *   positions xyz (file units, usually metres), scales xyz LINEAR (exp of stored log), rotations wxyz (normalised),
 *   colors rgba in 0..1 (rgb = 0.5 + SH_C0 * f_dc, a = sigmoid(opacity)).
 * Also returns the SHARP camera metadata if present.
 */
export interface ParsedSplats {
  count: number
  positions: Float32Array
  scales: Float32Array
  rotations: Float32Array
  colors: Float32Array
  intrinsic?: number[]   // 3x3 row-major (pixels)
  extrinsic?: number[]   // 4x4 row-major
  imageSize?: number[]   // [w, h]
}

const SH_C0 = 0.28209479177387814
/** Quaternion order handed to createFromBuffers. The d.ts says WXYZ, but get/setSplatRotations on
 *  file-loaded assets return XYZW; set true/false after the visual A/B test (see SPLATS-REPORT). */
export let ROT_XYZW = true
export function setRotXYZW(v: boolean) { ROT_XYZW = v }
const TYPE_SIZE: { [k: string]: number } = {
  char: 1, int8: 1, uchar: 1, uint8: 1, short: 2, int16: 2, ushort: 2, uint16: 2,
  int: 4, int32: 4, uint: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8,
}

interface Elem { name: string; count: number; props: { name: string; type: string; offset: number }[]; stride: number }

function readHeader(bytes: Uint8Array): { elems: Elem[]; bodyOffset: number } {
  // find "end_header\n"
  const max = Math.min(bytes.length, 65536)
  let hdr = ""
  let end = -1
  for (let i = 0; i < max; i++) {
    hdr += String.fromCharCode(bytes[i])
    if (bytes[i] === 10 && hdr.endsWith("end_header\n")) { end = i + 1; break }
  }
  if (end < 0) throw new Error("ply: no end_header")
  if (hdr.indexOf("binary_little_endian") < 0) throw new Error("ply: only binary_little_endian supported")
  const elems: Elem[] = []
  for (const line of hdr.split("\n")) {
    const p = line.trim().split(/\s+/)
    if (p[0] === "element") elems.push({ name: p[1], count: parseInt(p[2]), props: [], stride: 0 })
    else if (p[0] === "property") {
      if (p[1] === "list") throw new Error("ply: list props unsupported")
      const e = elems[elems.length - 1]
      e.props.push({ name: p[2], type: p[1], offset: e.stride })
      e.stride += TYPE_SIZE[p[1]]
    }
  }
  return { elems, bodyOffset: end }
}

export function parsePly3dgs(bytes: Uint8Array, maxSplats: number = 0): ParsedSplats {
  const { elems, bodyOffset } = readHeader(bytes)
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let off = bodyOffset
  let out: ParsedSplats = null
  const meta: { [k: string]: number[] } = {}
  for (const e of elems) {
    if (e.name === "vertex") {
      const po: { [k: string]: number } = {}
      for (const p of e.props) {
        if (p.type !== "float" && p.type !== "float32") throw new Error("ply: vertex prop " + p.name + " not float")
        po[p.name] = p.offset
      }
      const need = ["x", "y", "z", "f_dc_0", "f_dc_1", "f_dc_2", "opacity", "scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3"]
      for (const k of need) if (po[k] === undefined) throw new Error("ply: missing " + k)
      const step = maxSplats > 0 && e.count > maxSplats ? e.count / maxSplats : 1
      const n = step > 1 ? maxSplats : e.count
      const P = new Float32Array(n * 3), S = new Float32Array(n * 3), R = new Float32Array(n * 4), C = new Float32Array(n * 4)
      const ox = po.x, oy = po.y, oz = po.z, o0 = po.f_dc_0, o1 = po.f_dc_1, o2 = po.f_dc_2, oo = po.opacity
      const s0 = po.scale_0, s1 = po.scale_1, s2 = po.scale_2, r0 = po.rot_0, r1 = po.rot_1, r2 = po.rot_2, r3 = po.rot_3
      for (let j = 0; j < n; j++) {
        const i = step > 1 ? Math.floor(j * step) : j
        const b = off + i * e.stride
        P[j * 3] = dv.getFloat32(b + ox, true); P[j * 3 + 1] = dv.getFloat32(b + oy, true); P[j * 3 + 2] = dv.getFloat32(b + oz, true)
        S[j * 3] = Math.exp(dv.getFloat32(b + s0, true)); S[j * 3 + 1] = Math.exp(dv.getFloat32(b + s1, true)); S[j * 3 + 2] = Math.exp(dv.getFloat32(b + s2, true))
        const qw = dv.getFloat32(b + r0, true), qx = dv.getFloat32(b + r1, true), qy = dv.getFloat32(b + r2, true), qz = dv.getFloat32(b + r3, true)
        const ql = Math.sqrt(qw * qw + qx * qx + qy * qy + qz * qz) || 1
        if (ROT_XYZW) { R[j * 4] = qx / ql; R[j * 4 + 1] = qy / ql; R[j * 4 + 2] = qz / ql; R[j * 4 + 3] = qw / ql }
        else { R[j * 4] = qw / ql; R[j * 4 + 1] = qx / ql; R[j * 4 + 2] = qy / ql; R[j * 4 + 3] = qz / ql }
        const cr = 0.5 + SH_C0 * dv.getFloat32(b + o0, true), cg = 0.5 + SH_C0 * dv.getFloat32(b + o1, true), cb = 0.5 + SH_C0 * dv.getFloat32(b + o2, true)
        C[j * 4] = cr < 0 ? 0 : cr > 1 ? 1 : cr
        C[j * 4 + 1] = cg < 0 ? 0 : cg > 1 ? 1 : cg
        C[j * 4 + 2] = cb < 0 ? 0 : cb > 1 ? 1 : cb
        C[j * 4 + 3] = 1 / (1 + Math.exp(-dv.getFloat32(b + oo, true)))
      }
      out = { count: n, positions: P, scales: S, rotations: R, colors: C }
    } else if (e.props.length === 1 && e.count <= 64) {
      const p = e.props[0]
      const arr: number[] = []
      for (let i = 0; i < e.count; i++) {
        const b = off + i * e.stride
        switch (p.type) {
          case "float": case "float32": arr.push(dv.getFloat32(b, true)); break
          case "uint": case "uint32": arr.push(dv.getUint32(b, true)); break
          case "int": case "int32": arr.push(dv.getInt32(b, true)); break
          case "uchar": case "uint8": arr.push(dv.getUint8(b)); break
          default: break
        }
      }
      meta[e.name] = arr
    }
    off += e.count * e.stride
  }
  if (!out) throw new Error("ply: no vertex element")
  if (meta.intrinsic) out.intrinsic = meta.intrinsic
  if (meta.extrinsic) out.extrinsic = meta.extrinsic
  if (meta.image_size) out.imageSize = meta.image_size
  return out
}
