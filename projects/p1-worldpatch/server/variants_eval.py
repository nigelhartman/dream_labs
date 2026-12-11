import sys; sys.path.insert(0, "/exp")
import numpy as np
import exp_prune as E
def sel(d, intr, imp, budget):
    a = 1 / (1 + np.exp(-d["op"].astype(np.float64))); af = np.clip(1 - (1 - a) ** 2.2, 1e-4, .999)
    dd = dict(d); dd["op"] = np.log(af / (1 - af)).astype(np.float32)
    c = E.splat_cost_ms(dd, intr)
    o = np.argsort(-(imp / c)); o = o[imp[o] > 0]
    n = int(np.searchsorted(21.9 + np.cumsum(c[o]), budget))
    return E.boost(E.sub(d, np.sort(o[:n])), 2.2)
for scene in ("garden", "bath", "bed"):
    d, intr = E.load(scene); d = E.base_filter(d)
    ref = E.render(d, intr)
    s = np.sort(np.exp(d["ls"]), 1)
    ratio = s[:, 2] / np.maximum(s[:, 1], 1e-9)
    imp = E.importance(d, intr)
    rows = {"base65": sel(d, intr, imp, 65)}
    for r in (20, 10):
        k = ratio <= r
        dk = E.sub(d, np.nonzero(k)[0])
        rows[f"needle<={r} ({100*(1-k.mean()):.1f}% cut)"] = sel(dk, intr, imp[k], 65)
    for g in (1.15, 1.3):
        dg = E.grow(d, g)
        rows[f"grow{g}"] = sel(dg, intr, E.importance(dg, intr), 65)
    for k, x in rows.items():
        ps, ho = E.quality(ref, E.render(x, intr))
        print(scene, k, len(x["op"]), "pred %.0f" % E.cost(x, intr)[1], "PSNR %.1f" % ps.mean(), "holes %.1f%%" % (100 * ho.mean()), flush=True)
