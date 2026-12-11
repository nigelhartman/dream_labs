"""Shrink a 3DGS .ply for the editor Preview demo: keep the N most visible Gaussians, drop normals.
usage: py tools/decimate_ply.py in.ply out.ply 20000"""
import sys, numpy as np
src, dst, n = sys.argv[1], sys.argv[2], int(sys.argv[3])
raw = open(src, 'rb').read()
end = raw.index(b'end_header\n') + len(b'end_header\n')
props = [l.split()[-1].decode() for l in raw[:end].splitlines() if l.startswith(b'property')]
cnt = int([l for l in raw[:end].splitlines() if l.startswith(b'element vertex')][0].split()[-1])
a = np.frombuffer(raw[end:end + cnt * 4 * len(props)], dtype='<f4').reshape(cnt, len(props))
col = {p: i for i, p in enumerate(props)}
alpha = 1 / (1 + np.exp(-a[:, col['opacity']]))
size = np.exp(a[:, [col['scale_0'], col['scale_1'], col['scale_2']]].mean(1))
score = alpha * size ** 2 * (0.5 + np.random.default_rng(1).random(cnt))  # visible + a little random spread
keep = np.sort(np.argsort(-score)[:n])
out = [p for p in props if p not in ('nx', 'ny', 'nz')]
b = a[keep][:, [col[p] for p in out]].astype('<f4')
# fewer Gaussians cover less: grow each a bit so the scene stays filled
for s in ('scale_0', 'scale_1', 'scale_2'):
    b[:, out.index(s)] += np.log((cnt / n) ** (1 / 3) * 0.75)
hdr = 'ply\nformat binary_little_endian 1.0\nelement vertex %d\n' % n + ''.join('property float %s\n' % p for p in out) + 'end_header\n'
open(dst, 'wb').write(hdr.encode() + b.tobytes())
print('wrote', dst, n, 'splats', round((len(hdr) + b.nbytes) / 1048576, 2), 'MB')
