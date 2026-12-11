import sys; sys.path.insert(0, "/exp")
import numpy as np
import exp_prune as E
d, intr = E.load("garden"); d = E.base_filter(d)
ref = E.render(d, intr)
c = None
def sel(imp, c):
    o = np.argsort(-(imp / c)); cum = 21.9 + np.cumsum(c[o]); n = int(np.searchsorted(cum, 65)); return np.sort(o[:n])
a = 1 / (1 + np.exp(-d["op"].astype(np.float64)))
afin = 1 - (1 - a) ** 2.2
dd = dict(d); dd["op"] = np.log(np.clip(afin, 1e-4, .999) / (1 - np.clip(afin, 1e-4, .999))).astype(np.float32)
c = E.splat_cost_ms(dd, intr)
area = (c - 78.7e-6) / 1.86 * intr["width"] * intr["height"]
cands = {"gsplat": E.importance(d, intr)}
for p in (1.0, 0.75, 0.5):
    cands[f"proxy^{p}"] = afin * np.minimum(area, 400.0) ** p
cands["old_grid"] = None
for k, imp in cands.items():
    if imp is None:
        x = E.grid_thin(d, intr, 300000)
    else:
        x = E.boost(E.sub(d, sel(imp, c)), 2.2)
    ps, ho = E.quality(ref, E.render(x, intr))
    print(k, len(x["op"]), "pred %.0f" % E.cost(x, intr)[1], "PSNR %.1f" % ps.mean(), "holes %.1f%%" % (100 * ho.mean()), flush=True)
