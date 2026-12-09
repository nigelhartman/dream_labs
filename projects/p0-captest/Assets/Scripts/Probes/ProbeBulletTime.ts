// P1 Bullet time probe.
// Spawns a floor + 3 balls in the ROOT world and 3 balls in a custom WorldComponent world,
// then changes slowDownTime / slowDownStep / simulationRate at runtime and logs ball motion.
// Log prefix: [PROBE bullet]
@component
export class ProbeBulletTime extends BaseScriptComponent {
  @input sphereMesh: RenderMesh;
  @input boxMesh: RenderMesh;
  @input ballMat: Material;
  @input floorMat: Material;
  @input useCustomWorld: boolean = false;

  private rootBalls: BodyComponent[] = [];
  private worldBalls: BodyComponent[] = [];
  private rootWs: Physics.WorldSettingsAsset | null = null;
  private customWs: Physics.WorldSettingsAsset | null = null;
  private t0 = 0;
  private started = false;
  private lastLog = -1;
  private phase = "";
  private frames = 0;
  private frameAcc = 0;
  private schedule: { t: number; name: string; fn: () => void; done?: boolean }[] = [];

  onAwake() {
    this.createEvent("OnStartEvent").bind(() => {
      try { this.setup(); } catch (e) { print(`[PROBE bullet] SETUP ERROR ${e} ${(e as any)?.stack ?? ""}`); }
    });
    let errs = 0;
    this.createEvent("UpdateEvent").bind(() => {
      try { this.tick(); } catch (e) { if (errs++ < 3) print(`[PROBE bullet] TICK ERROR ${e}`); }
    });
  }

  private makeVisual(so: SceneObject, mesh: RenderMesh, mat: Material) {
    const rmv = so.createComponent("Component.RenderMeshVisual") as RenderMeshVisual;
    rmv.mesh = mesh;
    rmv.mainMaterial = mat;
  }

  private makeFloor(parent: SceneObject, name: string, pos: vec3) {
    const so = global.scene.createSceneObject(name);
    so.setParent(parent);
    so.getTransform().setWorldPosition(pos);
    const col = so.createComponent("Physics.ColliderComponent") as ColliderComponent;
    const box = Shape.createBoxShape();
    box.size = new vec3(200, 20, 60);
    col.shape = box;
    const vis = global.scene.createSceneObject(name + "_vis");
    vis.setParent(so);
    vis.getTransform().setLocalScale(new vec3(20, 2, 6)); // box preset mesh is 10 cm
    this.makeVisual(vis, this.boxMesh, this.floorMat);
  }

  private makeBall(parent: SceneObject, name: string, pos: vec3): BodyComponent {
    const so = global.scene.createSceneObject(name);
    so.setParent(parent);
    so.getTransform().setWorldPosition(pos);
    const body = so.createComponent("Physics.BodyComponent") as BodyComponent;
    const s = Shape.createSphereShape();
    s.radius = 5;
    body.shape = s;
    body.dynamic = true;
    body.damping = 0;
    const vis = global.scene.createSceneObject(name + "_vis");
    vis.setParent(so);
    this.makeVisual(vis, this.sphereMesh, this.ballMat);
    return body;
  }

  private setup() {
    this.rootWs = Physics.getRootWorldSettings();
    print(`[PROBE bullet] rootWs=${this.rootWs ? "ok" : "null"} slowDownTime=${this.rootWs?.slowDownTime} slowDownStep=${this.rootWs?.slowDownStep} simRate=${this.rootWs?.simulationRate}`);

    const root = this.getSceneObject();
    // Root world: floor top at y=0, z=-200, left half
    this.makeFloor(root, "BT_FloorRoot", new vec3(-60, -10, -200));
    for (let i = 0; i < 3; i++) this.rootBalls.push(this.makeBall(root, "BT_RootBall" + i, new vec3(-100 + i * 30, 80 + i * 10, -200)));

    // Custom world (own WorldSettingsAsset)
    print("[PROBE bullet] root world objects created");
    if (this.useCustomWorld) this.setupCustomWorld(root);
    this.startTimeline();
  }

