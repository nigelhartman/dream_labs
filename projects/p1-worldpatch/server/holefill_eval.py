# 12-11 morning: hole filling + mild splat enlargement on top of the 10-view knapsack (65/80 ms).
import sys; sys.path.insert(0, "/exp")
import numpy as np, torch
import exp_prune as E
from gsplat import rasterization
TEST = [(0.6, 0, 0), (-0.6, 0, 0), (0, 0, 0.6), (0.4, 0, 0.4), (-0.4, 0, -0.3), (0, -0.25, 0)]
CUR = [(0, 0, 0), (-0.25, 0, 0), (0.25, 0, 0), (0, 0, 0.25), (0, -0.15, 0)]
WIDE = CUR + [(-0.5, 0, 0), (0.5, 0, 0), (0, 0, 0.5), (0.35, 0, 0.35), (-0.35, 0, 0.35)]
WTS = np.array([1.0] * 5 + [0.5] * 5)

def per_view(d, intr, mask=None):
    E.VIEWS = WIDE
    means, quats, scales, ops, _ = E.tensors(d); vm, Ks, W, H = E.views(intr); out = []
    for v in range(len(WIDE)):
        ones = torch.ones(len(ops), 1, device=E.DEV, requires_grad=True)
        col, _, _ = rasterization(means, quats, scales, ops, ones, vm[v:v + 1], Ks[v:v + 1], W, H, packed=True)
        (col if mask is None else col * mask[v:v + 1]).sum().backward(); out.append(ones.grad[:, 0].cpu().numpy())
    return np.stack(out)

def prep(d, enlarge):
    a = 1 / (1 + np.exp(-d["op"].astype(np.float64))); af = np.clip(1 - (1 - a) ** 2.2, 1e-4, .999)
    dd = dict(d); dd["op"] = np.log(af / (1 - af)).astype(np.float32); dd["ls"] = d["ls"] + np.float32(np.log(enlarge))
    return dd

def sel(d, intr, imp, budget, enlarge=1.0):
    dd = prep(d, enlarge); c = E.splat_cost_ms(dd, intr); o = np.argsort(-(imp / c)); o = o[imp[o] > 0]
    n = int(np.searchsorted(21.9 + np.cumsum(c[o]), budget)); return np.sort(o[:n])

def final(d, idx, enlarge):
    return E.sub(prep(d, enlarge), idx)

def holefill(d, intr, imp, budget, enlarge, lam, iters=2):
    idx = sel(d, intr, imp, budget, enlarge)
    E.VIEWS = WIDE; _, a_full = E.render(prep(d, enlarge), intr)
    for _ in range(iters):
        _, a_s = E.render(final(d, idx, enlarge), intr)
        hole = ((a_full > 0.8) & (a_s < 0.6)).float()[..., 0]  # V,H,W
        hp = (per_view(prep(d, enlarge), intr, hole[..., None]) * WTS[:, None]).max(0)
        idx = sel(d, intr, imp + lam * hp, budget, enlarge)
    return idx

for scene in ("garden", "bath", "bed"):
    d, intr = E.load(scene); d = E.base_filter(d)
    E.VIEWS = TEST; ref_w = E.render(d, intr); E.VIEWS = CUR; ref_c = E.render(d, intr)
    imp = (per_view(d, intr) * WTS[:, None]).max(0)
    for budget in (65, 80):
        runs = {"base": lambda: (sel(d, intr, imp, budget), 1.0)}
        for en in (1.0, 1.1):
            for lam in (2.0, 5.0):
                runs[f"fill lam{lam} x{en}"] = (lambda en=en, lam=lam: (holefill(d, intr, imp, budget, en, lam), en))
        runs["enlarge x1.1"] = lambda: (sel(d, intr, imp, budget, 1.1), 1.1)
        for k, f in runs.items():
            idx, en = f(); x = final(d, idx, en)
            E.VIEWS = TEST; pw, hw = E.quality(ref_w, E.render(x, intr)); E.VIEWS = CUR; pc, hc = E.quality(ref_c, E.render(x, intr))
            print(scene, budget, k, len(idx), "walk PSNR %.1f holes %.2f%% | capture PSNR %.1f holes %.2f%%" % (pw.mean(), 100 * hw.mean(), pc.mean(), 100 * hc.mean()), flush=True)
        torch.cuda.empty_cache()
