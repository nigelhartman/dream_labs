#!/usr/bin/env python3
"""splat_optimize.py: clean + decimate an Apple SHARP Gaussian-splat .ply for Lens Studio / SPECS.

Usage:
  python3 scripts/splat_optimize.py in.ply out.ply --max-splats 150000 --max-depth 8 --min-opacity 0.05

What it does (numpy only, raw binary parser, no plyfile):
  * Parses the SHARP binary_little_endian ply: the vertex element (x y z f_dc_0..2 opacity scale_0..2 rot_0..3,
    any extra float props are carried through if --keep-extra) plus the trailing metadata elements
    (extrinsic[16] intrinsic[9] image_size[2] frame[2] disparity[2] color_space version[3]).
  * Writes the camera metadata to <out>.json (sidecar).
  * Filters: non-finite, depth (z) <= min-depth or > max-depth, "sky" (top rows of the image with large depth),
    sigmoid(opacity) < min-opacity, degenerate scales (log-scale out of range / extreme anisotropy).
  * Ranks by importance = sigmoid(opacity) * exp(s0+s1+s2) (volume; --rank area uses exp(2/3*sum)) and keeps the top N.
  * Writes a clean standard 3DGS ply: vertex element only, x y z nx ny nz f_dc_0..2 opacity scale_0..2 rot_0..3.
  * Coordinates stay in SHARP/OpenCV convention (x right, y down, z forward, metres, camera at origin) unless
    --to-ls is given (then y,z are negated => Lens Studio y-up / camera looking down -Z, still metres;
    quaternions are converted accordingly).
"""
import argparse, json, os, sys, time
import numpy as np

PLY_TYPES = {
    'char': 'i1', 'int8': 'i1', 'uchar': 'u1', 'uint8': 'u1',
    'short': 'i2', 'int16': 'i2', 'ushort': 'u2', 'uint16': 'u2',
    'int': 'i4', 'int32': 'i4', 'uint': 'u4', 'uint32': 'u4',
    'float': 'f4', 'float32': 'f4', 'double': 'f8', 'float64': 'f8',
}


def read_ply(path):
    with open(path, 'rb') as f:
        data = f.read()
    end = data.find(b'end_header\n')
    if end < 0:
        raise ValueError('no end_header')
    header = data[:end].decode('ascii', 'replace').splitlines()
    body_off = end + len(b'end_header\n')
    if 'binary_little_endian' not in header[1]:
        raise ValueError('only binary_little_endian supported, got ' + header[1])
    elements = []  # (name, count, [(prop, dtype)])
    for line in header:
        p = line.split()
        if not p:
            continue
        if p[0] == 'element':
            elements.append([p[1], int(p[2]), []])
        elif p[0] == 'property':
            if p[1] == 'list':
                raise ValueError('list properties not supported')
            elements[-1][2].append((p[2], '<' + PLY_TYPES[p[1]]))
    out = {}
    off = body_off
    for name, count, props in elements:
        dt = np.dtype(props)
        n = dt.itemsize * count
        out[name] = np.frombuffer(data, dtype=dt, count=count, offset=off)
        off += n
    if off != len(data):
        print(f'[warn] {len(data) - off} trailing bytes not parsed', file=sys.stderr)
    return out, elements


def sigmoid(x):
    return 1.0 / (1.0 + np.exp(-x))


def quat_to_mat(q):
    """q: (n,4) w,x,y,z normalised -> (n,3,3)"""
    w, x, y, z = q.T
    R = np.empty((len(q), 3, 3), np.float64)
    R[:, 0, 0] = 1 - 2 * (y * y + z * z); R[:, 0, 1] = 2 * (x * y - w * z); R[:, 0, 2] = 2 * (x * z + w * y)
    R[:, 1, 0] = 2 * (x * y + w * z); R[:, 1, 1] = 1 - 2 * (x * x + z * z); R[:, 1, 2] = 2 * (y * z - w * x)
    R[:, 2, 0] = 2 * (x * z - w * y); R[:, 2, 1] = 2 * (y * z + w * x); R[:, 2, 2] = 1 - 2 * (x * x + y * y)
    return R


