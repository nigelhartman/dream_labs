#!/usr/bin/env python3
"""Line-by-line Python port of detector.cpp (synthScene, rgbToNv12, downscaleYuv420, Detector::detect)
used to validate the algorithm when the compiled host test cannot be executed. Same xorshift seed and
integer math, so results should match the C++ test exactly (timings do not transfer)."""
import math, sys, time

M = 0xFFFFFFFF
def c8(v): return 0 if v < 0 else (255 if v > 255 else v)
def asr(v, s): return v >> s  # Python >> on negative ints is arithmetic, like clang on int

def synth(w, h, cx, cy, rad, cr, cg, cb, seed):
    s = [seed or 1]
    def rnd():
        x = s[0]; x ^= (x << 13) & M; x ^= x >> 17; x ^= (x << 5) & M; s[0] = x; return x
    px = bytearray(w * h * 3); o = 0
    for y in range(h):
        for x in range(w):
            dx = x + 0.5 - cx; dy = y + 0.5 - cy
            if dx * dx + dy * dy <= rad * rad:
                n = (rnd() % 25) - 12
                px[o] = c8(cr + n); px[o+1] = c8(cg + n); px[o+2] = c8(cb + n)
            else:
                q = rnd()
                if (q & 63) == 0:
                    px[o] = rnd() & 255; px[o+1] = rnd() & 255; px[o+2] = rnd() & 255
                else:
                    base = 40 + ((q >> 8) % 160)
                    px[o] = c8(base + ((q >> 16) % 21) - 10)
                    px[o+1] = c8(base + ((q >> 21) % 21) - 10)
                    px[o+2] = c8(base + ((q >> 26) % 21) - 10)
            o += 3
    return px

def to_nv12(px, w, h):
    Y = bytearray(w * h); UV = bytearray((w // 2) * (h // 2) * 2)
    for i in range(w * h):
        Y[i] = c8((77 * px[3*i] + 150 * px[3*i+1] + 29 * px[3*i+2]) >> 8)
    for y in range(h // 2):
        for x in range(w // 2):
            r = g = b = 0
            for k in range(4):
                j = ((2*y + (k >> 1)) * w + 2*x + (k & 1)) * 3
                r += px[j]; g += px[j+1]; b += px[j+2]
            r //= 4; g //= 4; b //= 4
            UV[(y*(w//2)+x)*2] = c8(128 + asr(-43*r - 85*g + 128*b, 8))
            UV[(y*(w//2)+x)*2+1] = c8(128 + asr(128*r - 107*g - 21*b, 8))
    return Y, UV

def down_yuv(Y, UV, sw, sh, dw, dh):
    out = bytearray(dw * dh * 3); o = 0
    for ty in range(dh):
        sy = min((ty * sh + sh // 2) // dh, sh - 1)
        for tx in range(dw):
            sx = min((tx * sw + sw // 2) // dw, sw - 1)
            yv = Y[sy * sw + sx]
            off = (sy >> 1) * sw + (sx >> 1) * 2
            U = UV[off] - 128; V = UV[off + 1] - 128
            out[o] = c8(yv + asr(359 * V, 8)); out[o+1] = c8(yv - asr(88*U + 183*V, 8)); out[o+2] = c8(yv + asr(454*U, 8))
            o += 3
    return out

def detect(px, W, H, hMin=8., hMax=45., sMin=.45, vMin=.30, minArea=6):
    n = W * H; mask = bytearray(n); vmin = round(vMin * 255); wrap = hMin > hMax
    for i in range(n):
        r, g, b = px[3*i], px[3*i+1], px[3*i+2]
        mx = max(r, g, b)
        if mx < vmin: continue
        d = mx - min(r, g, b)
        if d <= 0 or d < sMin * mx: continue
        if mx == r:
            hh = 60. * (g - b) / d
            if hh < 0: hh += 360.
        elif mx == g: hh = 60. * (b - r) / d + 120.
        else: hh = 60. * (r - g) / d + 240.
        if (hh >= hMin or hh <= hMax) if wrap else (hMin <= hh <= hMax): mask[i] = 1
    best = (0, 0, 0, None); blobs = 0
    for st in range(n):
        if mask[st] != 1: continue
        mask[st] = 2; stack = [st]; a = 0; sx = sy = 0; x0, y0, x1, y1 = W, H, -1, -1
        while stack:
            i = stack.pop(); x, y = i % W, i // W; a += 1; sx += x; sy += y
            x0 = min(x0, x); x1 = max(x1, x); y0 = min(y0, y); y1 = max(y1, y)
            for j, ok in ((i-1, x > 0), (i+1, x < W-1), (i-W, y > 0), (i+W, y < H-1)):
                if ok and mask[j] == 1: mask[j] = 2; stack.append(j)
        if a >= minArea: blobs += 1
        if a > best[0]: best = (a, sx, sy, (x0, y0, x1, y1))
    a, sx, sy, bb = best
    if a < minArea: return dict(found=False, mask=sum(1 for v in mask if v), blobs=blobs)
    return dict(found=True, cx=sx/a + .5, cy=sy/a + .5, r=math.sqrt(a/math.pi),
                rBox=((bb[2]-bb[0]+1)+(bb[3]-bb[1]+1))/4, area=a, blobs=blobs)

def fmt(d): return {k: (round(v, 2) if isinstance(v, float) else v) for k, v in d.items()}

if __name__ == '__main__':
    sizes = [(320, 240)] + ([(640, 480)] if '--big' in sys.argv else [])
    for W, H in sizes:
        s = W / 320; cx, cy, rad = 100*s, 60*s, 20*s
        t = time.time(); px = synth(W, H, cx, cy, rad, 255, 128, 0, 12345)
        print(f'== {W}x{H} expected cx={cx} cy={cy} r={rad}')
        print('  rgb full-res      ', fmt(detect(px, W, H)))
        Y, UV = to_nv12(px, W, H)
        k = 160 / W
        print(f'  nv12->160x120 (exp {cx*k},{cy*k},r{rad*k})', fmt(detect(down_yuv(Y, UV, W, H, 160, 120), 160, 120)))
        k = 320 / W
        print(f'  nv12->320x240 (exp {cx*k},{cy*k},r{rad*k})', fmt(detect(down_yuv(Y, UV, W, H, 320, 240), 320, 240)))
    neg = synth(320, 240, -100, -100, 1, 255, 128, 0, 777)
    print('== negative (no ball)', fmt(detect(neg, 320, 240)))
    red = synth(320, 240, 200, 150, 25, 230, 20, 30, 99)
    print('== red wrap 340..20 (exp 200,150,r25)', fmt(detect(red, 320, 240, 340., 20., .5, .3)))
