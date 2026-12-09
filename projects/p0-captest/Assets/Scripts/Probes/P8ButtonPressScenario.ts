import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {expect} from "Leaf.lspkg/Utils/common/Expect"
import {sleep} from "Leaf.lspkg/Utils/common/Utils"
import {DefaultLeafInteractor} from "Leaf.lspkg/Interactors/interactor/DefaultLeafInteractor"
import {findInteractableByName} from "Leaf.lspkg/Interactors/InteractableUtils"
import {ProbeButton} from "./ProbeButton"

// P8: tiniest end-to-end LEAF test — trigger P8_Button, assert press counter delta.
@component
export class P8ButtonPressScenario extends Scenario {
  async run(): Promise<void> {
    await sleep(500)
    const button = findInteractableByName("P8_Button", undefined, true)
    if (!button) {
      throw new Error("P8_Button interactable not found")
    }
    const before = ProbeButton.pressCount
    print("[PROBE leaf] scenario start count=" + before)
    const interactor = new DefaultLeafInteractor()
    await interactor.trigger(button)
    await sleep(300)
    print("[PROBE leaf] scenario after trigger count=" + ProbeButton.pressCount)
    expect(ProbeButton.pressCount).toBe(before + 1)
  }
}
