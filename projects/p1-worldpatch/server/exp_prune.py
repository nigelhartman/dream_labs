# Splat pruning experiments: device cost model vs. image quality from several viewpoints near the capture pose.
# Device model (SPECS, 12-11 bench, 6 points, fit within ~3%):  ms = 21.9 + 1.86 * overdraw + 78.7 * Msplats
# overdraw = sum of splat screen footprints (renderer cutoff at alpha 1/255) / image area, at the capture camera.
import json, sys, time
import numpy as np
import torch
from plyfile import PlyData
from gsplat import rasterization

DEV = "cuda"
OUT = "/exp"


def load(name):
    v = PlyData.read(f"{OUT}/{name}_raw.ply")["vertex"]
    j = json.load(open(f"{OUT}/{name}.json"))
    d = {"xyz": np.stack([v["x"], v["y"], v["z"]], 1).astype(np.float32),
         "fdc": np.stack([v[f"f_dc_{i}"] for i in range(3)], 1).astype(np.float32),
         "op": np.asarray(v["opacity"], np.float32),
         "ls": np.stack([v[f"scale_{i}"] for i in range(3)], 1).astype(np.float32),
         "rot": np.stack([v[f"rot_{i}"] for i in range(4)], 1).astype(np.float32)}
    return d, j["intrinsics"]


def base_filter(d):
    """Same geometric filters as production optimize() (depth 30 m, alpha >= 0.05, scale range)."""
    z = d["xyz"][:, 2]
    a = 1 / (1 + np.exp(-d["op"]))
    smax = np.exp(d["ls"]).max(1)
    keep = (z > 0.05) & (z <= 30) & (a >= 0.05) & (smax >= 1e-4) & (smax <= 0.5) & np.isfinite(d["xyz"]).all(1)
    return {k: v[keep] for k, v in d.items()}


def sub(d, idx):
    return {k: v[idx] for k, v in d.items()}


def cost(d, intr):
    W, H, F = intr["width"], intr["height"], intr["fx"]
    z = np.abs(d["xyz"][:, 2]).clip(0.05)
    s = np.sort(np.exp(d["ls"].astype(np.float64)), 1)
    a = 1 / (1 + np.exp(-d["op"].astype(np.float64)))
    k2 = np.clip(2 * np.log(np.maximum(255 * a, 1.0001)), 0, 9)
    area = np.pi * k2 * (F / z) ** 2 * s[:, 2] * s[:, 1]
    inview = (np.abs(d["xyz"][:, 0] / z * F) < W) & (np.abs(d["xyz"][:, 1] / z * F) < H)
    od = float(area[inview].sum() / (W * H))
    n = len(a) / 1e6
    return od, 21.9 + 1.86 * od + 78.7 * n


# viewpoints around the capture pose (opencv: x right, y down, z forward), metres
VIEWS = [(0, 0, 0), (-0.25, 0, 0), (0.25, 0, 0), (0, 0, 0.25), (0, -0.15, 0)]


def tensors(d):
    t = lambda a: torch.from_numpy(np.ascontiguousarray(a)).to(DEV)
    rgb = np.clip(d["fdc"] * 0.28209479 + 0.5, 0, 1)
    return t(d["xyz"]), t(d["rot"]), t(np.exp(d["ls"])), t(1 / (1 + np.exp(-d["op"]))), t(rgb)


def views(intr, scale=0.5):
    W, H = int(intr["width"] * scale), int(intr["height"] * scale)
    K = torch.tensor([[intr["fx"] * scale, 0, intr["cx"] * scale], [0, intr["fy"] * scale, intr["cy"] * scale], [0, 0, 1]],
                     dtype=torch.float32, device=DEV)
    vms = []
    for (x, y, z) in VIEWS:
        m = torch.eye(4, device=DEV)
        m[0, 3], m[1, 3], m[2, 3] = -x, -y, -z  # camera translated by (x,y,z): world->cam subtracts it
        vms.append(m)
    return torch.stack(vms), K[None].expand(len(VIEWS), 3, 3).contiguous(), W, H


def render(d, intr):
    means, quats, scales, ops, rgb = tensors(d)
    vm, Ks, W, H = views(intr)
    with torch.no_grad():
        col, alp, _ = rasterization(means, quats, scales, ops, rgb, vm, Ks, W, H, packed=True)
    return col.clamp(0, 1), alp


def importance(d, intr):
    """Total blend weight (T * alpha summed over pixels) of every splat, max over the viewpoints."""
    means, quats, scales, ops, _ = tensors(d)
    vm, Ks, W, H = views(intr)
    best = torch.zeros(len(ops), device=DEV)
    for v in range(len(VIEWS)):
        ones = torch.ones(len(ops), 1, device=DEV, requires_grad=True)
        col, _, _ = rasterization(means, quats, scales, ops, ones, vm[v:v + 1], Ks[v:v + 1], W, H, packed=True)
        col.sum().backward()
        best = torch.maximum(best, ones.grad[:, 0])
    return best.cpu().numpy()