def mat_to_quat(R):
    """(n,3,3) proper rotations -> (n,4) w,x,y,z"""
    n = len(R)
    q = np.empty((n, 4))
    tr = R[:, 0, 0] + R[:, 1, 1] + R[:, 2, 2]
    c0 = tr > 0
    c1 = (~c0) & (R[:, 0, 0] > R[:, 1, 1]) & (R[:, 0, 0] > R[:, 2, 2])
    c2 = (~c0) & (~c1) & (R[:, 1, 1] > R[:, 2, 2])
    c3 = (~c0) & (~c1) & (~c2)
    s = np.sqrt(np.maximum(tr[c0] + 1, 1e-12)) * 2
    q[c0] = np.c_[0.25 * s, (R[c0, 2, 1] - R[c0, 1, 2]) / s, (R[c0, 0, 2] - R[c0, 2, 0]) / s, (R[c0, 1, 0] - R[c0, 0, 1]) / s]
    s = np.sqrt(np.maximum(1 + R[c1, 0, 0] - R[c1, 1, 1] - R[c1, 2, 2], 1e-12)) * 2
    q[c1] = np.c_[(R[c1, 2, 1] - R[c1, 1, 2]) / s, 0.25 * s, (R[c1, 0, 1] + R[c1, 1, 0]) / s, (R[c1, 0, 2] + R[c1, 2, 0]) / s]
    s = np.sqrt(np.maximum(1 + R[c2, 1, 1] - R[c2, 0, 0] - R[c2, 2, 2], 1e-12)) * 2
    q[c2] = np.c_[(R[c2, 0, 2] - R[c2, 2, 0]) / s, (R[c2, 0, 1] + R[c2, 1, 0]) / s, 0.25 * s, (R[c2, 1, 2] + R[c2, 2, 1]) / s]
    s = np.sqrt(np.maximum(1 + R[c3, 2, 2] - R[c3, 0, 0] - R[c3, 1, 1], 1e-12)) * 2
    q[c3] = np.c_[(R[c3, 1, 0] - R[c3, 0, 1]) / s, (R[c3, 0, 2] + R[c3, 2, 0]) / s, (R[c3, 1, 2] + R[c3, 2, 1]) / s, 0.25 * s]
    return q / np.linalg.norm(q, axis=1, keepdims=True)


