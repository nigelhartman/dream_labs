/**
 * SplatBurst: tiny pooled particle burst (no VFX graph) for patch transitions.
 * N small glowing spheres fly out from a point with a sideways bias (swipe direction), drift up, shrink and fade.
 * Pool is created once in onAwake (no per-frame allocation). Logs "[SPLAT burst]".
 */
@component
export class SplatBurst extends BaseScriptComponent {
  @input mesh: RenderMesh
  @input material: Material
  @input count: number = 60
  @input life: number = 1.1
  @input speed: number = 180.0
  @input size: number = 4.0
  @input color: vec4 = new vec4(0.55, 0.85, 1.0, 1.0)

  private objs: SceneObject[] = []
  private tr: Transform[] = []
  private vel: vec3[] = []
  private mat: Material
  private age = 999
  private active = false

  onAwake() {
    this.mat = this.material.clone()
    for (let i = 0; i < this.count; i++) {
      const so = global.scene.createSceneObject("p" + i)
      so.setParent(this.sceneObject)
      const rmv = so.createComponent("Component.RenderMeshVisual")
      rmv.mesh = this.mesh
      rmv.mainMaterial = this.mat
      so.enabled = false
      this.objs.push(so); this.tr.push(so.getTransform()); this.vel.push(vec3.zero())
    }
    this.createEvent("UpdateEvent").bind(() => this.tick())
  }

  /** @param center world position (cm); @param side world-space unit vector of the swipe direction */
  burst(center: vec3, side: vec3) {
    for (let i = 0; i < this.count; i++) {
      const r = new vec3(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1)
      const v = r.uniformScale(this.speed * (0.4 + Math.random() * 0.8)).add(side.uniformScale(this.speed * 0.9)).add(new vec3(0, this.speed * 0.25, 0))
      this.vel[i] = v
      const p = center.add(new vec3(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).uniformScale(40))
      this.tr[i].setWorldPosition(p)
      this.tr[i].setWorldScale(vec3.one().uniformScale(this.size * (0.5 + Math.random())))
      this.objs[i].enabled = true
    }
    this.age = 0
    this.active = true
    print("[SPLAT burst] burst at " + center)
  }

  private tick() {
    if (!this.active) return
    const dt = getDeltaTime()
    this.age += dt
    const k = this.age / this.life
    if (k >= 1) {
      for (const o of this.objs) o.enabled = false
      this.active = false
      return
    }
    const fade = 1 - k
    ;(this.mat.mainPass as any).baseColor = new vec4(this.color.x * fade, this.color.y * fade, this.color.z * fade, fade)
    const drag = Math.exp(-2.2 * dt)
    for (let i = 0; i < this.count; i++) {
      const v = this.vel[i].uniformScale(drag)
      this.vel[i] = v
      const t = this.tr[i]
      t.setWorldPosition(t.getWorldPosition().add(v.uniformScale(dt)))
    }
  }
}
