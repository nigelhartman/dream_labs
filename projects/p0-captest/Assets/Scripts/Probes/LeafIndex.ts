import {scenariosIndex} from "Leaf.lspkg/Scenarios/decorator/ScenarioIndexDecorator"
import {ScenarioMetadata} from "Leaf.lspkg/Scenarios/scenario/ScenarioMetadata"
import {P8ButtonPressScenario} from "./P8ButtonPressScenario"

@component
export class LeafIndex extends BaseScriptComponent {
  @scenariosIndex
  static scenariosIndex: ScenarioMetadata[] = [
    {
      id: "p8_button_press",
      typename: P8ButtonPressScenario.getTypeName() as ScenarioMetadata["typename"],
    },
  ]
}
