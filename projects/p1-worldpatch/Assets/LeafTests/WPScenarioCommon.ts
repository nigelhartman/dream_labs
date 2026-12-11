// Shared helpers for the WorldPatch LEAF scenarios (test-only).
import {waitUntil} from "Leaf.lspkg/Utils/common/Utils"
import {LogTap} from "./WPLogTap"

export const S = 1000

/** Waits for `needle` at/after line index `from`; returns its index. */
export async function waitLine(tap: LogTap, needle: string, from: number, timeoutMs: number): Promise<number> {
  await waitUntil(
    () => tap.find(needle, from) >= 0,
    timeoutMs,
    () => "marker '" + needle + "' not seen (last line: " + (tap.lines.length ? tap.lines[tap.lines.length - 1].msg.split("\n")[0] : "none") + ")",
  )
  const i = tap.find(needle, from)
  tap.log("[LEAF-WP] marker @" + tap.lines[i].t.toFixed(1) + "s: " + needle)
  return i
}

export function report(tap: LogTap, id: string): void {
  tap.log("[LEAF-WP] " + id + " FRAMES per phase: " + tap.framesSummary())
  const w = tap.warnLines()
  if (w.length) tap.log("[LEAF-WP] " + id + " warnings (" + w.length + "): " + w.slice(0, 8).join(" || "))
}
