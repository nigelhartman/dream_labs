#!/usr/bin/env python3
"""Generate tiny synthetic probe files for Lens Studio import tests (stdlib only).

Outputs (next to this script unless --out is given):
  probe_splat.ply       3DGS layout, binary_little_endian, DC color only (no f_rest)
  probe_splat_sh3.ply   same + f_rest_0..44 (zeros) = full degree-3 SH layout (as written by INRIA 3DGS)
  probe_points.ply      plain point cloud: x y z float + red green blue uchar

Shape: Fibonacci sphere shell, radius 0.3 (units = metres, as in typical 3DGS captures;
LS may interpret them as cm -> set GaussianSplattingAsset.scale = 100 if it looks tiny).

Run:  python3 -I make_splat.py [--n 3000] [--radius 0.3] [--out DIR]
"""
import argparse
import colorsys
import math
import os
import struct

SH_C0 = 0.28209479177387814


def fib_sphere(n, r):
    golden = math.pi * (3.0 - math.sqrt(5.0))
    for i in range(n):
        y = 1.0 - (i / float(n - 1)) * 2.0
        rad = math.sqrt(max(0.0, 1.0 - y * y))
        th = golden * i
        yield (math.cos(th) * rad * r, y * r, math.sin(th) * rad * r)


def color_for(p, r):
    # hue around the Y axis, brightness by height -> very visibly "colorful"
    hue = (math.atan2(p[2], p[0]) / (2 * math.pi)) % 1.0
    val = 0.75 + 0.25 * (p[1] / r)
    return colorsys.hsv_to_rgb(hue, 0.9, max(0.3, min(1.0, val)))


def write_splat(path, pts, cols, with_rest, splat_size, opacity):
    props = ["x", "y", "z", "nx", "ny", "nz", "f_dc_0", "f_dc_1", "f_dc_2"]
    if with_rest:
        props += ["f_rest_%d" % i for i in range(45)]
    props += ["opacity", "scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3"]
    header = "ply\nformat binary_little_endian 1.0\n"
    header += "comment synthetic probe splat (colorful sphere shell)\n"
    header += "element vertex %d\n" % len(pts)
    header += "".join("property float %s\n" % p for p in props)
    header += "end_header\n"
    log_s = math.log(splat_size)                      # scales stored as log(sigma)
    logit_o = math.log(opacity / (1.0 - opacity))     # opacity stored pre-sigmoid
    fmt = "<%df" % len(props)
    with open(path, "wb") as f:
        f.write(header.encode("ascii"))
        for p, c in zip(pts, cols):
            row = [p[0], p[1], p[2], 0.0, 0.0, 0.0]
            row += [(ch - 0.5) / SH_C0 for ch in c]   # DC SH coefficient from linear-ish RGB
            if with_rest:
                row += [0.0] * 45
            row += [logit_o, log_s, log_s, log_s, 1.0, 0.0, 0.0, 0.0]  # rot = (w,x,y,z) identity
            f.write(struct.pack(fmt, *row))


def write_points(path, pts, cols):
    header = (
        "ply\nformat binary_little_endian 1.0\n"
        "comment synthetic probe point cloud\n"
        "element vertex %d\n"
        "property float x\nproperty float y\nproperty float z\n"
        "property uchar red\nproperty uchar green\nproperty uchar blue\n"
        "end_header\n" % len(pts)
    )
    with open(path, "wb") as f:
        f.write(header.encode("ascii"))
        for p, c in zip(pts, cols):
            f.write(struct.pack("<3f3B", p[0], p[1], p[2], *[int(round(ch * 255)) for ch in c]))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=3000)
    ap.add_argument("--radius", type=float, default=0.3)
    ap.add_argument("--splat-size", type=float, default=0.012, help="gaussian sigma in metres")
    ap.add_argument("--opacity", type=float, default=0.95)
    ap.add_argument("--out", default=os.path.dirname(os.path.abspath(__file__)))
    a = ap.parse_args()
    pts = list(fib_sphere(a.n, a.radius))
    cols = [color_for(p, a.radius) for p in pts]
    os.makedirs(a.out, exist_ok=True)
    outs = {
        "probe_splat.ply": lambda pth: write_splat(pth, pts, cols, False, a.splat_size, a.opacity),
        "probe_splat_sh3.ply": lambda pth: write_splat(pth, pts, cols, True, a.splat_size, a.opacity),
        "probe_points.ply": lambda pth: write_points(pth, pts, cols),
    }
    for name, fn in outs.items():
        pth = os.path.join(a.out, name)
        fn(pth)
        print("%s  %d points  %d bytes" % (pth, len(pts), os.path.getsize(pth)))


if __name__ == "__main__":
    main()
