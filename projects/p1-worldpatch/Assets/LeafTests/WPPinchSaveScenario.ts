// LEAF scenario (test-only): (d) pinch & hold right after the demo dream appears (the save gesture);
// the save must arrive before the 9 s auto-save of the unattended demo.
import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {ScenarioConfig} from "Leaf.lspkg/Scenarios/scenario/ScenarioConfig"
import {LeafHandInteractor} from "Leaf.lspkg/Interactors/interactor/LeafTwoHandInteractor"
import {expect} from "Leaf.lspkg/Utils/common/Expect"
import {sleep} from "Leaf.lspkg/Utils/common/Utils"
import {HandInputData} from "InteractionKit.lspkg/Providers/HandInputData/HandInputData"
import {LogTap} from "./WPLogTap"
import {S, report, waitLine} from "./WPScenarioCommon"

const SAVE = "[WP] save: dream -> diorama"

@component
export class WPPinchSaveScenario extends Scenario {
  async run(config?: ScenarioConfig): Promise<void> {
    const holdMs = config?.getNumber("holdMs") ?? 1500
    const tap = new LogTap()
    tap.install()
    try {
      const dreaming = await waitLine(tap, "[WP] DEMO dreaming (no server)", 0, 120 * S)
      // bring the hand into view (open, not pinching) while the dream is being "made"
      const right = LeafHandInteractor.get("right")
      await right.hand.setScreenPosition(new vec2(0.55, 0.6), 40, 300)
      const shown = await waitLine(tap, "[WP] DEMO dream shown", dreaming, 60 * S)
      const tShown = tap.lines[shown].t
      await sleep(2000) // offerEnd() arms the save gesture 1.6 s after the dream appears
      expect(tap.find(SAVE, shown), "no save before the pinch").toBe(-1)

      await right.hand.makeGesture("pinch", undefined, 100)
      const tPinch = getTime() - tap.t0
      const ikHand = HandInputData.getInstance().getHand("right")
      await sleep(300)
      tap.log("[LEAF-WP] pinch on at +" + (tPinch - tShown).toFixed(1) + " s after shown: leafHand.isPinching=" + right.hand.isPinching() + " ik.isTracked=" + ikHand.isTracked() + " ik.isPinching=" + ikHand.isPinching())
      // sample what the lens sees each frame while the pinch is held (diagnostic only)
      let frames = 0
      let pinchingFrames = 0
      let trackedFrames = 0
      let maxDt = 0
      const sampler = this.createEvent("UpdateEvent")
      sampler.bind(() => {
        frames++
        if (ikHand.isPinching()) pinchingFrames++
        if (ikHand.isTracked()) trackedFrames++
        maxDt = Math.max(maxDt, getDeltaTime())
      })
      try {
        await waitLine(tap, SAVE, shown, holdMs + 3000)
      } finally {
        sampler.enabled = false
        tap.log("[LEAF-WP] during hold: frames=" + frames + " ik.isPinching=" + pinchingFrames + " ik.isTracked=" + trackedFrames + " maxDt=" + (maxDt * 1000).toFixed(0) + "ms")
        await sleep(Math.max(0, holdMs - 300))
        await right.hand.makeGesture("neutral", undefined, 200)
        await right.hand.hide(200)
      }
      const tSave = tap.lines[tap.find(SAVE, shown)].t
      tap.log("[LEAF-WP] save " + (tSave - tShown).toFixed(1) + " s after dream shown, " + (tSave - tPinch).toFixed(1) + " s after pinch (auto-save is at 9 s)")
      expect(tSave - tShown, "pinch save must beat the 9 s auto-save").toBeLessThan(8)
      const errs = tap.errorLines()
      expect(errs.length, "runtime errors/exceptions logged: " + errs.join(" || ")).toBe(0)
    } finally {
      report(tap, "wp_pinch_save")
      tap.uninstall()
    }
  }
}
