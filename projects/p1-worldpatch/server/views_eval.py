# Does a wider set of importance viewpoints reduce holes when the viewer walks around inside the circle?
import sys; sys.path.insert(0, "/exp")
import numpy as np
import exp_prune as E
TEST = [(0.6, 0, 0), (-0.6, 0, 0), (0, 0, 0.6), (0.4, 0, 0.4), (-0.4, 0, -0.3), (0, -0.25, 0)]  # walk/lean within ~0.6 m
SETS = {
    "cur5 (±0.25)": [(0, 0, 0), (-0.25, 0, 0), (0.25, 0, 0), (0, 0, 0.25), (0, -0.15, 0)],
    "wide7 (±0.5)": [(0, 0, 0), (-0.5, 0, 0), (0.5, 0, 0), (0, 0, 0.5), (0, -0.15, 0), (0.35, 0, 0.35), (-0.35, 0, 0.35)],
}
def sel(d, intr, imp, budget=65):
    a = 1 / (1 + np.exp(-d["op"].astype(np.float64))); af = np.clip(1 - (1 - a) ** 2.2, 1e-4, .999)
    dd = dict(d); dd["op"] = np.log(af / (1 - af)).astype(np.float32)
    c = E.splat_cost_ms(dd, intr)
    o = np.argsort(-(imp / c)); o = o[imp[o] > 0]
    n = int(np.searchsorted(21.9 + np.cumsum(c[o]), budget))
    return E.boost(E.sub(d, np.sort(o[:n])), 2.2)
for scene in ("garden", "bath", "bed"):
    d, intr = E.load(scene); d = E.base_filter(d)
    E.VIEWS = TEST; ref = E.render(d, intr)
    for name, vs in SETS.items():
        E.VIEWS = vs; imp = E.importance(d, intr); x = sel(d, intr, imp)
        E.VIEWS = TEST; ps, ho = E.quality(ref, E.render(x, intr))
        E.VIEWS = SETS["cur5 (±0.25)"]; ps0, ho0 = E.quality(E.render(d, intr), E.render(x, intr))
        print(scene, name, len(x["op"]), "walk-views PSNR %.1f holes %.1f%% | capture-views PSNR %.1f holes %.1f%%" % (ps.mean(), 100 * ho.mean(), ps0.mean(), 100 * ho0.mean()), flush=True)
