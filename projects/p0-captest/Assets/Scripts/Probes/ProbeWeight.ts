import {Interactable} from "InteractionKit.lspkg/Components/Interaction/Interactable/Interactable"
import {InteractableManipulation} from "InteractionKit.lspkg/Components/Interaction/InteractableManipulation/InteractableManipulation"

// P2 Pseudo-haptic weight.
// This script sits on an INVISIBLE proxy (collider + SIK Interactable/Manipulation, created at runtime).
// The visible mesh (`visual`, a separate scene object, NOT a child) follows the proxy with a
// critically damped spring whose stiffness drops with mass (omega = omega0 / sqrt(mass)),
// plus a mass-dependent sag while held. Heavier = more lag + more droop = "feels" heavier.
// Log prefix: [PROBE weight <label>]
@component
export class ProbeWeight extends BaseScriptComponent {
  @input visual: SceneObject;
  @input mass: number = 1;
  @input omega0: number = 25;      // rad/s at mass 1 (≈ 0.12 s settle)
  @input sagPerKg: number = 0.5;   // cm of droop per unit mass above 1, while held
  @input label: string = "m";
  @input colliderSize: number = 1; // unit box, scaled by transform

  private proxyTr: Transform;
  private visTr: Transform;
  private vel = vec3.zero();
  private pos = vec3.zero();
  private held = false;
  private releaseT = -1;
  private lastLog = 0;
  private maxLag = 0;
  private grabT = 0;
  private interactable: Interactable;
  private manip: InteractableManipulation;

  onAwake() {
    this.proxyTr = this.sceneObject.getTransform();
    this.visTr = this.visual.getTransform();
    const col = this.sceneObject.createComponent("Physics.ColliderComponent") as ColliderComponent;
    const shape = Shape.createBoxShape();
    shape.size = new vec3(this.colliderSize, this.colliderSize, this.colliderSize);
    col.shape = shape;
    this.interactable = this.sceneObject.createComponent(Interactable.getTypeName()) as Interactable;
    this.manip = this.sceneObject.createComponent(InteractableManipulation.getTypeName()) as InteractableManipulation;
    this.pos = this.proxyTr.getWorldPosition();
    this.visTr.setWorldPosition(this.pos);

    this.createEvent("OnStartEvent").bind(() => {
      this.manip.onManipulationStart.add(() => {
        this.held = true; this.maxLag = 0; this.grabT = getTime();
        print(`[PROBE weight ${this.label}] grab mass=${this.mass} omega=${this.omega().toFixed(1)}`);
      });
      this.manip.onManipulationEnd.add(() => {
        this.held = false; this.releaseT = getTime();
        print(`[PROBE weight ${this.label}] release after ${(getTime() - this.grabT).toFixed(2)}s maxLag=${this.maxLag.toFixed(1)}cm`);
      });
    });
    this.createEvent("UpdateEvent").bind(() => this.update());
  }

  private omega() { return this.omega0 / Math.sqrt(Math.max(0.1, this.mass)); }

  private update() {
    const dt = Math.min(getDeltaTime(), 0.05);
    const w = this.omega();
    let target = this.proxyTr.getWorldPosition();
    const sag = this.held ? this.sagPerKg * Math.max(0, this.mass - 1) : 0;
    target = target.add(new vec3(0, -sag, 0));
    // critically damped spring, 4 semi-implicit substeps
    const n = 4, h = dt / n;
    for (let i = 0; i < n; i++) {
      const acc = target.sub(this.pos).uniformScale(w * w).sub(this.vel.uniformScale(2 * w));
      this.vel = this.vel.add(acc.uniformScale(h));
      this.pos = this.pos.add(this.vel.uniformScale(h));
    }
    this.visTr.setWorldPosition(this.pos);
    // tilt slightly "behind" the motion direction for extra weight cue
    const lagV = target.sub(this.pos);
    const tilt = Math.min(0.35, lagV.length * 0.01 * Math.sqrt(this.mass));
    const axis = lagV.length > 0.01 ? vec3.forward().cross(lagV.normalize()) : vec3.up();
    this.visTr.setWorldRotation(axis.length > 0.001 ? quat.angleAxis(tilt, axis.normalize()) : quat.quatIdentity());

    const lag = this.proxyTr.getWorldPosition().distance(this.pos);
    if (this.held) this.maxLag = Math.max(this.maxLag, lag);
    const t = getTime();
    const active = this.held || (this.releaseT > 0 && t - this.releaseT < 1.5);
    if (active && t - this.lastLog >= 0.05) {
      this.lastLog = t;
      print(`[PROBE weight ${this.label}] t=${(t - this.grabT).toFixed(2)} held=${this.held} lag=${lag.toFixed(2)}cm sag=${sag.toFixed(1)} proxy=${this.fmt(this.proxyTr.getWorldPosition())} vis=${this.fmt(this.pos)}`);
    }
  }

  private fmt(v: vec3) { return `(${v.x.toFixed(1)},${v.y.toFixed(1)},${v.z.toFixed(1)})`; }
}