def merge_lod(v, idx, target, f, depth_k=2.0):
    """Cluster splats v[idx] in camera-space cells (u px, v px, log z) and merge each cluster into one Gaussian
    (opacity/area-weighted moments). Binary-searches the cell size so the cluster count ~= target.
    Returns a structured array with the 3DGS vertex fields (opacity as logit, scale as log)."""
    x = v['x'][idx].astype(np.float64); y = v['y'][idx].astype(np.float64); z = v['z'][idx].astype(np.float64)
    u = f * x / z; w_ = f * y / z; lz = np.log(z)

    def keys(cell):
        dz = depth_k * cell / f
        a = np.floor(u / cell).astype(np.int64); b = np.floor(w_ / cell).astype(np.int64); c = np.floor(lz / dz).astype(np.int64)
        return (a + 100000) * 10 ** 10 + (b + 100000) * 10 ** 4 + (c + 5000)

    lo, hi = 0.25, 64.0
    for _ in range(22):
        mid = (lo * hi) ** 0.5
        k = len(np.unique(keys(mid)))
        if k > target:
            lo = mid
        else:
            hi = mid
    cell = hi
    _, inv = np.unique(keys(cell), return_inverse=True)
    m = inv.max() + 1
    op = sigmoid(v['opacity'][idx].astype(np.float64))
    S = np.exp(np.stack([v['scale_0'][idx], v['scale_1'][idx], v['scale_2'][idx]], 1).astype(np.float64))
    q = np.stack([v['rot_0'][idx], v['rot_1'][idx], v['rot_2'][idx], v['rot_3'][idx]], 1).astype(np.float64)
    q /= np.maximum(np.linalg.norm(q, axis=1, keepdims=True), 1e-12)
    R = quat_to_mat(q)
    wt = op * (S[:, 0] * S[:, 1] * S[:, 2]) ** (2.0 / 3.0)  # opacity x area
    W = np.bincount(inv, wt, m)
    P = np.stack([x, y, z], 1)
    mu = np.stack([np.bincount(inv, wt * P[:, i], m) for i in range(3)], 1) / W[:, None]
    # second moment: sum w (Sigma_i + p p^T) / W - mu mu^T
    Sig = np.einsum('nij,nj,nkj->nik', R, S * S, R)
    M2 = np.empty((m, 3, 3))
    for i in range(3):
        for j in range(i, 3):
            val = np.bincount(inv, wt * (Sig[:, i, j] + P[:, i] * P[:, j]), m) / W
            M2[:, i, j] = val; M2[:, j, i] = val
    C = M2 - np.einsum('ni,nj->nij', mu, mu)
    evals, evecs = np.linalg.eigh(C)
    evals = np.maximum(evals, 1e-10)
    det = np.linalg.det(evecs)
    evecs[det < 0, :, 0] *= -1
    qm = mat_to_quat(evecs)
    sc = np.sqrt(evals)
    col = np.stack([np.bincount(inv, wt * v[c][idx], m) for c in ('f_dc_0', 'f_dc_1', 'f_dc_2')], 1) / W[:, None]
    # coverage-preserving opacity: sum(op_i * area_i) / area_merged, clipped
    area_m = (sc[:, 0] * sc[:, 1] * sc[:, 2]) ** (2.0 / 3.0)
    cnt = np.bincount(inv, None, m)
    opm = np.where(cnt == 1, np.bincount(inv, op, m), np.clip(W / np.maximum(area_m, 1e-12), 0, 1))
    opm = np.maximum(opm, np.bincount(inv, op, m) / cnt)  # never more transparent than the mean member
    opm = np.clip(opm, 1e-4, 0.995)
    out = {'x': mu[:, 0], 'y': mu[:, 1], 'z': mu[:, 2], 'f_dc_0': col[:, 0], 'f_dc_1': col[:, 1], 'f_dc_2': col[:, 2],
           'opacity': np.log(opm / (1 - opm)), 'scale_0': np.log(sc[:, 0]), 'scale_1': np.log(sc[:, 1]),
           'scale_2': np.log(sc[:, 2]), 'rot_0': qm[:, 0], 'rot_1': qm[:, 1], 'rot_2': qm[:, 2], 'rot_3': qm[:, 3]}
    return out, cell


SPZ_COLOR_SCALE = 0.15


def write_spz(path, out, frac_bits=12):
    """Niantic .spz v2 (gzip; header + pos 24-bit fixed, alpha u8, rgb u8, log-scale u8, quat xyz u8). SH degree 0.
    Lens Studio's RemoteMediaModule.loadResourceAsGaussianSplattingAsset accepts it (verified LS 5.25.2), no axis conversion."""
    import gzip, struct
    n = len(out)
    hdr = struct.pack('<IIIBBBB', 0x5053474E, 2, n, 0, frac_bits, 0, 0)
    P = np.stack([out['x'], out['y'], out['z']], 1).astype(np.float64)
    fx = np.round(P * (1 << frac_bits)).astype(np.int64) & 0xFFFFFF
    pos = np.stack([fx & 0xFF, (fx >> 8) & 0xFF, (fx >> 16) & 0xFF], -1).astype(np.uint8).reshape(-1)
    u8 = lambda a: np.clip(np.round(a), 0, 255).astype(np.uint8)
    alpha = u8(sigmoid(out['opacity'].astype(np.float64)) * 255)
    col = u8(np.stack([out['f_dc_0'], out['f_dc_1'], out['f_dc_2']], 1) * (SPZ_COLOR_SCALE * 255) + 127.5).reshape(-1)
    sc = u8((np.stack([out['scale_0'], out['scale_1'], out['scale_2']], 1) + 10.0) * 16.0).reshape(-1)
    q = np.stack([out['rot_0'], out['rot_1'], out['rot_2'], out['rot_3']], 1).astype(np.float64)  # w x y z
    q /= np.maximum(np.linalg.norm(q, axis=1, keepdims=True), 1e-12)
    q[q[:, 0] < 0] *= -1
    rot = u8(q[:, 1:] * 127.5 + 127.5).reshape(-1)
    with gzip.open(path, 'wb', compresslevel=9) as f:
        f.write(hdr + pos.tobytes() + alpha.tobytes() + col.tobytes() + sc.tobytes() + rot.tobytes())


