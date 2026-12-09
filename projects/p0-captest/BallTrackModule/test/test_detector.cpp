// Host CLI test for the BallTrack detector (no SDK). Build + run on the Mac:
//   cd BallTrackModule/test && c++ -std=c++17 -O2 -I.. test_detector.cpp ../detector.cpp -o test_detector && ./test_detector
#include "detector.hpp"

#include <cmath>
#include <cstdio>
#include <vector>

using namespace balltrack;

static int g_fail = 0;

static void check(const char* name, const DetectResult& r, float ecx, float ecy, float er, float tolPos, float tolR) {
    const bool ok = r.found && std::fabs(r.cx - ecx) <= tolPos && std::fabs(r.cy - ecy) <= tolPos &&
                    std::fabs(r.r - er) <= tolR;
    if (!ok) ++g_fail;
    std::printf("  %-34s %s found=%d cx=%.2f cy=%.2f r=%.2f rBox=%.2f (exp %.1f,%.1f,r%.1f) area=%d blobs=%d mask=%d\n",
                name, ok ? "PASS" : "FAIL", r.found, r.cx, r.cy, r.r, r.rBox, ecx, ecy, er, r.area, r.blobs, r.maskCount);
}

static void runSize(int W, int H, int iters) {
    // Same relative placement as selfTest(): cx=100/320, cy=60/240, r=20/320 of width.
    const float s = W / 320.f;
    const float cx = 100 * s, cy = 60 * s, rad = 20 * s;
    RgbImage scene;
    synthScene(scene, W, H, cx, cy, rad, 255, 128, 0, 12345u);  // orange, H~30deg
    std::vector<uint8_t> nv12;
    rgbToNv12(scene, nv12);

    Detector det;
    std::printf("== %dx%d (ball cx=%.0f cy=%.0f r=%.0f), %d iters\n", W, H, cx, cy, rad, iters);

    // A) full-res detect on RGB
    DetectResult r;
    double sum = 0;
    for (int i = 0; i < iters; ++i) { r = det.detect(scene); sum += r.ms; }
    check("full-res RGB detect", r, cx, cy, rad, 1.0f, 1.0f * s);
    std::printf("     detect ms avg %.3f\n", sum / iters);

    // B) camera-like path: NV12 -> downscale to 160x120 RGB -> detect
    RgbImage small;
    const uint8_t* Y = nv12.data();
    const uint8_t* UV = nv12.data() + static_cast<size_t>(W) * H;
    double sumConv = 0, sumDet = 0;
    for (int i = 0; i < iters; ++i) {
        const double t0 = nowMs();
        downscaleYuv420(Y, W, 1, UV, UV + 1, W, 2, W, H, small, 160, 120);
        sumConv += nowMs() - t0;
        r = det.detect(small);
        sumDet += r.ms;
    }
    const float k = 160.f / W;
    check("NV12 -> 160x120 RGB -> detect", r, cx * k, cy * k, rad * k, 1.0f, 1.0f);
    std::printf("     yuv->160x120 ms avg %.3f, detect ms avg %.3f, total %.3f\n", sumConv / iters, sumDet / iters,
                (sumConv + sumDet) / iters);

    // C) NV12 -> 320x240
    sumConv = sumDet = 0;
    for (int i = 0; i < iters; ++i) {
        const double t0 = nowMs();
        downscaleYuv420(Y, W, 1, UV, UV + 1, W, 2, W, H, small, 320, 240);
        sumConv += nowMs() - t0;
        r = det.detect(small);
        sumDet += r.ms;
    }
    const float k2 = 320.f / W;
    check("NV12 -> 320x240 RGB -> detect", r, cx * k2, cy * k2, rad * k2, 1.0f, 1.0f);
    std::printf("     yuv->320x240 ms avg %.3f, detect ms avg %.3f, total %.3f\n", sumConv / iters, sumDet / iters,
                (sumConv + sumDet) / iters);
}

int main() {
    runSize(320, 240, 200);
    runSize(640, 480, 100);
    runSize(1280, 960, 30);

    // Negative: no ball -> found must be false
    RgbImage empty;
    synthScene(empty, 320, 240, -100, -100, 1, 255, 128, 0, 777u);
    Detector det;
    DetectResult r = det.detect(empty);
    const bool negOk = !r.found;
    if (!negOk) ++g_fail;
    std::printf("== negative (no ball) %s found=%d mask=%d blobs=%d largest=%d\n", negOk ? "PASS" : "FAIL", r.found,
                r.maskCount, r.blobs, r.area);

    // Wrap-around hue (red 340..20)
    RgbImage red;
    synthScene(red, 320, 240, 200, 150, 25, 230, 20, 30, 99u);
    det.threshold = {340.f, 20.f, 0.5f, 0.3f};
    r = det.detect(red);
    check("red ball, wrapped hue 340..20", r, 200, 150, 25, 1.0f, 1.0f);

    std::printf("%s (%d failures)\n", g_fail ? "SOME TESTS FAILED" : "ALL TESTS PASSED", g_fail);
    return g_fail ? 1 : 0;
}
