# Writes depth-sorted copies of the bench splats: <job>-far.spz (far first = back-to-front) and <job>-near.spz
import gzip, sys
import numpy as np
from pathlib import Path
from plyfile import PlyData

OUT = Path("/outputs")

def write_spz(d, path):
    n = len(d["opacity"])
    fixed = np.round(d["xyz"].astype(np.float64) * 4096).astype(np.int32)
    pos = np.stack([fixed & 0xFF, (fixed >> 8) & 0xFF, (fixed >> 16) & 0xFF], -1).astype(np.uint8).reshape(-1)
    u8 = lambda a: np.clip(np.round(a), 0, 255).astype(np.uint8)
    alpha = u8(1 / (1 + np.exp(-d["opacity"].astype(np.float64))) * 255)
    col = u8(d["f_dc"] * (0.15 * 255) + 127.5).reshape(-1)
    scl = u8((d["scale"] + 10) * 16).reshape(-1)
    q = np.concatenate([d["rot"][:, 1:4], d["rot"][:, :1]], 1).astype(np.float64)
    ln = np.linalg.norm(q, axis=1)
    bad = ~(np.isfinite(ln) & (ln > 0)); q[bad] = [0, 0, 0, 1]; ln[bad] = 1
    sgn = np.where(q[:, 3] < 0, -127.5, 127.5) / ln
    rot = u8(q[:, :3] * sgn[:, None] + 127.5).reshape(-1)
    hdr = np.array([0x5053474E, 2, n], dtype="<u4").tobytes() + bytes([0, 12, 0, 0])
    Path(path).write_bytes(gzip.compress(hdr + pos.tobytes() + alpha.tobytes() + col.tobytes() + scl.tobytes() + rot.tobytes(), 6))

for job in sys.argv[1:]:
    v = PlyData.read(str(OUT / f"{job}.ply"))["vertex"]
    d = {"xyz": np.stack([v["x"], v["y"], v["z"]], 1).astype(np.float32),
         "f_dc": np.stack([v[f"f_dc_{i}"] for i in range(3)], 1).astype(np.float32),
         "opacity": np.asarray(v["opacity"], np.float32),
         "scale": np.stack([v[f"scale_{i}"] for i in range(3)], 1).astype(np.float32),
         "rot": np.stack([v[f"rot_{i}"] for i in range(4)], 1).astype(np.float32)}
    dist = np.linalg.norm(d["xyz"], axis=1)  # capture camera at the origin
    for tag, order in (("far", np.argsort(-dist)), ("near", np.argsort(dist))):
        write_spz({k: a[order] for k, a in d.items()}, OUT / f"{job}-{tag}.spz")
    print(job, len(dist), "z range", float(d["xyz"][:, 2].min()), float(d["xyz"][:, 2].max()))
