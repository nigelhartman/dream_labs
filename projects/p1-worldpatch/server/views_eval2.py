import sys; sys.path.insert(0, "/exp")
import numpy as np, torch
import exp_prune as E
from gsplat import rasterization
TEST = [(0.6, 0, 0), (-0.6, 0, 0), (0, 0, 0.6), (0.4, 0, 0.4), (-0.4, 0, -0.3), (0, -0.25, 0)]
CUR = [(0, 0, 0), (-0.25, 0, 0), (0.25, 0, 0), (0, 0, 0.25), (0, -0.15, 0)]
WIDE = CUR + [(-0.5, 0, 0), (0.5, 0, 0), (0, 0, 0.5), (0.35, 0, 0.35), (-0.35, 0, 0.35)]
def per_view(d, intr, vs):
    E.VIEWS = vs
    means, quats, scales, ops, _ = E.tensors(d); vm, Ks, W, H = E.views(intr); out = []
    for v in range(len(vs)):
        ones = torch.ones(len(ops), 1, device=E.DEV, requires_grad=True)
        col, _, _ = rasterization(means, quats, scales, ops, ones, vm[v:v + 1], Ks[v:v + 1], W, H, packed=True)
        col.sum().backward(); out.append(ones.grad[:, 0].cpu().numpy())
    return np.stack(out)
def sel(d, intr, imp, budget=65):
    a = 1 / (1 + np.exp(-d["op"].astype(np.float64))); af = np.clip(1 - (1 - a) ** 2.2, 1e-4, .999)
    dd = dict(d); dd["op"] = np.log(af / (1 - af)).astype(np.float32)
    c = E.splat_cost_ms(dd, intr); o = np.argsort(-(imp / c)); o = o[imp[o] > 0]
    n = int(np.searchsorted(21.9 + np.cumsum(c[o]), budget)); return E.boost(E.sub(d, np.sort(o[:n])), 2.2)
for scene in ("garden", "bath", "bed"):
    d, intr = E.load(scene); d = E.base_filter(d)
    E.VIEWS = TEST; ref_w = E.render(d, intr); E.VIEWS = CUR; ref_c = E.render(d, intr)
    P = per_view(d, intr, WIDE)
    variants = {"cur5 max": P[:5].max(0)}
    for w in (0.5, 0.3):
        wts = np.array([1, 1, 1, 1, 1] + [w] * 5)[:, None]
        variants[f"wide10 max, outer x{w}"] = (P * wts).max(0)
    for k, imp in variants.items():
        x = sel(d, intr, imp)
        E.VIEWS = TEST; pw, hw = E.quality(ref_w, E.render(x, intr)); E.VIEWS = CUR; pc, hc = E.quality(ref_c, E.render(x, intr))
        print(scene, k, len(x["op"]), "walk PSNR %.1f holes %.1f%% | capture PSNR %.1f holes %.1f%%" % (pw.mean(), 100 * hw.mean(), pc.mean(), 100 * hc.mean()), flush=True)
