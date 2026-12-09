import {RectangleButton} from "UIKit.lspkg/Scripts/Components/Button/RectangleButton"

// Test 3: UI Kit button that logs on press.
@component
export class CapTestButton extends BaseScriptComponent {
  onAwake() {
    const btn = this.sceneObject.createComponent(RectangleButton.getTypeName()) as RectangleButton
    btn.onInitialized.add(() => {
      btn.size = new vec3(10, 4, 1)
      print("[CAPTEST uikit] button initialized pos=" + this.sceneObject.getTransform().getWorldPosition())
    })
    btn.onTriggerUp.add(() => print("[CAPTEST uikit] button PRESSED (onTriggerUp)"))
    btn.onTriggerDown.add(() => print("[CAPTEST uikit] button onTriggerDown"))

    const labelObj = global.scene.createSceneObject("CapTestButtonLabel")
    labelObj.setParent(this.sceneObject)
    labelObj.getTransform().setLocalPosition(new vec3(0, 0, 0.6))
    const t = labelObj.createComponent("Component.Text") as Text
    t.text = "CAPTEST"
    t.size = 48
    t.depthTest = true
    t.horizontalOverflow = HorizontalOverflow.Overflow
    t.textFill.color = new vec4(1, 1, 1, 1)
  }
}
