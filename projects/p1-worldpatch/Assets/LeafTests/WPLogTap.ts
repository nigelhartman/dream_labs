// LEAF test helper (test-only, not used by the Lens): taps the global print() so a scenario can
// observe the Lens's own log markers ("[WP] ...") in order, and summarises the FRAMES lines.

export type TapLine = {t: number; msg: string}

type PrintHost = {print: (...args: unknown[]) => void}

const ERROR_RE = /\[WP\] ERROR|TypeError|ReferenceError|RangeError|SyntaxError|Exception|exception/
const FRAMES_RE = /FRAMES phase=(\S+) fps=([\d.]+) p95=([\d.]+)ms worst=([\d.]+)ms over40ms=(\d+)\/(\d+)/

export class LogTap {
  readonly lines: TapLine[] = []
  readonly t0 = getTime()
  private host = globalThis as unknown as PrintHost
  private original: ((...args: unknown[]) => void) | null = null

  install(): void {
    if (this.original) return
    const orig = this.host.print
    this.original = orig
    const lines = this.lines
    const t0 = this.t0
    this.host.print = (...args: unknown[]) => {
      lines.push({t: getTime() - t0, msg: args.map((a) => "" + a).join(" ")})
      orig(...args)
    }
  }

  uninstall(): void {
    if (!this.original) return
    this.host.print = this.original
    this.original = null
  }

  /** Writes through the original print (not recorded). */
  log(msg: string): void {
    ;(this.original ?? this.host.print)(msg)
  }

  /** Index of the first line at/after `from` containing `needle`, or -1. */
  find(needle: string, from: number = 0): number {
    for (let i = Math.max(0, from); i < this.lines.length; i++) if (this.lines[i].msg.indexOf(needle) >= 0) return i
    return -1
  }

  errorLines(): string[] {
    return this.lines.filter((l) => ERROR_RE.test(l.msg)).map((l) => l.msg.split("\n")[0])
  }

  warnLines(): string[] {
    return this.lines.filter((l) => /\[WP\].*(failed|unavailable)/.test(l.msg)).map((l) => l.msg.split("\n")[0])
  }

  /** Per-phase FRAMES aggregate: samples, mean fps, max p95, max worst, total over40/total frames. */
  framesSummary(): string {
    const agg = new Map<string, {n: number; fps: number; p95: number; worst: number; over: number; total: number}>()
    const order: string[] = []
    for (const l of this.lines) {
      const m = FRAMES_RE.exec(l.msg)
      if (!m) continue
      const k = m[1]
      if (!agg.has(k)) {
        agg.set(k, {n: 0, fps: 0, p95: 0, worst: 0, over: 0, total: 0})
        order.push(k)
      }
      const a = agg.get(k)!
      a.n++
      a.fps += parseFloat(m[2])
      a.p95 = Math.max(a.p95, parseFloat(m[3]))
      a.worst = Math.max(a.worst, parseFloat(m[4]))
      a.over += parseInt(m[5])
      a.total += parseInt(m[6])
    }
    if (order.length === 0) return "no FRAMES lines captured"
    return order
      .map((k) => {
        const a = agg.get(k)!
        return k + ": n=" + a.n + " fps~" + (a.fps / a.n).toFixed(1) + " p95max=" + a.p95.toFixed(0) + "ms worst=" + a.worst.toFixed(0) + "ms over40=" + a.over + "/" + a.total
      })
      .join(" | ")
  }
}
