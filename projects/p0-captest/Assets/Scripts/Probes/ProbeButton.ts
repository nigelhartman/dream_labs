import {Interactable} from "InteractionKit.lspkg/Components/Interaction/Interactable/Interactable"

// P8: minimal pressable button for the LEAF end-to-end probe.
// Exposes a static press counter so a LEAF scenario can assert on it.
@component
export class ProbeButton extends BaseScriptComponent {
  static pressCount: number = 0

  private interactable: Interactable

  onAwake() {
    let collider = this.sceneObject.getComponent("Physics.ColliderComponent") as ColliderComponent
    if (!collider) {
      collider = this.sceneObject.createComponent("Physics.ColliderComponent") as ColliderComponent
      const shape = Shape.createBoxShape()
      shape.size = new vec3(1, 1, 1)
      collider.shape = shape
    }
    this.interactable = this.sceneObject.createComponent(Interactable.getTypeName()) as Interactable

    this.createEvent("OnStartEvent").bind(() => {
      this.interactable.onTriggerEnd.add(() => {
        ProbeButton.pressCount++
        print("[PROBE leaf] PRESSED count=" + ProbeButton.pressCount)
      })
      print("[PROBE leaf] button ready")
    })
  }
}
