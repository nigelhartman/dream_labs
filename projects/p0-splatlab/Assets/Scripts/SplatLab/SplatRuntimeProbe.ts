import { parsePly3dgs } from "./SplatPly"

/**
 * SplatRuntimeProbe: runtime Gaussian-splat conventions + load-path timings (logs "[SPLAT probe]").
 * Sequential tests:
 *   url:<file>    InternetModule.makeResourceFromUrl -> RemoteMediaModule.loadResourceAsGaussianSplattingAsset
 *   bytes:<file>  makeResourceFromUrl -> loadResourceAsBytes -> DynamicResource.createWithBuffer -> loadResourceAsGaussianSplattingAsset
 *   parse:<file>  makeResourceFromUrl -> loadResourceAsBytes -> TS ply parser -> GaussianSplattingAsset.createFromBuffers
 * Note: InternetModule.fetch() on http:// needs Experimental API; makeResourceFromUrl accepts http://localhost in Preview.
 */
@component
export class SplatRuntimeProbe extends BaseScriptComponent {
  @input @allowUndefined staticAsset: GaussianSplattingAsset
  @input internetModule: InternetModule
  @input remoteMediaModule: RemoteMediaModule
  @input baseUrl: string = "http://localhost:8765/"
  @input tests: string[] = ["url:splatlab/cafe_splat_50k.ply", "bytes:splatlab/cafe_splat_50k.ply", "parse:splatlab/cafe_splat_50k.ply"]
  @input showLast: boolean = false
  @input @allowUndefined showTarget: SceneObject

  private log(m: string) { print("[SPLAT probe] " + m) }
  private now() { return Date.now() }

  private stats(tag: string, a: GaussianSplattingAsset) {
    try {
      const n = a.getSplatCount()
      const P = a.getSplatPositions(), S = a.getSplatScales(), R = a.getSplatRotations(), C = a.getSplatColors()
      const f = (v: number) => v.toFixed(4)
      let sMin = 1e9, sMax = -1e9, aSum = 0
      for (let i = 0; i < S.length; i++) { const s = S[i]; if (s < sMin) sMin = s; if (s > sMax) sMax = s }
      for (let i = 0; i < n; i++) aSum += C[i * 4 + 3]
      this.log(`${tag}: n=${n} scale[${f(sMin)},${f(sMax)}] alphaMean=${f(aSum / n)} first P=(${f(P[0])},${f(P[1])},${f(P[2])}) S=(${f(S[0])},${f(S[1])},${f(S[2])}) R=(${f(R[0])},${f(R[1])},${f(R[2])},${f(R[3])}) C=(${f(C[0])},${f(C[1])},${f(C[2])},${f(C[3])})`)
    } catch (e) { this.log(tag + " stats ERROR " + e) }
  }

  onAwake() { this.createEvent("OnStartEvent").bind(() => this.run(0)) }

  private show(a: GaussianSplattingAsset) {
    if (!this.showLast || !this.showTarget) return
    const v = this.showTarget.getComponent("Component.GaussianSplattingVisual")
    if (v) v.asset = a
  }

  private run(i: number) {
    if (i >= this.tests.length) { this.log("DONE"); return }
    const next = () => this.run(i + 1)
    const [kind, file] = this.tests[i].split(":")
    const url = this.baseUrl + file
    const t0 = this.now()
    try {
      const res = this.internetModule.makeResourceFromUrl(url)
      if (kind === "url") {
        this.remoteMediaModule.loadResourceAsGaussianSplattingAsset(res, (a) => {
          this.log(`url ${file} OK ${this.now() - t0} ms`); this.stats("url " + file, a); this.show(a); next()
        }, (err) => { this.log(`url ${file} FAIL ${this.now() - t0} ms: ${err}`); next() })
        return
      }
      this.remoteMediaModule.loadResourceAsBytes(res, (bytes) => {
        const t1 = this.now()
        this.log(`${kind} ${file} downloaded ${bytes.length} B in ${t1 - t0} ms`)
        if (kind === "bytes") {
          this.remoteMediaModule.loadResourceAsGaussianSplattingAsset(DynamicResource.createWithBuffer(bytes), (a) => {
            this.log(`bytes ${file} decode ${this.now() - t1} ms total ${this.now() - t0} ms`); this.stats("bytes " + file, a); this.show(a); next()
          }, (err) => { this.log(`bytes ${file} FAIL ${err}`); next() })
        } else {
          const p = parsePly3dgs(bytes)
          const t2 = this.now()
          const a = GaussianSplattingAsset.createFromBuffers(p.positions, p.scales, p.rotations, p.colors)
          const t3 = this.now()
          this.log(`parse ${file}: n=${p.count} parse ${t2 - t1} ms createFromBuffers ${t3 - t2} ms total ${t3 - t0} ms`)
          this.stats("parse " + file, a); this.show(a); next()
        }
      }, (err) => { this.log(`${kind} ${file} download FAIL ${err}`); next() })
    } catch (e) { this.log(`${kind} ${file} ERROR ${e}`); next() }
  }
}
