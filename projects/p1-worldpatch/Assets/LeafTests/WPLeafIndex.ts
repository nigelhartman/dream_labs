// LEAF scenario index for the WorldPatch Preview demo (test-only). Attached to root object "LeafIndex".
// Requires Controller inputs demoSplat set + autoTestInEditor = true (the editor demo).
import {ScenarioMetadata} from "Leaf.lspkg/Scenarios/scenario/ScenarioMetadata"
import {scenariosIndex} from "Leaf.lspkg/Scenarios/decorator/ScenarioIndexDecorator"
import {WPDemoFullRunScenario} from "./WPDemoFullRunScenario"
import {WPPinchSaveScenario} from "./WPPinchSaveScenario"

@component
export class LeafIndex extends BaseScriptComponent {
  @scenariosIndex
  static scenarios: ScenarioMetadata[] = [
    {id: "wp_demo_full_run", typename: WPDemoFullRunScenario.getTypeName(), parameters: {totalTimeoutSecs: "150"}},
    {id: "wp_pinch_save", typename: WPPinchSaveScenario.getTypeName(), parameters: {holdMs: "1500"}},
  ]
}
