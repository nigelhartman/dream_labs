#!/usr/bin/env python3
"""Batch-run splat_optimize.py on every SHARP ply in recordings/gpu3d + recordings/worldpatch,
writing <name>_50k/150k/300k.ply (+ .json sidecars) and a quick PNG preview (front projection) to recordings/splatlab/.
Usage: python3 scripts/splat_batch.py [--sizes 50,150,300] [--only cafe_splat] [--extra-args "..."]
"""
import argparse, glob, os, subprocess, sys
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'recordings', 'splatlab')
sys.path.insert(0, os.path.join(ROOT, 'scripts'))
import splat_optimize as so  # noqa


def preview_png(ply, png, size=384):
    from PIL import Image
    e, _ = so.read_ply(ply)
    v = e['vertex']
    x, y, z = v['x'], v['y'], v['z']
    f = 753.0 * size / 768.0
    m = z > 0.05
    u = (f * x[m] / z[m] + size / 2).astype(int)
    w = (f * y[m] / z[m] + size / 2).astype(int)
    C0 = 0.28209479177387814
    col = np.clip(0.5 + C0 * np.stack([v['f_dc_0'], v['f_dc_1'], v['f_dc_2']], 1)[m], 0, 1)
    ok = (u >= 0) & (u < size) & (w >= 0) & (w < size)
    order = np.argsort(-z[m][ok])  # far first, near overwrite
    img = np.zeros((size, size, 3), np.float32)
    img[w[ok][order], u[ok][order]] = col[ok][order]
    Image.fromarray((img * 255).astype(np.uint8)).save(png)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--sizes', default='50,150,300')
    ap.add_argument('--only', default='')
    ap.add_argument('--extra-args', default='--max-depth 20 --spz')
    ap.add_argument('--preview-only', default='')
    a = ap.parse_args()
    if a.preview_only:
        for p in a.preview_only.split(','):
            preview_png(p, os.path.splitext(p)[0] + '_preview.png')
        return
    srcs = sorted(glob.glob(os.path.join(ROOT, 'recordings', 'gpu3d', '*.ply')) +
                  glob.glob(os.path.join(ROOT, 'recordings', 'worldpatch', '**', '*.ply'), recursive=True))
    for s in srcs:
        name = os.path.splitext(os.path.basename(s))[0]
        if a.only and a.only not in name:
            continue
        for k in a.sizes.split(','):
            dst = os.path.join(OUT, f'{name}_{k}k.ply')
            cmd = [sys.executable, os.path.join(ROOT, 'scripts', 'splat_optimize.py'), s, dst,
                   '--max-splats', str(int(k) * 1000)] + a.extra_args.split()
            r = subprocess.run(cmd, capture_output=True, text=True)
            print(name, k, r.stdout.strip()[:300], r.stderr.strip()[:300])
            if k == a.sizes.split(',')[0] and r.returncode == 0:
                preview_png(dst, os.path.splitext(dst)[0] + '_preview.png')


if __name__ == '__main__':
    main()
