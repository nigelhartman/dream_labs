// BallTrack detection core: plain C++17, no SDK dependencies.
// Compiled into the Lens native module AND into the host CLI test (test/test_detector.cpp).
#pragma once

#include <cstdint>
#include <vector>

namespace balltrack {

// HSV threshold. H in degrees [0,360); if hMin > hMax the range wraps through 0 (e.g. red: 340..20).
// S and V in [0,1].
struct HsvThreshold {
    float hMin = 8.f;
    float hMax = 45.f;
    float sMin = 0.45f;
    float vMin = 0.30f;
};

// Packed RGB8 image (stride = 3*w).
struct RgbImage {
    int w = 0;
    int h = 0;
    std::vector<uint8_t> px;
    void resize(int nw, int nh) {
        w = nw;
        h = nh;
        px.assign(static_cast<size_t>(nw) * nh * 3, 0);
    }
};

struct DetectResult {
    bool found = false;
    float cx = 0, cy = 0;     // centroid of the largest blob, pixels of the processed image
    float r = 0;              // radius from area: sqrt(A/pi)
    float rBox = 0;           // radius from bbox: (bw+bh)/4
    int area = 0;             // pixels in the largest blob
    int maskCount = 0;        // all thresholded pixels
    int blobs = 0;            // connected components >= minArea
    int bx0 = 0, by0 = 0, bx1 = 0, by1 = 0;  // bbox of the largest blob (inclusive)
    int w = 0, h = 0;         // processed image size
    double ms = 0;            // detection time (threshold + labelling), milliseconds
};

// Nearest-neighbour downscale of an interleaved RGB/RGBA buffer (bpp = 3 or 4) into dst (dw x dh).
void downscaleRgb(const uint8_t* src, int sw, int sh, int rowStride, int bpp, RgbImage& dst, int dw, int dh);

// Nearest-neighbour downscale + BT.601 full-range YUV->RGB of a YUV_420_888 frame
// (Android-style: separate U and V plane pointers with row/pixel strides; NV12/NV21 = pixelStride 2).
void downscaleYuv420(const uint8_t* y, int yRowStride, int yPixStride,
                     const uint8_t* u, const uint8_t* v, int uvRowStride, int uvPixStride,
                     int sw, int sh, RgbImage& dst, int dw, int dh);

// Threshold in HSV + 4-connected labelling; reports the largest blob. Reuses internal scratch buffers
// (not thread-safe per Detector instance).
class Detector {
public:
    HsvThreshold threshold;
    int minArea = 6;
    DetectResult detect(const RgbImage& img);

private:
    std::vector<uint8_t> mask_;
    std::vector<int32_t> stack_;
};

// Test helpers (used by selfTest() and the host test).
// Noisy background (random greys + random-coloured speckles) with a filled circle of colour (r,g,b).
void synthScene(RgbImage& img, int w, int h, float cx, float cy, float rad,
                uint8_t cr, uint8_t cg, uint8_t cb, uint32_t seed);
// RGB -> planar-UV NV12 (Y plane w*h, then interleaved UV (w/2)*(h/2)*2). BT.601 full range.
void rgbToNv12(const RgbImage& img, std::vector<uint8_t>& out);

double nowMs();

}  // namespace balltrack
