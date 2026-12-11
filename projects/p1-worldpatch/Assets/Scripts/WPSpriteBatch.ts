// Many same-texture quads in ONE mesh = one draw call (instead of one RenderMeshVisual per sprite).
// The CPU rewrites a small vertex buffer per frame (n * 4 verts); hidden quads collapse to zero size.
// Per-quad fade = size (the sprite material has one colour for the whole batch); batch alpha via setAlpha().
import {getQuadMesh} from "./WPSpriteKit"

const SPRITE_MAT: Material = requireAsset("../WorldPatch/Materials/WP_Sprite.mat") as Material

const FLOATS = 5 // position xyz + uv

export class SpriteBatch {
  readonly so: SceneObject
  readonly material: Material
  private mb: MeshBuilder
  private v: number[]
  private n: number
  private color: vec4
  private dirty = true

  constructor(parent: SceneObject, name: string, tex: Texture, color: vec4, count: number, renderOrder: number) {
    this.n = count
    this.v = new Array(count * 4 * FLOATS).fill(0)
    for (let i = 0; i < count; i++) {
      const o = i * 4 * FLOATS
      const uv = [0, 0, 1, 0, 1, 1, 0, 1]
      for (let c = 0; c < 4; c++) {
        this.v[o + c * FLOATS + 3] = uv[c * 2]
        this.v[o + c * FLOATS + 4] = uv[c * 2 + 1]
      }
    }
    this.mb = new MeshBuilder([
      {name: "position", components: 3},
      {name: "texture0", components: 2}
    ])
    this.mb.topology = MeshTopology.Triangles
    this.mb.indexType = MeshIndexType.UInt16
    this.mb.appendVerticesInterleaved(this.v)
    const idx: number[] = []
    for (let i = 0; i < count; i++) {
      const b = i * 4
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3)
    }
    this.mb.appendIndices(idx)
    this.mb.updateMesh()
    this.so = global.scene.createSceneObject(name)
    this.so.setParent(parent)
    const vis = this.so.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    vis.mesh = this.mb.getMesh()
    vis.setRenderOrder(renderOrder)
    this.material = SPRITE_MAT.clone()
    this.material.mainPass.baseTex = tex
    this.material.mainPass.depthTest = true
    this.material.mainPass.depthWrite = false
    this.color = new vec4(color.x, color.y, color.z, color.w)
    this.material.mainPass.baseColor = this.color
    vis.mainMaterial = this.material
    void getQuadMesh // (same UV convention as the shared quad)
  }

  /** Quad i centred at (x, y, z) in the parent's local space, facing +Z (like a Sprite), `size` cm wide. */
  set(i: number, x: number, y: number, z: number, size: number, height: number = size): void {
    const h = size * 0.5
    const hh = height * 0.5
    const o = i * 4 * FLOATS
    const v = this.v
    v[o] = x - h; v[o + 1] = y - hh; v[o + 2] = z
    v[o + 5] = x + h; v[o + 6] = y - hh; v[o + 7] = z
    v[o + 10] = x + h; v[o + 11] = y + hh; v[o + 12] = z
    v[o + 15] = x - h; v[o + 16] = y + hh; v[o + 17] = z
    this.dirty = true
  }

  hide(i: number): void {
    const o = i * 4 * FLOATS
    if (this.v[o] === 0 && this.v[o + 5] === 0 && this.v[o + 11] === 0) return
    for (let c = 0; c < 4; c++) {
      this.v[o + c * FLOATS] = 0
      this.v[o + c * FLOATS + 1] = 0
      this.v[o + c * FLOATS + 2] = 0
    }
    this.dirty = true
  }

  setAlpha(a: number): void {
    if (this.color.w === a) return
    this.color.w = a
    this.material.mainPass.baseColor = this.color
  }

  /** Upload once per frame after all set()/hide() calls. */
  commit(): void {
    if (!this.dirty) return
    this.dirty = false
    const cnt = this.mb.getVerticesCount()
    if (cnt > 0) this.mb.eraseVertices(0, cnt)
    this.mb.appendVerticesInterleaved(this.v)
    this.mb.updateMesh()
  }

  get count(): number {
    return this.n
  }
}
