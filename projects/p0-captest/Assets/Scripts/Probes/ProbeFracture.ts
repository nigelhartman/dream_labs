// P3 runtime mesh fracture + planar slice, P4 rewind.
// Everything is generated at runtime with MeshBuilder (no authored meshes).
// - Wall A: sliced along 2D lines (like a hand-drawn cut). Each cut splits every convex piece it crosses.
// - Wall B: Voronoi fracture into N convex prisms (jittered-grid seeds, half-plane clipping), physics bodies.
// - P4: record fragment transforms for `recordSec`, then play them back in reverse (fragments fly back).
// - Perf sweep: N = sweep[] fragments, log build ms + frame dt.
// Log prefixes: [PROBE fracture], [PROBE slice], [PROBE rewind], [PROBE perf]

type P2 = [number, number];

interface Piece {
  so: SceneObject;
  body: BodyComponent;
  poly: P2[];         // wall-local polygon, relative to the piece origin
  origin: vec3;       // world position at creation (piece center)
}

@component
export class ProbeFracture extends BaseScriptComponent {
  @input wallMat: Material;
  @input fragMat: Material;
  @input floorMat: Material;
  @input boxMesh: RenderMesh;
  @input fragments: number = 30;
  @input recordSec: number = 3;
  @input sweep: number[] = [60, 120, 200];
  @input runSweep: boolean = true;

  private root: SceneObject;
  private t = 0;
  private started = false;
  private steps: { t: number; fn: () => void; done?: boolean }[] = [];
  private wallBVisual: SceneObject | null = null;
  private wallBPieces: Piece[] = [];
  private sliceA: Piece[] = [];
  private recording = false;
  private recBuf: number[][] = [];  // per frame: [x,y,z,qx,qy,qz,qw]*N
  private rewinding = false;
  private rewindIdx = 0;
  private dtAcc = 0; private dtN = 0; private dtMax = 0;
  private measuring = "";

  onAwake() {
    this.root = this.getSceneObject();
    this.createEvent("OnStartEvent").bind(() => {
      try { this.setup(); } catch (e) { print(`[PROBE fracture] SETUP ERROR ${e}`); }
    });
    let errs = 0;
    this.createEvent("UpdateEvent").bind(() => {
      try { this.tick(); } catch (e) { if (errs++ < 5) print(`[PROBE fracture] TICK ERROR ${e}`); }
    });
  }