def quality(ref, var):
    rc, ra = ref
    vc, va = var
    mse = ((rc - vc) ** 2).mean(dim=(1, 2, 3))
    psnr = (-10 * torch.log10(mse.clamp(1e-10))).cpu().numpy()
    holes = ((ra > 0.9) & (va < 0.6)).float().mean(dim=(1, 2, 3)).cpu().numpy()
    return psnr, holes


def grid_thin(d, intr, max_splats, grow_scales=True):
    """Port of production optimize(): one splat per pixel cell (highest alpha), grow the kept ones."""
    a = 1 / (1 + np.exp(-d["op"]))
    xyz = d["xyz"]
    z = np.maximum(xyz[:, 2], 1e-3)
    u = intr["fx"] * xyz[:, 0] / z + intr["cx"]
    v = intr["fy"] * xyz[:, 1] / z + intr["cy"]
    cell = max(1.0, float(np.sqrt(len(a) / max_splats)) * 1.15)
    for _ in range(6):
        key = np.floor(u / cell).astype(np.int64) * 100003 + np.floor(v / cell).astype(np.int64)
        order = np.lexsort((-a, key))
        ks = key[order]
        first = np.ones(len(order), bool)
        first[1:] = ks[1:] != ks[:-1]
        sel = order[first]
        if len(sel) <= max_splats:
            break
        cell *= 1.04
    out = sub(d, np.sort(sel))
    if grow_scales:
        out = dict(out)
        out["ls"] = out["ls"] + float(np.log(max(1.0, cell * 0.85)))
    return out


def report(tag, name, d, intr, ref):
    od, ms = cost(d, intr)
    psnr, holes = quality(ref, render(d, intr))
    r = {"scene": name, "variant": tag, "n": len(d["op"]), "overdraw": round(od, 1), "pred_ms": round(ms, 1),
         "pred_fps": round(1000 / ms, 1), "psnr_center": round(float(psnr[0]), 2), "psnr_moved_min": round(float(psnr[1:].min()), 2),
         "holes_center_pct": round(float(holes[0]) * 100, 2), "holes_moved_max_pct": round(float(holes[1:].max()) * 100, 2)}
    print(json.dumps(r), flush=True)
    return r


def boost(d, k):
    """Raise kept splats' opacity: a' = 1 - (1 - a)^k (fills see-through holes, no extra area beyond the alpha cutoff)."""
    d = dict(d)
    a = 1 / (1 + np.exp(-d["op"].astype(np.float64)))
    a2 = np.clip(1 - (1 - a) ** k, 1e-4, 0.999)
    d["op"] = np.log(a2 / (1 - a2)).astype(np.float32)
    return d


def grow(d, g):
    d = dict(d)
    d["ls"] = d["ls"] + np.float32(np.log(g))
    return d


def splat_cost_ms(d, intr):
    """Per-splat device cost (ms) from the fitted model: area share * 1.86 + 78.7e-6 per splat."""
    W, H, F = intr["width"], intr["height"], intr["fx"]
    z = np.abs(d["xyz"][:, 2]).clip(0.05)
    s = np.sort(np.exp(d["ls"].astype(np.float64)), 1)
    a = 1 / (1 + np.exp(-d["op"].astype(np.float64)))
    k2 = np.clip(2 * np.log(np.maximum(255 * a, 1.0001)), 0, 9)
    area = np.pi * k2 * (F / z) ** 2 * s[:, 2] * s[:, 1]
    inview = (np.abs(d["xyz"][:, 0] / z * F) < W) & (np.abs(d["xyz"][:, 1] / z * F) < H)
    return 1.86 * area * inview / (W * H) + 78.7e-6


def knapsack(d, intr, imp, budget_ms, power=1.0):
    """Greedy: best contribution per ms first, until the predicted frame time reaches budget_ms."""
    c = splat_cost_ms(d, intr)
    score = imp / c ** power
    order = np.argsort(-score)
    cum = 21.9 + np.cumsum(c[order])
    n = int(np.searchsorted(cum, budget_ms))
    return np.sort(order[:n])


if __name__ == "__main__":
    names = sys.argv[1:] or ["garden", "bath", "bed"]
    allr = []
    for name in names:
        raw, intr = load(name)
        d = base_filter(raw)
        ref = render(d, intr)
        imp = importance(d, intr)
        order = np.argsort(-imp)
        c = splat_cost_ms(d, intr)
        for budget in (50, 65, 80):
            # plain top-N with the same predicted frame time, for a fair comparison
            cum = 21.9 + np.cumsum(c[order])
            n = int(np.searchsorted(cum, budget))
            allr.append(report(f"top{n // 1000}k@{budget}ms_b2.2", name, boost(sub(d, np.sort(order[:n])), 2.2), intr, ref))
            for pw in (0.5, 1.0):
                idx = knapsack(d, intr, imp, budget, pw)
                allr.append(report(f"knap{len(idx) // 1000}k@{budget}ms_p{pw}_b2.2", name, boost(sub(d, idx), 2.2), intr, ref))
    json.dump(allr, open(f"{OUT}/results_v3.json", "w"), indent=1)
