// BallTrack detection core (no SDK deps). See detector.hpp.
#include "detector.hpp"

#include <algorithm>
#include <chrono>
#include <cmath>

namespace balltrack {

double nowMs() {
    using namespace std::chrono;
    return duration<double, std::milli>(steady_clock::now().time_since_epoch()).count();
}

static inline uint8_t clamp8(int v) { return static_cast<uint8_t>(v < 0 ? 0 : (v > 255 ? 255 : v)); }

void downscaleRgb(const uint8_t* src, int sw, int sh, int rowStride, int bpp, RgbImage& dst, int dw, int dh) {
    if (dst.w != dw || dst.h != dh) dst.resize(dw, dh);
    uint8_t* o = dst.px.data();
    for (int ty = 0; ty < dh; ++ty) {
        const int sy = static_cast<int>((static_cast<int64_t>(ty) * sh + sh / 2) / dh);
        const uint8_t* row = src + static_cast<size_t>(std::min(sy, sh - 1)) * rowStride;
        for (int tx = 0; tx < dw; ++tx) {
            const int sx = std::min(static_cast<int>((static_cast<int64_t>(tx) * sw + sw / 2) / dw), sw - 1);
            const uint8_t* p = row + static_cast<size_t>(sx) * bpp;
            *o++ = p[0];
            *o++ = p[1];
            *o++ = p[2];
        }
    }
}

void downscaleYuv420(const uint8_t* y, int yRowStride, int yPixStride,
                     const uint8_t* u, const uint8_t* v, int uvRowStride, int uvPixStride,
                     int sw, int sh, RgbImage& dst, int dw, int dh) {
    if (dst.w != dw || dst.h != dh) dst.resize(dw, dh);
    uint8_t* o = dst.px.data();
    for (int ty = 0; ty < dh; ++ty) {
        const int sy = std::min(static_cast<int>((static_cast<int64_t>(ty) * sh + sh / 2) / dh), sh - 1);
        const uint8_t* yr = y + static_cast<size_t>(sy) * yRowStride;
        const size_t uvRow = static_cast<size_t>(sy >> 1) * uvRowStride;
        for (int tx = 0; tx < dw; ++tx) {
            const int sx = std::min(static_cast<int>((static_cast<int64_t>(tx) * sw + sw / 2) / dw), sw - 1);
            const int Y = yr[static_cast<size_t>(sx) * yPixStride];
            const size_t uvOff = uvRow + static_cast<size_t>(sx >> 1) * uvPixStride;
            const int U = u[uvOff] - 128;
            const int V = v[uvOff] - 128;
            // BT.601 full range (JFIF), fixed point /256
            *o++ = clamp8(Y + ((359 * V) >> 8));
            *o++ = clamp8(Y - ((88 * U + 183 * V) >> 8));
            *o++ = clamp8(Y + ((454 * U) >> 8));
        }
    }
}

DetectResult Detector::detect(const RgbImage& img) {
    const double t0 = nowMs();
    DetectResult res;
    res.w = img.w;
    res.h = img.h;
    const int n = img.w * img.h;
    if (n <= 0) return res;
    mask_.assign(static_cast<size_t>(n), 0);

    const HsvThreshold t = threshold;
    const int vMin = static_cast<int>(std::lround(t.vMin * 255.f));
    const float sMin = t.sMin;
    const bool wrap = t.hMin > t.hMax;
    const uint8_t* p = img.px.data();
    int maskCount = 0;
    for (int i = 0; i < n; ++i, p += 3) {
        const int r = p[0], g = p[1], b = p[2];
        const int mx = std::max(r, std::max(g, b));
        if (mx < vMin) continue;
        const int mn = std::min(r, std::min(g, b));
        const int d = mx - mn;
        if (d <= 0 || static_cast<float>(d) < sMin * static_cast<float>(mx)) continue;
        float h;
        if (mx == r) {
            h = 60.f * static_cast<float>(g - b) / d;
            if (h < 0) h += 360.f;
        } else if (mx == g) {
            h = 60.f * static_cast<float>(b - r) / d + 120.f;
        } else {
            h = 60.f * static_cast<float>(r - g) / d + 240.f;
        }
        const bool in = wrap ? (h >= t.hMin || h <= t.hMax) : (h >= t.hMin && h <= t.hMax);
        if (in) {
            mask_[static_cast<size_t>(i)] = 1;
            ++maskCount;
        }
    }
    res.maskCount = maskCount;

    // 4-connected flood fill over the mask; label 2 = visited. Keep the largest blob.
    stack_.clear();
    const int W = img.w, H = img.h;
    int bestArea = 0;
    double bestSx = 0, bestSy = 0;
    int bb[4] = {0, 0, 0, 0};
    if (maskCount > 0) {
        for (int start = 0; start < n; ++start) {
            if (mask_[static_cast<size_t>(start)] != 1) continue;
            mask_[static_cast<size_t>(start)] = 2;
            stack_.push_back(start);
            int area = 0;
            double sx = 0, sy = 0;
            int x0 = W, y0 = H, x1 = -1, y1 = -1;
            while (!stack_.empty()) {
                const int idx = stack_.back();
                stack_.pop_back();
                const int x = idx % W, y = idx / W;
                ++area;
                sx += x;
                sy += y;
                x0 = std::min(x0, x); x1 = std::max(x1, x);
                y0 = std::min(y0, y); y1 = std::max(y1, y);
                if (x > 0 && mask_[idx - 1] == 1) { mask_[idx - 1] = 2; stack_.push_back(idx - 1); }
                if (x < W - 1 && mask_[idx + 1] == 1) { mask_[idx + 1] = 2; stack_.push_back(idx + 1); }
                if (y > 0 && mask_[idx - W] == 1) { mask_[idx - W] = 2; stack_.push_back(idx - W); }
                if (y < H - 1 && mask_[idx + W] == 1) { mask_[idx + W] = 2; stack_.push_back(idx + W); }
            }
            if (area >= minArea) ++res.blobs;
            if (area > bestArea) {
                bestArea = area;
                bestSx = sx;
                bestSy = sy;
                bb[0] = x0; bb[1] = y0; bb[2] = x1; bb[3] = y1;
            }
        }
    }
    if (bestArea >= minArea) {
        res.found = true;
        res.area = bestArea;
        // +0.5: report pixel-centre coordinates (pixel i covers [i, i+1))
        res.cx = static_cast<float>(bestSx / bestArea) + 0.5f;
        res.cy = static_cast<float>(bestSy / bestArea) + 0.5f;
        res.r = std::sqrt(static_cast<float>(bestArea) / 3.14159265f);
        res.bx0 = bb[0]; res.by0 = bb[1]; res.bx1 = bb[2]; res.by1 = bb[3];
        res.rBox = static_cast<float>((bb[2] - bb[0] + 1) + (bb[3] - bb[1] + 1)) * 0.25f;
    }
    res.ms = nowMs() - t0;
    return res;
}

void synthScene(RgbImage& img, int w, int h, float cx, float cy, float rad,
                uint8_t cr, uint8_t cg, uint8_t cb, uint32_t seed) {
    img.resize(w, h);
    uint32_t s = seed ? seed : 1u;
    auto rnd = [&s]() { s ^= s << 13; s ^= s >> 17; s ^= s << 5; return s; };
    uint8_t* o = img.px.data();
    for (int y = 0; y < h; ++y) {
        for (int x = 0; x < w; ++x, o += 3) {
            const float dx = x + 0.5f - cx, dy = y + 0.5f - cy;
            if (dx * dx + dy * dy <= rad * rad) {
                // ball colour +-12 noise (shading)
                const int n = static_cast<int>(rnd() % 25) - 12;
                o[0] = clamp8(cr + n); o[1] = clamp8(cg + n); o[2] = clamp8(cb + n);
            } else {
                const uint32_t q = rnd();
                if ((q & 63) == 0) {
                    // 1.5% saturated random-coloured speckles (single pixels -> filtered by minArea/largest blob)
                    o[0] = static_cast<uint8_t>(rnd()); o[1] = static_cast<uint8_t>(rnd()); o[2] = static_cast<uint8_t>(rnd());
                } else {
                    // grey-ish background with slight colour cast
                    const int base = 40 + static_cast<int>((q >> 8) % 160);
                    o[0] = clamp8(base + static_cast<int>((q >> 16) % 21) - 10);
                    o[1] = clamp8(base + static_cast<int>((q >> 21) % 21) - 10);
                    o[2] = clamp8(base + static_cast<int>((q >> 26) % 21) - 10);
                }
            }
        }
    }
}

void rgbToNv12(const RgbImage& img, std::vector<uint8_t>& out) {
    const int w = img.w, h = img.h;
    out.assign(static_cast<size_t>(w) * h + static_cast<size_t>(w / 2) * (h / 2) * 2, 0);
    uint8_t* Y = out.data();
    uint8_t* UV = out.data() + static_cast<size_t>(w) * h;
    for (int y = 0; y < h; ++y) {
        for (int x = 0; x < w; ++x) {
            const uint8_t* p = &img.px[(static_cast<size_t>(y) * w + x) * 3];
            Y[static_cast<size_t>(y) * w + x] = clamp8((77 * p[0] + 150 * p[1] + 29 * p[2]) >> 8);
        }
    }
    for (int y = 0; y < h / 2; ++y) {
        for (int x = 0; x < w / 2; ++x) {
            int r = 0, g = 0, b = 0;
            for (int k = 0; k < 4; ++k) {
                const uint8_t* p = &img.px[(static_cast<size_t>(2 * y + (k >> 1)) * w + 2 * x + (k & 1)) * 3];
                r += p[0]; g += p[1]; b += p[2];
            }
            r /= 4; g /= 4; b /= 4;
            UV[(static_cast<size_t>(y) * (w / 2) + x) * 2 + 0] = clamp8(128 + ((-43 * r - 85 * g + 128 * b) >> 8));
            UV[(static_cast<size_t>(y) * (w / 2) + x) * 2 + 1] = clamp8(128 + ((128 * r - 107 * g - 21 * b) >> 8));
        }
    }
}

}  // namespace balltrack