  // ---------- geometry ----------
  private static clip(poly: P2[], nx: number, ny: number, c: number): P2[] {
    // keep points with nx*x + ny*y <= c
    const out: P2[] = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const da = nx * a[0] + ny * a[1] - c, db = nx * b[0] + ny * b[1] - c;
      if (da <= 0) out.push(a);
      if ((da <= 0) !== (db <= 0)) {
        const s = da / (da - db);
        out.push([a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s]);
      }
    }
    return out;
  }

  private static rect(w: number, h: number): P2[] {
    return [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
  }

  private static bbox(poly: P2[]) {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const p of poly) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
    return { x0, y0, x1, y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
  }

  /** Extruded convex prism mesh (CCW polygon in XY, thickness along Z). Returns mesh + vertex count. */
  private buildPrism(poly: P2[], thick: number): { mesh: RenderMesh; verts: number } {
    const mb = new MeshBuilder([
      { name: "position", components: 3 },
      { name: "normal", components: 3, normalized: true },
    ]);
    mb.topology = MeshTopology.Triangles;
    mb.indexType = MeshIndexType.UInt16;
    const v: number[] = [], idx: number[] = [];
    const h = thick / 2, n = poly.length;
    // front (+z)
    for (const p of poly) v.push(p[0], p[1], h, 0, 0, 1);
    for (let i = 1; i < n - 1; i++) idx.push(0, i, i + 1);
    // back (-z)
    let b = n;
    for (const p of poly) v.push(p[0], p[1], -h, 0, 0, -1);
    for (let i = 1; i < n - 1; i++) idx.push(b, b + i + 1, b + i);
    // sides
    let s = 2 * n;
    for (let i = 0; i < n; i++) {
      const a = poly[i], c = poly[(i + 1) % n];
      let nx = c[1] - a[1], ny = -(c[0] - a[0]);
      const L = Math.sqrt(nx * nx + ny * ny) || 1; nx /= L; ny /= L;
      v.push(a[0], a[1], -h, nx, ny, 0, c[0], c[1], -h, nx, ny, 0, c[0], c[1], h, nx, ny, 0, a[0], a[1], h, nx, ny, 0);
      idx.push(s, s + 1, s + 2, s, s + 2, s + 3);
      s += 4;
    }
    mb.appendVerticesInterleaved(v);
    mb.appendIndices(idx);
    mb.updateMesh();
    return { mesh: mb.getMesh(), verts: v.length / 6 };
  }

  private makeVisual(parent: SceneObject, name: string, mesh: RenderMesh, mat: Material) {
    const so = global.scene.createSceneObject(name);
    so.setParent(parent);
    const rmv = so.createComponent("Component.RenderMeshVisual") as RenderMeshVisual;
    rmv.mesh = mesh; rmv.mainMaterial = mat;
    return so;
  }

  /** Make a physics piece from a wall-local polygon. wallCenter = world center of the wall. */
  private makePiece(name: string, polyWall: P2[], wallCenter: vec3, thick: number, mat: Material): Piece {
    const bb = ProbeFracture.bbox(polyWall);
    const local: P2[] = polyWall.map((p) => [p[0] - bb.cx, p[1] - bb.cy] as P2);
    const so = global.scene.createSceneObject(name);
    so.setParent(this.root);
    const origin = wallCenter.add(new vec3(bb.cx, bb.cy, 0));
    so.getTransform().setWorldPosition(origin);
    const { mesh } = this.buildPrism(local, thick);
    const rmv = so.createComponent("Component.RenderMeshVisual") as RenderMeshVisual;
    rmv.mesh = mesh; rmv.mainMaterial = mat;
    const body = so.createComponent("Physics.BodyComponent") as BodyComponent;
    const box = Shape.createBoxShape();
    box.size = new vec3(Math.max(1, bb.w * 0.9), Math.max(1, bb.h * 0.9), thick * 0.9);
    body.shape = box;
    body.dynamic = true;
    return { so, body, poly: local, origin };
  }

  // ---------- scene ----------
  private setup() {
    // floor (top at y=0)
    const floor = global.scene.createSceneObject("FR_Floor");
    floor.setParent(this.root);
    floor.getTransform().setWorldPosition(new vec3(0, -10, -200));
    const fc = floor.createComponent("Physics.ColliderComponent") as ColliderComponent;
    const fb = Shape.createBoxShape(); fb.size = new vec3(400, 20, 200); fc.shape = fb;
    const fv = this.makeVisual(floor, "FR_FloorVis", this.boxMesh, this.floorMat);
    fv.getTransform().setLocalScale(new vec3(40, 0.2, 20));

    const A_CENTER = new vec3(-90, 40, -220), B_CENTER = new vec3(40, 40, -220);
    this.steps = [
      // ---- P3 slice on wall A ----
      { t: 0.5, fn: () => {
        const t0 = Date.now();
        this.sliceA = [this.makeStaticPiece("SL_A", ProbeFracture.rect(60, 80), A_CENTER, 6)];
        // a "hand-drawn" diagonal line in wall-local coords, from p0 to p1
        this.sliceAll(this.sliceA, A_CENTER, 6, [-35, -20], [35, 25]);
        this.sliceAll(this.sliceA, A_CENTER, 6, [-10, 45], [5, -45]);
        print(`[PROBE slice] 2 cuts -> ${this.sliceA.length} pieces in ${Date.now() - t0} ms`);
      } },
      // ---- P3 fracture on wall B ----
      { t: 0.6, fn: () => { this.wallBVisual = this.makeIntactWall(B_CENTER, 100, 80, 6); } },
      { t: 1.2, fn: () => {
        const t0 = Date.now();
        this.wallBPieces = this.fracture(B_CENTER, 100, 80, 6, this.fragments, new vec3(0, 50, 0));
        this.wallBVisual!.enabled = false;
        print(`[PROBE fracture] N=${this.wallBPieces.length} built in ${Date.now() - t0} ms`);
        this.recording = true; this.recBuf = [];
        this.startMeasure("after fracture N=" + this.wallBPieces.length);
      } },
      { t: 1.2 + this.recordSec, fn: () => {
        this.recording = false;
        this.endMeasure();
        const p0 = this.wallBPieces[0];
        print(`[PROBE rewind] recorded ${this.recBuf.length} frames x ${this.wallBPieces.length} pieces; piece0 displaced ${p0.so.getTransform().getWorldPosition().distance(p0.origin).toFixed(1)} cm`);
        for (const p of this.wallBPieces) p.body.enabled = false; // stop simulating; drive transforms
        this.rewinding = true; this.rewindIdx = this.recBuf.length - 1;
      } },
    ];
  }

  private makeStaticPiece(name: string, poly: P2[], center: vec3, thick: number): Piece {
    const p = this.makePiece(name, poly, center, thick, this.wallMat);
    p.body.dynamic = false;
    return p;
  }

  private makeIntactWall(center: vec3, w: number, h: number, thick: number) {
    const { mesh } = this.buildPrism(ProbeFracture.rect(w, h), thick);
    const so = this.makeVisual(this.root, "FR_WallB", mesh, this.wallMat);
    so.getTransform().setWorldPosition(center);
    return so;
  }

  /** Split every piece crossed by line p0->p1 into two; the halves get pushed apart along the line normal. */
  private sliceAll(pieces: Piece[], wallCenter: vec3, thick: number, p0: P2, p1: P2) {
    let nx = -(p1[1] - p0[1]), ny = p1[0] - p0[0];
    const L = Math.sqrt(nx * nx + ny * ny); nx /= L; ny /= L;
    const c = nx * p0[0] + ny * p0[1];
    const out: Piece[] = [];
    for (const pc of pieces) {
      const pcPos = pc.so.getTransform().getWorldPosition().sub(wallCenter);
      const wallPoly: P2[] = pc.poly.map((q) => [q[0] + pcPos.x, q[1] + pcPos.y] as P2);
      const a = ProbeFracture.clip(wallPoly, nx, ny, c);
      const b = ProbeFracture.clip(wallPoly, -nx, -ny, -c);
      if (a.length < 3 || b.length < 3) { out.push(pc); continue; }
      const nm = pc.so.name;
      pc.so.destroy();
      const pa = this.makePiece(nm + "a", a, wallCenter, thick, this.fragMat);
      const pb = this.makePiece(nm + "b", b, wallCenter, thick, this.fragMat);
      pa.body.velocity = new vec3(-nx * 60, -ny * 60, 40);
      pb.body.velocity = new vec3(nx * 60, ny * 60, 40);
      out.push(pa, pb);
    }
    pieces.length = 0; for (const p of out) pieces.push(p);
  }

  /** Voronoi fracture of a w x h wall into ~n convex prisms. */
  private fracture(center: vec3, w: number, h: number, thick: number, n: number, impactLocal: vec3): Piece[] {
    const cols = Math.max(1, Math.round(Math.sqrt(n * w / h)));
    const rows = Math.max(1, Math.ceil(n / cols));
    const seeds: P2[] = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols && seeds.length < n; c++) {
      const cw = w / cols, ch = h / rows;
      seeds.push([-w / 2 + (c + 0.5 + (Math.random() - 0.5) * 0.8) * cw, -h / 2 + (r + 0.5 + (Math.random() - 0.5) * 0.8) * ch]);
    }
    const pieces: Piece[] = [];
    const base = ProbeFracture.rect(w, h);
    for (let i = 0; i < seeds.length; i++) {
      let cell = base;
      const si = seeds[i];
      for (let j = 0; j < seeds.length && cell.length >= 3; j++) {
        if (j === i) continue;
        const sj = seeds[j];
        const nx = sj[0] - si[0], ny = sj[1] - si[1];
        const c = nx * (si[0] + sj[0]) / 2 + ny * (si[1] + sj[1]) / 2;
        cell = ProbeFracture.clip(cell, nx, ny, c);
      }
      if (cell.length < 3) continue;
      const p = this.makePiece("FR_" + i, cell, center, thick, this.fragMat);
      // blast: away from the impact point + toward the viewer (+z) + a bit up
      const d = p.origin.sub(center.add(impactLocal.uniformScale(0)));
      const dir = new vec3(d.x, d.y, 0).normalize();
      p.body.velocity = new vec3(dir.x * 120, dir.y * 120 + 60, 150 + Math.random() * 80);
      p.body.angularVelocity = new vec3(Math.random() * 6 - 3, Math.random() * 6 - 3, Math.random() * 6 - 3);
      pieces.push(p);
    }
    return pieces;
  }

  // ---------- timing / perf ----------
  private startMeasure(label: string) { this.measuring = label; this.dtAcc = 0; this.dtN = 0; this.dtMax = 0; }
  private endMeasure() {
    if (!this.measuring) return;
    print(`[PROBE perf] ${this.measuring}: frames=${this.dtN} avgDt=${(this.dtAcc / Math.max(1, this.dtN) * 1000).toFixed(1)}ms maxDt=${(this.dtMax * 1000).toFixed(1)}ms`);
    this.measuring = "";
  }

  private runSweepStep(i: number) {
    if (!this.runSweep || i >= this.sweep.length) { print("[PROBE fracture] DONE"); return; }
    const N = this.sweep[i];
    const C = new vec3(40, 40, -220);
    const t0 = Date.now();
    const pcs = this.fracture(C, 100, 80, 6, N, vec3.zero());
    const ms = Date.now() - t0;
    print(`[PROBE perf] sweep N=${pcs.length} build=${ms} ms (${(ms / pcs.length).toFixed(2)} ms/piece)`);
    this.startMeasure("sweep N=" + pcs.length);
    const at = getTime() + 2.0;
    this.steps.push({ t: at - this.t0abs, fn: () => {
      this.endMeasure();
      for (const p of pcs) p.so.destroy();
      this.runSweepStep(i + 1);
    } });
  }

  private t0abs = 0;
  private tick() {
    if (!this.started) { this.started = true; this.t0abs = getTime(); }
    this.t = getTime() - this.t0abs;
    const dt = getDeltaTime();
    if (this.measuring) { this.dtAcc += dt; this.dtN++; this.dtMax = Math.max(this.dtMax, dt); }
    for (let i = 0; i < this.steps.length; i++) {
      const s = this.steps[i];
      if (!s.done && this.t >= s.t) { s.done = true; s.fn(); }
    }
    if (this.recording) {
      const f: number[] = [];
      for (const p of this.wallBPieces) {
        const tr = p.so.getTransform(); const q = tr.getWorldRotation(); const v = tr.getWorldPosition();
        f.push(v.x, v.y, v.z, q.x, q.y, q.z, q.w);
      }
      this.recBuf.push(f);
    }
    if (this.rewinding) {
      const f = this.recBuf[this.rewindIdx];
      for (let k = 0; k < this.wallBPieces.length; k++) {
        const tr = this.wallBPieces[k].so.getTransform(), o = k * 7;
        tr.setWorldPosition(new vec3(f[o], f[o + 1], f[o + 2]));
        tr.setWorldRotation(new quat(f[o + 6], f[o + 3], f[o + 4], f[o + 5]));
      }
      if (this.rewindIdx % 15 === 0) {
        const p0 = this.wallBPieces[0];
        print(`[PROBE rewind] frame ${this.rewindIdx} piece0 dist-to-origin=${p0.so.getTransform().getWorldPosition().distance(p0.origin).toFixed(1)} cm`);
      }
      this.rewindIdx--;
      if (this.rewindIdx < 0) {
        this.rewinding = false;
        let maxErr = 0;
        for (const p of this.wallBPieces) maxErr = Math.max(maxErr, p.so.getTransform().getWorldPosition().distance(p.origin));
        print(`[PROBE rewind] done; max piece error vs original = ${maxErr.toFixed(2)} cm -> restoring intact wall`);
        for (const p of this.wallBPieces) p.so.destroy();
        this.wallBPieces = [];
        this.wallBVisual!.enabled = true;
        this.runSweepStep(0);
      }
    }
  }
}
