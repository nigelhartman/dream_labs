// P6 Marker tracking probe: logs found/lost + the tracked object's world position.
// Put this on the same SceneObject as the MarkerTrackingComponent (children = content on the marker).
// Log prefix: [PROBE marker]
@component
export class ProbeMarker extends BaseScriptComponent {
  private last = false;
  private frames = 0;

  @input tracker: SceneObject; // object with the MarkerTrackingComponent (may get disabled while lost)

  onAwake() {
    const trackerSo = this.tracker ?? this.getSceneObject();
    const mt = trackerSo.getComponent("Component.MarkerTrackingComponent") as MarkerTrackingComponent;
    if (!mt) { print("[PROBE marker] no MarkerTrackingComponent"); return; }
    print(`[PROBE marker] component ok, marker=${mt.marker ? mt.marker.name : "null"} height=${mt.marker ? (mt.marker as any).height : "?"}`);
    mt.onMarkerFound = () => print("[PROBE marker] onMarkerFound");
    mt.onMarkerLost = () => print("[PROBE marker] onMarkerLost");
    this.createEvent("UpdateEvent").bind(() => {
      this.frames++;
      const tr = mt.isTracking();
      if (tr !== this.last || this.frames % 60 === 0) {
        this.last = tr;
        print(`[PROBE marker] f=${this.frames} isTracking=${tr} trackerEnabled=${trackerSo.enabled}/${trackerSo.isEnabledInHierarchy} pos=${trackerSo.getTransform().getWorldPosition()}`);
      }
    });
  }
}