  private setupCustomWorld(root: SceneObject) {
    const worldSo = global.scene.createSceneObject("BT_CustomWorld");
    worldSo.setParent(root);
    const wc = worldSo.createComponent("Physics.WorldComponent") as WorldComponent;
    print("[PROBE bullet] step WorldComponent created: " + wc);
    this.customWs = Physics.WorldSettingsAsset.create();
    print("[PROBE bullet] step WorldSettingsAsset.create: " + this.customWs);
    wc.worldSettings = this.customWs;
    print("[PROBE bullet] step worldSettings assigned");
    this.makeFloor(worldSo, "BT_FloorCustom", new vec3(60, -10, -200));
    print("[PROBE bullet] step custom floor");
    for (let i = 0; i < 3; i++) {
      print("[PROBE bullet] step custom ball " + i);
      this.worldBalls.push(this.makeBall(worldSo, "BT_WorldBall" + i, new vec3(40 + i * 30, 80 + i * 10, -200)));
    }
    print("[PROBE bullet] custom world ready");
  }

  private startTimeline() {
    this.t0 = getTime();
    this.started = true;
    const setAll = (field: "slowDownTime" | "slowDownStep" | "simulationRate", v: number) => {
      for (const ws of [this.rootWs, this.customWs]) {
        if (!ws) continue;
        try { (ws as any)[field] = v; } catch (e) { print(`[PROBE bullet] ERR set ${field}: ${e}`); }
      }
      print(`[PROBE bullet] SET ${field}=${v} -> readback root=${this.rootWs ? (this.rootWs as any)[field] : "n/a"} custom=${this.customWs ? (this.customWs as any)[field] : "n/a"}`);
    };
    const relaunch = () => {
      for (const b of this.rootBalls.concat(this.worldBalls)) {
        b.velocity = vec3.zero();
        b.addForce(new vec3(0, 500, 0), Physics.ForceMode.VelocityChange);
      }
      print("[PROBE bullet] relaunch vy=+500");
    };
    this.schedule = [
      { t: 0.2, name: "slowTime4", fn: () => setAll("slowDownTime", 4) },
      { t: 1.2, name: "normal", fn: () => setAll("slowDownTime", 1) },
      { t: 2.0, name: "relaunch", fn: relaunch },
      { t: 2.1, name: "slowStep4", fn: () => setAll("slowDownStep", 4) },
      { t: 3.1, name: "normal2", fn: () => setAll("slowDownStep", 1) },
      { t: 4.0, name: "relaunch2", fn: relaunch },
      { t: 4.05, name: "simRate120", fn: () => setAll("simulationRate", 120) },
      { t: 4.1, name: "slowTime10", fn: () => setAll("slowDownTime", 10) },
      { t: 5.1, name: "normal3", fn: () => setAll("slowDownTime", 1) },
    ];
    this.phase = "normal0";
  }

  private tick() {
    if (!this.started) return;
    const t = getTime() - this.t0;
    this.frames++;
    this.frameAcc += getDeltaTime();
    for (const s of this.schedule) {
      if (!s.done && t >= s.t) { s.done = true; this.phase = s.name; s.fn(); }
    }
    if (t - this.lastLog >= 0.1 && t < 6.5) {
      this.lastLog = t;
      const r = this.rootBalls[0], w = this.worldBalls[0];
      const ry = r.getSceneObject().getTransform().getWorldPosition().y;
      const wy = w ? w.getSceneObject().getTransform().getWorldPosition().y : NaN;
      const wvy = w ? w.velocity.y : NaN;
      const avgDt = this.frameAcc / Math.max(1, this.frames);
      this.frames = 0; this.frameAcc = 0;
      print(`[PROBE bullet] t=${t.toFixed(2)} ph=${this.phase} root y=${ry.toFixed(1)} vy=${r.velocity.y.toFixed(0)} | custom y=${wy.toFixed(1)} vy=${wvy.toFixed(0)} | dt=${(avgDt * 1000).toFixed(1)}ms`);
    }
    if (t >= 6.5 && this.lastLog < 6.5) { this.lastLog = 99; print("[PROBE bullet] DONE"); }
  }
}
