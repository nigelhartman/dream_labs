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
