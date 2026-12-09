import {Interactable} from "InteractionKit.lspkg/Components/Interaction/Interactable/Interactable"
import {InteractableManipulation} from "InteractionKit.lspkg/Components/Interaction/InteractableManipulation/InteractableManipulation"

// Tests 1 + 2: visible primitive ~80 cm in front of camera, made grabbable via SIK.
@component
export class CapTestGrab extends BaseScriptComponent {
  private interactable: Interactable
  private manip: InteractableManipulation

  onAwake() {
    const tr = this.sceneObject.getTransform()
    print("[CAPTEST 3d] awake pos=" + tr.getWorldPosition() + " scale=" + tr.getWorldScale())

    // Collider needed for Interactable targeting
    let collider = this.sceneObject.getComponent("Physics.ColliderComponent") as ColliderComponent
    if (!collider) {
      collider = this.sceneObject.createComponent("Physics.ColliderComponent") as ColliderComponent
      const shape = Shape.createBoxShape()
      shape.size = new vec3(1, 1, 1) // unit box mesh, scaled by transform
      collider.shape = shape
    }
    this.interactable = this.sceneObject.createComponent(Interactable.getTypeName()) as Interactable
    this.manip = this.sceneObject.createComponent(InteractableManipulation.getTypeName()) as InteractableManipulation

    this.createEvent("OnStartEvent").bind(() => {
      this.interactable.onHoverEnter.add(() => print("[CAPTEST sik] hoverEnter"))
      this.interactable.onTriggerStart.add(() => print("[CAPTEST sik] triggerStart pos=" + tr.getWorldPosition()))
      this.interactable.onTriggerEnd.add(() => print("[CAPTEST sik] triggerEnd pos=" + tr.getWorldPosition()))
      this.manip.onManipulationStart.add(() => print("[CAPTEST sik] manipulationStart pos=" + tr.getWorldPosition()))
      this.manip.onManipulationEnd.add(() => print("[CAPTEST sik] manipulationEnd pos=" + tr.getWorldPosition()))
      print("[CAPTEST sik] listeners bound")
    })
  }
}
