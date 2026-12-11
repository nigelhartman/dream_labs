// LEAF scenario (test-only): full unattended WorldPatch Preview demo.
// (a) step markers in order, (b) no runtime errors in the log, (c) FRAMES per-phase report.
import {Scenario} from "Leaf.lspkg/Scenarios/scenario/Scenario"
import {ScenarioConfig} from "Leaf.lspkg/Scenarios/scenario/ScenarioConfig"
import {expect} from "Leaf.lspkg/Utils/common/Expect"
import {sleep, waitUntil} from "Leaf.lspkg/Utils/common/Utils"
import {LogTap} from "./WPLogTap"
import {S, report, waitLine} from "./WPScenarioCommon"

const MARKERS = [
  "[WP] intro done",
  "[WP] live: wake",
  '[WP] live: dream "a summer garden with a fountain"',
  "[WP] DEMO dreaming (no server)",
  "[WP] DEMO dream shown",
  "[WP] DEMO touch",
  "[WP] save: dream -> diorama",
]

@component
export class WPDemoFullRunScenario extends Scenario {
  async run(config?: ScenarioConfig): Promise<void> {
    const total = (config?.getNumber("totalTimeoutSecs") ?? 150) * S
    const tap = new LogTap()
    tap.install()
    try {
      const remaining = () => Math.max(1000, total - (getTime() - tap.t0) * S)
      await waitUntil(() => tap.find("[DreamIntro] Brussels skyline") >= 0 || tap.find("[WP] intro done") >= 0, remaining())
      const sky = tap.find("[DreamIntro] Brussels skyline")
      tap.log("[LEAF-WP] skyline marker " + (sky >= 0 ? "seen @" + tap.lines[sky].t.toFixed(1) + "s" : "NOT seen before intro done"))
      // Not fatal: the intro builds the skyline in the first frames after the Lens reset, which can race the
      // scenario start on a slow laptop (the line then predates the tap). Check the Lens Studio log for it.
      let i = Math.max(0, sky)
      for (const m of MARKERS) i = (await waitLine(tap, m, i, remaining())) + 1
      await sleep(1500) // let the save particle flight start; catch late errors
      const errs = tap.errorLines()
      tap.log("[LEAF-WP] runtime errors in captured log: " + errs.length + (errs.length ? " -> " + errs.slice(0, 5).join(" || ") : ""))
      expect(errs.length, "runtime errors/exceptions logged: " + errs.join(" || ")).toBe(0)
    } finally {
      report(tap, "wp_demo_full_run")
      tap.uninstall()
    }
  }
}
