@component
export class Hello extends BaseScriptComponent {
  @input
  @hint("Second, smaller text line showing uptime")
  uptimeText: Text;

  @input
  bobAmplitudeCm: number = 1.5;

  @input
  bobSpeed: number = 1.2;

  private n = 0;
  private startTime = 0;
  private lastLog = 0;
  private basePos: vec3;

  onAwake() {
    this.createEvent("OnStartEvent").bind(() => this.onStart());
    this.createEvent("UpdateEvent").bind(() => this.onUpdate());
  }

  private onStart() {
    this.startTime = getTime();
    this.lastLog = this.startTime;
    this.basePos = this.getSceneObject().getTransform().getLocalPosition();
    print("HELLO SPECS alive " + this.n);
  }

  private onUpdate() {
    const now = getTime();
    const up = now - this.startTime;

    if (now - this.lastLog >= 2.0) {
      this.lastLog = now;
      this.n++;
      print("HELLO SPECS alive " + this.n);
    }

    if (this.uptimeText) {
      this.uptimeText.text = "uptime " + up.toFixed(1) + " s  |  log #" + this.n;
    }

    if (this.basePos) {
      const dy = Math.sin(up * this.bobSpeed * Math.PI * 2 * 0.5) * this.bobAmplitudeCm;
      this.getSceneObject()
        .getTransform()
        .setLocalPosition(new vec3(this.basePos.x, this.basePos.y + dy, this.basePos.z));
    }
  }
}
