// WorldPatch sprite helpers: procedural soft textures + textured quads.
// Everything is built once at startup; nothing here is called per frame.

const SPRITE_MAT: Material = requireAsset("../WorldPatch/Materials/WP_Sprite.mat") as Material

export type RadialProfile = (r: number, a01: number) => number

/** Builds a white, premultiplied RGBA texture whose alpha follows `profile(r)`, r = 0 (centre) .. 1 (edge). */
export function makeRadialTexture(size: number, profile: RadialProfile): Texture {
  const tex = ProceduralTextureProvider.createWithFormat(size, size, TextureFormat.RGBA8Unorm)
  const px = new Uint8Array(size * size * 4)
  const half = size * 0.5
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5 - half) / half
      const dy = (y + 0.5 - half) / half
      const r = Math.sqrt(dx * dx + dy * dy)
      const ang = (Math.atan2(dy, dx) / (2 * Math.PI) + 1) % 1
      let a = r >= 1 ? 0 : profile(r, ang)
      a = Math.max(0, Math.min(1, a))
      const v = Math.round(a * 255)
      const i = (y * size + x) * 4
      px[i] = v
      px[i + 1] = v
      px[i + 2] = v
      px[i + 3] = v
    }
  }
  ;(tex.control as ProceduralTextureProvider).setPixels(0, 0, size, size, px)
  return tex
}

function smooth(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}

/** Lazily created shared textures. */
export class SpriteTextures {
  private static _disc: Texture
  private static _glow: Texture
  private static _ring: Texture
  private static _rounded: Texture

  /** Antialiased solid disc with a subtle bright core. */
  static get disc(): Texture {
    if (!this._disc) this._disc = makeRadialTexture(128, (r) => (1 - smooth(0.9, 0.98, r)) * (0.82 + 0.18 * (1 - r)))
    return this._disc
  }
  /** Soft gaussian-ish halo. */
  static get glow(): Texture {
    if (!this._glow) this._glow = makeRadialTexture(128, (r) => Math.pow(1 - r, 2.2))
    return this._glow
  }
  /** Thin ring near the edge. */
  static get ring(): Texture {
    if (!this._ring) this._ring = makeRadialTexture(128, (r) => smooth(0.8, 0.86, r) * (1 - smooth(0.92, 0.98, r)))
    return this._ring
  }
  private static _arc: Texture
  /** Ring with an angular fade (comet tail) - spins visibly. */
  static get arc(): Texture {
    if (!this._arc) this._arc = makeRadialTexture(128, (r, a) => smooth(0.78, 0.84, r) * (1 - smooth(0.93, 0.99, r)) * Math.pow(a, 1.6))
    return this._arc
  }
  /** Soft rounded square-ish blob used for the flash. */
  static get softRect(): Texture {
    if (!this._rounded) this._rounded = makeRadialTexture(64, (r) => 1 - smooth(0.55, 1.0, r))
    return this._rounded
  }
}

let quadMesh: RenderMesh = null

/** Unit quad (1x1, centred, facing +Z) with uvs. */
export function getQuadMesh(): RenderMesh {
  if (quadMesh) return quadMesh
  const mb = new MeshBuilder([
    {name: "position", components: 3},
    {name: "normal", components: 3},
    {name: "texture0", components: 2}
  ])
  mb.topology = MeshTopology.Triangles
  mb.indexType = MeshIndexType.UInt16
  mb.appendVerticesInterleaved([
    -0.5, -0.5, 0, 0, 0, 1, 0, 0,
    0.5, -0.5, 0, 0, 0, 1, 1, 0,
    0.5, 0.5, 0, 0, 0, 1, 1, 1,
    -0.5, 0.5, 0, 0, 0, 1, 0, 1
  ])
  mb.appendIndices([0, 1, 2, 0, 2, 3])
  mb.updateMesh()
  quadMesh = mb.getMesh()
  return quadMesh
}

/** A textured, tinted quad. Keep the returned material to animate `baseColor` (reuse a vec4, no per-frame alloc). */
export class Sprite {
  readonly so: SceneObject
  readonly material: Material
  readonly visual: RenderMeshVisual
  private color: vec4

  constructor(parent: SceneObject, name: string, tex: Texture, sizeCm: number, color: vec4, z: number = 0) {
    this.so = global.scene.createSceneObject(name)
    this.so.setParent(parent)
    const t = this.so.getTransform()
    t.setLocalPosition(new vec3(0, 0, z))
    t.setLocalScale(new vec3(sizeCm, sizeCm, 1))
    this.visual = this.so.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    this.visual.mesh = getQuadMesh()
    this.material = SPRITE_MAT.clone()
    this.material.mainPass.baseTex = tex
    this.material.mainPass.depthTest = true
    this.material.mainPass.depthWrite = false
    this.visual.mainMaterial = this.material
    this.color = new vec4(color.x, color.y, color.z, color.w)
    this.material.mainPass.baseColor = this.color
  }

  /** Sets tint without allocating (mutates the cached vec4, then assigns). */
  setColor(r: number, g: number, b: number, a: number): void {
    this.color.x = r
    this.color.y = g
    this.color.z = b
    this.color.w = a
    this.material.mainPass.baseColor = this.color
  }

  setAlpha(a: number): void {
    this.color.w = a
    this.material.mainPass.baseColor = this.color
  }
}

/** Creates a world-space Text with sane Specs defaults. */
const HAND_FONT: Font = requireAsset("../Fonts/Pangolin.ttf") as Font

export function makeText(
  parent: SceneObject,
  name: string,
  size: number,
  color: vec4,
  rect: Rect,
  z: number = 0.2
): Text {
  const so = global.scene.createSceneObject(name)
  so.setParent(parent)
  so.getTransform().setLocalPosition(new vec3(0, 0, z))
  const t = so.createComponent("Component.Text") as Text
  if (HAND_FONT) t.font = HAND_FONT // hand-drawn comic lettering (Pangolin) for every lens text
  t.size = size
  t.depthTest = true
  t.layoutRect = rect
  t.horizontalOverflow = HorizontalOverflow.Wrap
  t.verticalOverflow = VerticalOverflow.Shrink
  t.horizontalAlignment = HorizontalAlignment.Center
  t.verticalAlignment = VerticalAlignment.Center
  t.textFill.color = color
  return t
}