def read_spz(path):
    """Decode a v2 SH0 .spz to a dict of 3DGS fields (for validation)."""
    import gzip, struct
    d = gzip.open(path).read()
    magic, ver, n, sh, fb, flags, _ = struct.unpack('<IIIBBBB', d[:16])
    assert magic == 0x5053474E and ver == 2 and sh == 0, (magic, ver, sh)
    o = 16
    p = np.frombuffer(d, np.uint8, n * 9, o).reshape(n, 3, 3).astype(np.int64); o += n * 9
    v = p[..., 0] | (p[..., 1] << 8) | (p[..., 2] << 16)
    v = np.where(v & 0x800000, v - (1 << 24), v)
    P = v / float(1 << fb)
    a = np.frombuffer(d, np.uint8, n, o) / 255.0; o += n
    c = (np.frombuffer(d, np.uint8, n * 3, o).reshape(n, 3) / 255.0 - 0.5) / SPZ_COLOR_SCALE; o += n * 3
    s = np.frombuffer(d, np.uint8, n * 3, o).reshape(n, 3) / 16.0 - 10.0; o += n * 3
    r = np.frombuffer(d, np.uint8, n * 3, o).reshape(n, 3) / 127.5 - 1.0
    w = np.sqrt(np.maximum(0, 1 - (r * r).sum(1)))
    return {'P': P, 'alpha': a, 'f_dc': c, 'log_scale': s, 'q_wxyz': np.c_[w, r]}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('input')
    ap.add_argument('output')
    ap.add_argument('--max-splats', type=int, default=150000)
    ap.add_argument('--max-depth', type=float, default=10.0, help='metres along camera z')
    ap.add_argument('--min-depth', type=float, default=0.05)
    ap.add_argument('--min-opacity', type=float, default=0.05, help='after sigmoid')
    ap.add_argument('--sky-rows', type=float, default=0.35,
                    help='top fraction of the image (by projected v) where far splats count as sky')
    ap.add_argument('--sky-depth-pct', type=float, default=90,
                    help='in the sky rows, drop splats deeper than this percentile of all depths')
    ap.add_argument('--min-log-scale', type=float, default=-9.0)
    ap.add_argument('--max-scale-m', type=float, default=0.5, help='drop splats with any axis larger than this (m)')
    ap.add_argument('--max-aniso', type=float, default=200.0, help='max/min axis ratio')
    ap.add_argument('--rank', choices=['screen', 'volume', 'area'], default='screen',
                    help='screen = sigmoid(op)*area/z^2 (default, keeps foreground detail); volume = sigmoid(op)*exp(s0+s1+s2)')
    ap.add_argument('--mode', choices=['merge', 'topk'], default='merge',
                    help='merge = cluster+merge Gaussians in camera-space cells (LOD, default); topk = keep the top-N by --rank')
    ap.add_argument('--scale-boost', type=float, default=-1,
                    help='multiply kept splat scales by this to close decimation holes; -1 = auto (candidates/kept)^(1/2), capped at 2.0')
    ap.add_argument('--to-ls', action='store_true', help='convert to LS axes (y up, -z forward)')
    ap.add_argument('--no-normals', action='store_true')
    ap.add_argument('--spz', action='store_true', help='also write <output>.spz (gzip, ~19 B/splat before gzip; LS runtime loads it)')
    args = ap.parse_args()

    t0 = time.time()
    els, layout = read_ply(args.input)
    v = els['vertex']
    n0 = len(v)
    t_parse = time.time() - t0

    meta = {'source': os.path.abspath(args.input), 'n_input': int(n0)}
    if 'intrinsic' in els:
        K = np.array(els['intrinsic']['intrinsic'], dtype=np.float64).reshape(3, 3)
        meta['intrinsic'] = K.tolist()
    else:
        K = None
    if 'extrinsic' in els:
        meta['extrinsic'] = np.array(els['extrinsic']['extrinsic'], dtype=np.float64).reshape(4, 4).tolist()
    if 'image_size' in els:
        meta['image_size'] = [int(x) for x in els['image_size']['image_size']]
    for k in ('disparity', 'frame', 'color_space', 'version'):
        if k in els:
            meta[k] = [float(x) if k == 'disparity' else int(x) for x in els[k][k]]
    meta['convention_in'] = 'opencv: x right, y down, z forward, metres, camera at origin'

    x, y, z = (v[c].astype(np.float32) for c in ('x', 'y', 'z'))
    op = sigmoid(v['opacity'].astype(np.float32))
    ls = np.stack([v['scale_0'], v['scale_1'], v['scale_2']], 1).astype(np.float32)

    keep = np.ones(n0, bool)
    stats = {}
    fin = np.isfinite(np.stack([x, y, z, op], 1)).all(1) & np.isfinite(ls).all(1)
    stats['nonfinite'] = int((~fin).sum()); keep &= fin
    dmask = (z > args.min_depth) & (z <= args.max_depth)
    stats['depth'] = int((keep & ~dmask).sum()); keep &= dmask
    # sky: project to image rows; top region + deep
    if K is not None and 'image_size' in meta:
        W, H = meta['image_size']
        with np.errstate(divide='ignore', invalid='ignore'):
            vpix = K[1, 1] * y / z + K[1, 2]
        thr = np.percentile(z[keep], args.sky_depth_pct) if keep.any() else np.inf
        sky = (vpix < args.sky_rows * H) & (z > thr)
        stats['sky'] = int((keep & sky).sum()); keep &= ~sky
        meta['sky_depth_threshold_m'] = float(thr)
    omask = op >= args.min_opacity
    stats['opacity'] = int((keep & ~omask).sum()); keep &= omask
    smax, smin = ls.max(1), ls.min(1)
    smask = (smin > args.min_log_scale) & (np.exp(smax) <= args.max_scale_m) & ((smax - smin) <= np.log(args.max_aniso))
    stats['scale'] = int((keep & ~smask).sum()); keep &= smask
    idx = np.nonzero(keep)[0]
    lsum = ls[idx].sum(1)
    if args.rank == 'volume':
        imp = op[idx] * np.exp(lsum)
    elif args.rank == 'area':
        imp = op[idx] * np.exp(lsum * (2.0 / 3.0))
    else:  # screen: projected footprint from the capture camera (SHARP splat size grows ~linearly with depth)
        imp = op[idx] * np.exp(lsum * (2.0 / 3.0)) / np.maximum(z[idx], 0.1) ** 2
    n_cand = len(idx)
    props = ['x', 'y', 'z'] + ([] if args.no_normals else ['nx', 'ny', 'nz']) + \
            ['f_dc_0', 'f_dc_1', 'f_dc_2', 'opacity', 'scale_0', 'scale_1', 'scale_2',
             'rot_0', 'rot_1', 'rot_2', 'rot_3']
    if args.mode == 'merge' and len(idx) > args.max_splats:
        f_px = float(K[0, 0]) if K is not None else 753.0
        merged, cell = merge_lod(v, idx, args.max_splats, f_px)
        n = len(merged['x'])
        out = np.zeros(n, dtype=np.dtype([(p, '<f4') for p in props]))
        for p, a in merged.items():
            out[p] = a
        meta['merge_cell_px'] = float(cell)
        stats['kept'] = int(n)
        boost = 1.0 if args.scale_boost < 0 else args.scale_boost
    else:
        if len(idx) > args.max_splats:
            top = np.argpartition(-imp, args.max_splats - 1)[:args.max_splats]
            idx = idx[top]
        idx.sort()
        stats['kept'] = int(len(idx))
        sel = v[idx]
        n = len(sel)
        out = np.zeros(n, dtype=np.dtype([(p, '<f4') for p in props]))
        for p in props:
            if p in ('nx', 'ny', 'nz'):
                continue
            out[p] = sel[p]
        boost = args.scale_boost
        if boost < 0:
            boost = min(2.0, max(1.0, (n_cand / max(n, 1)) ** 0.5))
    if boost != 1.0:
        lb = np.float32(np.log(boost))
        for p in ('scale_0', 'scale_1', 'scale_2'):
            out[p] = out[p] + lb
    meta['scale_boost'] = float(boost)
    # normalise quaternions (w,x,y,z)
    q = np.stack([out['rot_0'], out['rot_1'], out['rot_2'], out['rot_3']], 1)
    q /= np.maximum(np.linalg.norm(q, axis=1, keepdims=True), 1e-12)
    if args.to_ls:
        # p' = R p with R = diag(1,-1,-1) (180 deg about X). Rotation q' = qR * q, qR = (0,1,0,0)
        w, a, b, c = q.T
        q = np.stack([-a, w, -c, b], 1)  # (0,1,0,0) * (w,a,b,c)
        out['y'] = -out['y']; out['z'] = -out['z']
        meta['convention_out'] = 'lens studio axes: x right, y up, camera looks down -z, metres'
    else:
        meta['convention_out'] = meta['convention_in']
    out['rot_0'], out['rot_1'], out['rot_2'], out['rot_3'] = q.T

    hdr = ['ply', 'format binary_little_endian 1.0', 'comment splat_optimize.py from Apple SHARP',
           f'element vertex {n}'] + [f'property float {p}' for p in props] + ['end_header']
    os.makedirs(os.path.dirname(os.path.abspath(args.output)), exist_ok=True)
    with open(args.output, 'wb') as f:
        f.write(('\n'.join(hdr) + '\n').encode('ascii'))
        f.write(out.tobytes())

    if args.spz:
        spz_path = os.path.splitext(args.output)[0] + '.spz'
        write_spz(spz_path, out)
        meta['spz_bytes'] = os.path.getsize(spz_path)
    P = np.stack([out['x'], out['y'], out['z']], 1)
    meta.update({
        'n_output': n, 'filtered': stats, 'params': vars(args),
        'bbox_min': P.min(0).tolist() if n else None, 'bbox_max': P.max(0).tolist() if n else None,
        'centroid': P.mean(0).tolist() if n else None,
        'median_depth_m': float(np.median(np.abs(out['z']))) if n else None,
        'bytes': os.path.getsize(args.output), 'seconds': round(time.time() - t0, 2),
        'parse_seconds': round(t_parse, 2),
    })
    side = os.path.splitext(args.output)[0] + '.json'
    with open(side, 'w') as f:
        json.dump(meta, f, indent=1)
    print(json.dumps({k: meta[k] for k in ('n_input', 'n_output', 'filtered', 'scale_boost', 'bytes', 'seconds', 'median_depth_m',
                                          'bbox_min', 'bbox_max')}, indent=None))


if __name__ == '__main__':
    main()
