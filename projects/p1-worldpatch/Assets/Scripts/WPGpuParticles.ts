import {WPStyle} from "./WPStyle"
// GPU particle field: N quads in ONE static mesh (= one draw call). The CPU builds the mesh once; the shader
// graph (WP_Particles / WP_Leaves) moves, orients and draws every particle from its index (uv.x = 2*i + u).
// Per frame the CPU only writes two uniforms (live, show). Vertex positions only define the culling bounds.
const FLOATS = 5

export class GpuParticles {
  readonly so: SceneObject
  readonly material: Material
  private show = new vec4(0, 0, 0, 0)

  /**
   * @param mat     WP_Particles.mat (modes 0 glints, 1 orb swarm, 2 clouds) or WP_Leaves.mat
   * @param count   particles (each = 2 triangles)
   * @param boundCm half-size of the culling box around the object origin (must contain every particle)
   */
  constructor(parent: SceneObject, name: string, mat: Material, count: number, mode: number, boundCm: number, renderOrder: number) {
    const v: number[] = []
    const idx: number[] = []
    for (let i = 0; i < count; i++) {
      // corners spread over the bounds box so the mesh AABB covers the whole animated volume
      const corners = [
        [-boundCm, -boundCm, -boundCm, 0, 0],
        [boundCm, -boundCm, boundCm, 1, 0],
        [boundCm, boundCm * 2, boundCm, 1, 1],
        [-boundCm, boundCm * 2, -boundCm, 0, 1]
      ]
      for (const c of corners) v.push(c[0], c[1], c[2], 2 * i + c[3], c[4])
      const b = i * 4
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3)
    }
    const mb = new MeshBuilder([
      {name: "position", components: 3},
      {name: "texture0", components: 2}
    ])
    mb.topology = MeshTopology.Triangles
    mb.indexType = MeshIndexType.UInt16
    mb.appendVerticesInterleaved(v)
    mb.appendIndices(idx)
    mb.updateMesh()
    this.so = global.scene.createSceneObject(name)
    this.so.setParent(parent)
    const vis = this.so.createComponent("Component.RenderMeshVisual") as RenderMeshVisual
    vis.mesh = mb.getMesh()
    vis.setRenderOrder(renderOrder)
    this.material = mat.clone()
    vis.mainMaterial = this.material
    this.material.mainPass.live = mode
    this.material.mainPass.show = this.show
    void FLOATS
  }

  /** alpha 0..1 (0 = collapsed, costs only the vertex pass), radius cm, height cm or energy, seed */
  set(alpha: number, radius: number, z: number, seed: number = this.show.w): void {
    const base = seed < 0 ? -seed - 0.01 : seed
    seed = WPStyle.comic ? base : -base - 0.01 // shader: seed < 0 = classic dreamy palette, >= 0 = comic light + white ink
    if (this.show.x === alpha && this.show.y === radius && this.show.z === z && this.show.w === seed) return
    this.show.x = alpha
    this.show.y = radius
    this.show.z = z
    this.show.w = seed
    this.material.mainPass.show = this.show
    this.so.enabled = alpha > 0.001
  }

  setMode(mode: number): void {
    this.material.mainPass.live = mode
  }
}

/**
 * CPU-driven glints (WP_Particles mode 3): `count` quads in ONE mesh. All 4 verts of quad i sit at the particle
 * centre (parent local space); the shader camera-faces + sizes each quad from uv (uv.x = 2*i + u, uv.y = v + 2*round(size*8))
 * and draws an additive star glint. size 0 = hidden. The CPU rewrites the small vertex buffer once per frame (commit).
 */
export class CpuGlints {
  readonly so: SceneObject
  readonly material: Material
  private mb: MeshBuilder
  private v: number[]
  private n: number
  private show = new vec4(0, 0, 0, 0)
  private dirty = true

  constructor(parent: SceneObject, name: string, mat: Material, count: number, renderOrder: number) {
    this.n = count
    this.v = new Array(count * 4 * FLOATS).fill(0)
    const us = [0, 1, 1, 0]
    const vs = [0, 0, 1, 1]
    for (let i = 0; i < count; i++) {
      for (let c = 0; c < 4; c++) {
        const o = (i * 4 + c) * FLOATS
        this.v[o + 3] = 2 * i + us[c]
        this.v[o + 4] = vs[c]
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
    this.material = mat.clone()
    vis.mainMaterial = this.material
    this.material.mainPass.live = 3
    this.material.mainPass.show = this.show
  }

  /** Glint i centred at (x, y, z) in the parent's local space, `size` cm (0 hides it). */
  set(i: number, x: number, y: number, z: number, size: number): void {
    const q = Math.round(size * 8)
    const v = this.v
    const o = i * 4 * FLOATS
    for (let c = 0; c < 4; c++) {
      const p = o + c * FLOATS
      v[p] = x
      v[p + 1] = y
      v[p + 2] = z
      v[p + 4] = (c >= 2 ? 1 : 0) + 2 * q
    }
    this.dirty = true
  }

  hide(i: number): void {
    const o = i * 4 * FLOATS
    const v = this.v
    if (v[o + 4] === 0 && v[o] === 0 && v[o + 1] === 0 && v[o + 2] === 0) return
    for (let c = 0; c < 4; c++) {
      const p = o + c * FLOATS
      v[p] = 0
      v[p + 1] = 0
      v[p + 2] = 0
      v[p + 4] = c >= 2 ? 1 : 0
    }
    this.dirty = true
  }

  setAlpha(a: number): void {
    const w = WPStyle.comic ? 0 : -0.01 // Style switch (see GpuParticles.set)
    if (this.show.x === a && this.show.w === w) return
    this.show.x = a
    this.show.w = w
    this.material.mainPass.show = this.show
  }

  /** Upload once per frame after all set()/hide() calls (only when something changed). */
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
