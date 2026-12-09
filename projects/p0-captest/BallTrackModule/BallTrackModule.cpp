// BallTrackModule: colour-ball tracking on SpecsCamera frames (CoreJs ABI native module).
// Exports: ping, version, setColor, selfTest, startCamera, stopCamera, cameraStatus, detect, detectRGBA, getIntrinsics
#include "BallTrackModule.hpp"
#include "HostFunctionWrapper.hpp"
#include "detector.hpp"

#include <SpecsCameraManager.h>

#include <atomic>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <memory>
#include <mutex>
#include <new>
#include <string>
#include <string_view>
#include <vector>

namespace usercode {
namespace {

constexpr const char* kVersion = "balltrack-0.1";

// ---------------------------------------------------------------- small CoreJs helpers
void release_managed_pointer(CoreJsAbiManagedPointer* p) {
    if (p != nullptr) p->vtable->release(p);
}

CoreJsAbiValueOrError makeError(CoreJsAbiRuntime* rt, std::string_view msg) {
    rt->vt->set_string_error_value(rt, msg.data(), msg.size());
    return {CoreJsAbiValue{.kind = CoreJsAbiValueKindError}};
}

CoreJsAbiValueOrError makeNumber(double v) {
    return {CoreJsAbiValue{.kind = CoreJsAbiValueKindNumber, .data = {.number = v}}};
}

double numArg(const CoreJsAbiValue* args, size_t n, size_t i, double def) {
    if (i < n && args[i].kind == CoreJsAbiValueKindNumber && std::isfinite(args[i].data.number)) return args[i].data.number;
    return def;
}

// Builds a plain JS object; on any failure it remembers the error and the caller returns it.
class ObjBuilder {
public:
    explicit ObjBuilder(CoreJsAbiRuntime* rt) : rt_(rt) {
        CoreJsAbiObjectOrError o = rt->vt->create_object(rt);
        if (o.is_error) { ok_ = false; return; }
        obj_.pointer = o.ptr_or_error.ptr;
    }
    ~ObjBuilder() { if (obj_.pointer) release_managed_pointer(obj_.pointer); }
    ObjBuilder& num(const char* k, double v) {
        CoreJsAbiValue val{.kind = CoreJsAbiValueKindNumber, .data = {.number = v}};
        return set(k, val);
    }
    ObjBuilder& boolean(const char* k, bool v) {
        CoreJsAbiValue val{.kind = CoreJsAbiValueKindBoolean, .data = {.boolean = v}};
        return set(k, val);
    }
    ObjBuilder& str(const char* k, const std::string& s) {
        if (!ok_) return *this;
        CoreJsAbiStringOrError so = rt_->vt->create_string_from_utf8(rt_, s.data(), s.size());
        if (so.is_error) { ok_ = false; return *this; }
        CoreJsAbiValue val{.kind = CoreJsAbiValueKindString, .data = {.pointer = so.ptr_or_error.ptr}};
        return set(k, val);
    }
    // Takes ownership of child's object.
    ObjBuilder& obj(const char* k, ObjBuilder& child) {
        if (!ok_ || !child.ok_) { ok_ = false; return *this; }
        CoreJsAbiValue val{.kind = CoreJsAbiValueKindObject, .data = {.pointer = child.obj_.pointer}};
        child.obj_.pointer = nullptr;
        return set(k, val);
    }
    CoreJsAbiValueOrError finish(std::string_view what) {
        if (!ok_) return makeError(rt_, what);
        CoreJsAbiValue out{.kind = CoreJsAbiValueKindObject, .data = {.pointer = obj_.pointer}};
        obj_.pointer = nullptr;
        return {out};
    }

private:
    ObjBuilder& set(const char* k, CoreJsAbiValue& val) {
        if (!ok_) {
            if (val.kind == CoreJsAbiValueKindString || val.kind == CoreJsAbiValueKindObject) release_managed_pointer(val.data.pointer);
            return *this;
        }
        // set_object_property_from_string takes ownership of val (also on error, per header contract).
        if (rt_->vt->set_object_property_from_string(rt_, &obj_, k, std::strlen(k), &val).is_error) ok_ = false;
        return *this;
    }
    CoreJsAbiRuntime* rt_;
    CoreJsAbiObject obj_{nullptr};
    bool ok_ = true;
};

// Reads a numeric property of an options object (args[i]); returns def if absent.
double optNum(CoreJsAbiRuntime* rt, const CoreJsAbiValue* args, size_t n, size_t i, const char* key, double def) {
    if (i >= n || args[i].kind != CoreJsAbiValueKindObject) return def;
    CoreJsAbiObject o{args[i].data.pointer};
    CoreJsAbiValueOrError v = rt->vt->get_object_property_from_string(rt, &o, key, std::strlen(key));
    if (v.value.kind == CoreJsAbiValueKindError) {
        CoreJsAbiValue e = rt->vt->get_and_clear_js_error(rt);
        if (e.kind == CoreJsAbiValueKindObject || e.kind == CoreJsAbiValueKindString) release_managed_pointer(e.data.pointer);
        return def;
    }
    double out = def;
    if (v.value.kind == CoreJsAbiValueKindNumber && std::isfinite(v.value.data.number)) out = v.value.data.number;
    else if (v.value.kind == CoreJsAbiValueKindBoolean) out = v.value.data.boolean ? 1.0 : 0.0;
    if (v.value.kind >= CoreJsAbiValueKindString) release_managed_pointer(v.value.data.pointer);
    return out;
}

void putResult(ObjBuilder& b, const balltrack::DetectResult& r) {
    b.boolean("found", r.found)
        .num("cx", r.cx).num("cy", r.cy).num("r", r.r).num("rBox", r.rBox)
        .num("area", r.area).num("maskCount", r.maskCount).num("blobs", r.blobs)
        .num("w", r.w).num("h", r.h).num("ms", r.ms);
}

// ---------------------------------------------------------------- shared state
struct State {
    std::mutex mu;                       // guards everything below except the atomics
    balltrack::Detector detector;        // used on the JS thread only (detect/selfTest), threshold set under mu
    balltrack::HsvThreshold threshold;
    // latest camera frame, downscaled to RGB (written by the camera thread)
    balltrack::RgbImage latest;
    balltrack::RgbImage work;            // JS-thread copy for detection
    int procW = 160, procH = 120;
    int64_t latestTsNs = 0;
    double latestConvMs = 0;
    int srcW = 0, srcH = 0, srcFormat = -1;
    std::atomic<uint64_t> frames{0};
    std::atomic<uint64_t> unmappedFrames{0};
    std::atomic<uint64_t> unsupportedFrames{0};
    std::atomic<int> lastNotification{-1};
    std::atomic<int> notificationCount{0};
    uint64_t consumedFrame = 0;
    // camera handles
    SpecsCamera_Client_t* client = nullptr;
    SpecsCamera_StreamId_t streamId = -1;
    bool streaming = false;
    std::string camInfo;
};

State* g_state = nullptr;  // created in CoreJsOnLoad, deleted in CoreJsOnUnload (after the stream is removed)

// ---------------------------------------------------------------- camera callbacks (camera thread!)
void onFrame(const SpecsCamera_Frame_t* frame, void* ctx) {
    auto* st = static_cast<State*>(ctx);
    if (frame == nullptr || st == nullptr) return;
    const SpecsCamera_BufferInfo_t& b = frame->buffer_info;
    // Borrowed buffer: valid only during this callback, so downscale-copy now and return quickly.
    if (b.channel_data[0] == nullptr) { st->unmappedFrames++; return; }
    const double t0 = balltrack::nowMs();
    std::lock_guard<std::mutex> lk(st->mu);
    if (b.image_format == SPECSCAMERA_IMAGEFORMAT_YUV_420_888 && b.num_channels >= 3 && b.channel_data[1] && b.channel_data[2]) {
        balltrack::downscaleYuv420(b.channel_data[0], b.channel_row_strides[0], b.channel_pixel_strides[0] > 0 ? b.channel_pixel_strides[0] : 1,
                                   b.channel_data[1], b.channel_data[2], b.channel_row_strides[1],
                                   b.channel_pixel_strides[1] > 0 ? b.channel_pixel_strides[1] : 1,
                                   b.image_width, b.image_height, st->latest, st->procW, st->procH);
    } else if (b.image_format == SPECSCAMERA_IMAGEFORMAT_Y8) {
        // grey only: replicate Y so the pipeline runs (colour thresholds will not match; use for brightness tests)
        const int ps = b.channel_pixel_strides[0] > 0 ? b.channel_pixel_strides[0] : 1;
        balltrack::RgbImage& d = st->latest;
        if (d.w != st->procW || d.h != st->procH) d.resize(st->procW, st->procH);
        for (int ty = 0; ty < d.h; ++ty) {
            const int sy = ty * b.image_height / d.h;
            for (int tx = 0; tx < d.w; ++tx) {
                const int sx = tx * b.image_width / d.w;
                const uint8_t yv = b.channel_data[0][static_cast<size_t>(sy) * b.channel_row_strides[0] + static_cast<size_t>(sx) * ps];
                uint8_t* o = &d.px[(static_cast<size_t>(ty) * d.w + tx) * 3];
                o[0] = o[1] = o[2] = yv;
            }
        }
    } else {
        st->unsupportedFrames++;
        st->srcFormat = b.image_format;
        return;
    }
    st->srcW = b.image_width;
    st->srcH = b.image_height;
    st->srcFormat = b.image_format;
    st->latestTsNs = frame->timestamp_ns;
    st->latestConvMs = balltrack::nowMs() - t0;
    st->frames++;
}

void onNotify(int32_t tag, void* ctx) {
    auto* st = static_cast<State*>(ctx);
    if (st == nullptr) return;
    st->lastNotification = tag;
    st->notificationCount++;
}

int formatOf(const SpecsCamera_StreamDescription_t& d) {
    for (size_t i = 0; i < d.config_count; ++i) {
        const SpecsCamera_ConfigItem_t& c = d.configs[i];
        if (c.config_tag == SPECSCAMERA_CONFIGTAG_IMAGE_FORMAT && c.data_length > 0 && c.data.int64_array)
            return static_cast<int>(c.data.int64_array[0]);
    }
    return -1;
}

// Detach handles under the lock, then remove/destroy WITHOUT holding mu: an in-flight onFrame
// may be waiting on mu, and remove() may wait for that callback to return.
void stopCamera(State* st) {
    SpecsCamera_Client_t* client;
    SpecsCamera_StreamId_t sid;
    bool streaming;
    {
        std::lock_guard<std::mutex> lk(st->mu);
        client = st->client;
        sid = st->streamId;
        streaming = st->streaming;
        st->client = nullptr;
        st->streaming = false;
        st->streamId = -1;
    }
    if (client != nullptr) {
        if (streaming) SpecsCameraStream_remove(client, sid);
        SpecsCameraClient_destroy(client);
    }
}

// ---------------------------------------------------------------- exports
CoreJsAbiValueOrError ping_impl(CoreJsAbiRuntime*, const CoreJsAbiValue*, const CoreJsAbiValue*, size_t) {
    return makeNumber(1.0);
}

CoreJsAbiValueOrError version_impl(CoreJsAbiRuntime* rt, const CoreJsAbiValue*, const CoreJsAbiValue*, size_t) {
    ObjBuilder b(rt);
    b.str("version", kVersion);
#if defined(SPECSNDK_SIMULATOR)
    b.boolean("simulator", true);
#else
    b.boolean("simulator", false);
#endif
    return b.finish("version: build failed");
}

// setColor(hMinDeg, hMaxDeg, sMin01, vMin01[, minArea])
CoreJsAbiValueOrError setColor_impl(CoreJsAbiRuntime* rt, const CoreJsAbiValue*, const CoreJsAbiValue* args, size_t n) {
    if (g_state == nullptr) return makeError(rt, "setColor: module not loaded");
    if (n < 4) return makeError(rt, "setColor(hMin, hMax, sMin, vMin[, minArea]) needs 4 numbers");
    balltrack::HsvThreshold t;
    t.hMin = static_cast<float>(numArg(args, n, 0, t.hMin));
    t.hMax = static_cast<float>(numArg(args, n, 1, t.hMax));
    t.sMin = static_cast<float>(numArg(args, n, 2, t.sMin));
    t.vMin = static_cast<float>(numArg(args, n, 3, t.vMin));
    std::lock_guard<std::mutex> lk(g_state->mu);
    g_state->threshold = t;
    g_state->detector.threshold = t;
    g_state->detector.minArea = static_cast<int>(numArg(args, n, 4, g_state->detector.minArea));
    return {CoreJsAbiValue{.kind = CoreJsAbiValueKindBoolean, .data = {.boolean = true}}};
}

// selfTest(): synthetic 320x240 orange ball (cx=100, cy=60, r=20) on noise.
//   rgb:  full-res RGB detection; yuv: NV12 -> 160x120 -> detect (expected 50,30,r10), like the camera path.
CoreJsAbiValueOrError selfTest_impl(CoreJsAbiRuntime* rt, const CoreJsAbiValue*, const CoreJsAbiValue*, size_t) {
    balltrack::Detector det;  // default orange threshold, independent of setColor
    balltrack::RgbImage scene, small;
    const double t0 = balltrack::nowMs();
    balltrack::synthScene(scene, 320, 240, 100.f, 60.f, 20.f, 255, 128, 0, 12345u);
    const double synthMs = balltrack::nowMs() - t0;
    balltrack::DetectResult a = det.detect(scene);

    std::vector<uint8_t> nv12;
    balltrack::rgbToNv12(scene, nv12);
    const double t1 = balltrack::nowMs();
    const uint8_t* uv = nv12.data() + 320 * 240;
    balltrack::downscaleYuv420(nv12.data(), 320, 1, uv, uv + 1, 320, 2, 320, 240, small, 160, 120);
    const double convMs = balltrack::nowMs() - t1;
    balltrack::DetectResult y = det.detect(small);

    // 10 repeated full-res detections for a stable timing
    double sum = 0;
    for (int i = 0; i < 10; ++i) sum += det.detect(scene).ms;

    const bool passA = a.found && std::fabs(a.cx - 100.f) < 1.f && std::fabs(a.cy - 60.f) < 1.f && std::fabs(a.r - 20.f) < 1.f;
    const bool passY = y.found && std::fabs(y.cx - 50.f) < 1.f && std::fabs(y.cy - 30.f) < 1.f && std::fabs(y.r - 10.f) < 1.f;

    ObjBuilder b(rt), ra(rt), ry(rt), ex(rt);
    putResult(ra, a);
    putResult(ry, y);
    ex.num("cx", 100).num("cy", 60).num("r", 20).num("w", 320).num("h", 240);
    b.boolean("pass", passA && passY)
        .boolean("passRgb", passA)
        .boolean("passYuv", passY)
        .obj("expected", ex)
        .obj("rgb", ra)
        .obj("yuv160", ry)
        .num("synthMs", synthMs)
        .num("yuvConvMs", convMs)
        .num("detectAvgMs", sum / 10.0);
    return b.finish("selfTest: build result failed");
}

// startCamera({width:160, height:120, minFps:30, preferWidth:640, locationMask:0}) -> status object
CoreJsAbiValueOrError startCamera_impl(CoreJsAbiRuntime* rt, const CoreJsAbiValue*, const CoreJsAbiValue* args, size_t n) {
    State* st = g_state;
    if (st == nullptr) return makeError(rt, "startCamera: module not loaded");
    const int procW = static_cast<int>(optNum(rt, args, n, 0, "width", 160));
    const int procH = static_cast<int>(optNum(rt, args, n, 0, "height", 120));
    const double minFps = optNum(rt, args, n, 0, "minFps", 30);
    const int preferW = static_cast<int>(optNum(rt, args, n, 0, "preferWidth", 640));
    const unsigned locMask = static_cast<unsigned>(optNum(rt, args, n, 0, "locationMask", 0));

    std::lock_guard<std::mutex> lk(st->mu);
    ObjBuilder b(rt);
    if (st->streaming) {
        b.boolean("ok", true).boolean("alreadyRunning", true).str("camera", st->camInfo);
        return b.finish("startCamera: result");
    }
    st->procW = procW > 8 ? procW : 160;
    st->procH = procH > 8 ? procH : 120;

    std::string log;
    char buf[256];
    SpecsCamera_Client_t* client = nullptr;
    SpecsCamera_Result_t res = SpecsCameraClient_create(&client);
    if (res != SPECSCAMERA_SUCCESS || client == nullptr) {
        b.boolean("ok", false).str("step", "SpecsCameraClient_create").num("result", res);
        return b.finish("startCamera: result");
    }
    SpecsCamera_CameraInfo_t* cams = nullptr;
    size_t camCount = 0;
    res = SpecsCamera_camerasGet(client, &cams, &camCount);
    if (res != SPECSCAMERA_SUCCESS || camCount == 0) {
        SpecsCameraClient_destroy(client);
        b.boolean("ok", false).str("step", "SpecsCamera_camerasGet").num("result", res).num("cameras", static_cast<double>(camCount));
        return b.finish("startCamera: result");
    }
    // Pick a colour, world-facing camera. opts.locationMask (e.g. 8 = RIGHT, 4 = LEFT) prefers a side;
    // default: first colour world-facing camera (SPECS 2026 default colour camera = right side).
    int pick = -1;
    for (size_t i = 0; i < camCount; ++i) {
        std::snprintf(buf, sizeof(buf), "cam[%zu] name=%s loc=0x%x mod=%d; ", i, cams[i].name, static_cast<unsigned>(cams[i].location), cams[i].modality);
        log += buf;
        const bool colour = cams[i].modality == SPECSCAMERA_MODALITY_COLOR;
        const bool world = (cams[i].location & SPECSCAMERA_LOCATION_WORLD_FACING) != 0;
        const bool preferred = locMask != 0 && (cams[i].location & locMask) == locMask;
        if (colour && world && (pick < 0 || preferred)) {
            if (pick < 0 || preferred) pick = static_cast<int>(i);
            if (preferred) break;
        }
    }
    if (pick < 0) {
        for (size_t i = 0; i < camCount && pick < 0; ++i)
            if (cams[i].modality == SPECSCAMERA_MODALITY_COLOR) pick = static_cast<int>(i);
    }
    if (pick < 0) pick = 0;

    SpecsCamera_StreamDescription_t* descs = nullptr;
    size_t descCount = 0;
    res = SpecsCamera_cameraStreamsGet(client, cams[pick].location, cams[pick].modality, &descs, &descCount);
    if (res != SPECSCAMERA_SUCCESS || descCount == 0) {
        SpecsCameraClient_destroy(client);
        b.boolean("ok", false).str("step", "SpecsCamera_cameraStreamsGet").num("result", res).str("cameras", log);
        return b.finish("startCamera: result");
    }
    // Choose a STREAMING YUV_420_888 description; among those the width closest to preferWidth (>= procW).
    int best = -1;
    int bestScore = 1 << 30;
    std::string streams;
    for (size_t i = 0; i < descCount; ++i) {
        const auto& d = descs[i];
        const int fmt = formatOf(d);
        const double fps = d.frame_rate.denominator ? static_cast<double>(d.frame_rate.numerator) / d.frame_rate.denominator : 0;
        std::snprintf(buf, sizeof(buf), "[%zu] %dx%d fmt=%d op=%d fps=%.1f q=%d '%s'; ", i, d.width, d.height, fmt, d.operation, fps, d.quality, d.description);
        streams += buf;
        const bool streamingOp = d.operation == SPECSCAMERA_STREAM_OPERATION_STREAMING || d.operation == SPECSCAMERA_STREAM_OPERATION_UNSPECIFIED;
        if (!streamingOp) continue;
        const bool yuv = fmt == SPECSCAMERA_IMAGEFORMAT_YUV_420_888 || fmt == -1;
        int score = std::abs(d.width - preferW) + (yuv ? 0 : 100000) + (d.width < procW ? 50000 : 0);
        if (score < bestScore) { bestScore = score; best = static_cast<int>(i); }
    }
    if (best < 0) {
        SpecsCameraClient_destroy(client);
        b.boolean("ok", false).str("step", "no streaming description").str("streams", streams).str("cameras", log);
        return b.finish("startCamera: result");
    }
    SpecsCamera_StreamDescription_t req = descs[best];  // copy before editing (library-owned array)
    req.callbacks.frame_callback = onFrame;
    req.callbacks.notification_callback = onNotify;
    req.cbk_context = st;
    if (minFps > 0 && req.frame_rate.denominator > 0) {
        const double maxFps = static_cast<double>(req.frame_rate.numerator) / req.frame_rate.denominator;
        if (minFps < maxFps) req.frame_rate = SpecsCamera_Rational_t{static_cast<int64_t>(minFps), 1};
    }
    SpecsCamera_StreamId_t sid = -1;
    res = SpecsCameraStream_add(client, &req, &sid);
    std::snprintf(buf, sizeof(buf), "%s %dx%d fmt=%d", cams[pick].name, req.width, req.height, formatOf(req));
    if (res != SPECSCAMERA_SUCCESS) {
        SpecsCameraClient_destroy(client);
        b.boolean("ok", false).str("step", "SpecsCameraStream_add").num("result", res).str("chosen", buf).str("streams", streams).str("cameras", log);
        return b.finish("startCamera: result");
    }
    st->client = client;
    st->streamId = sid;
    st->streaming = true;
    st->camInfo = buf;
    b.boolean("ok", true).str("camera", st->camInfo).num("streamId", static_cast<double>(sid))
        .num("procW", st->procW).num("procH", st->procH).str("streams", streams).str("cameras", log);
    return b.finish("startCamera: result");
}

CoreJsAbiValueOrError stopCamera_impl(CoreJsAbiRuntime*, const CoreJsAbiValue*, const CoreJsAbiValue*, size_t) {
    if (g_state != nullptr) stopCamera(g_state);
    return {CoreJsAbiValue{.kind = CoreJsAbiValueKindBoolean, .data = {.boolean = true}}};
}

CoreJsAbiValueOrError cameraStatus_impl(CoreJsAbiRuntime* rt, const CoreJsAbiValue*, const CoreJsAbiValue*, size_t) {
    State* st = g_state;
    if (st == nullptr) return makeError(rt, "cameraStatus: module not loaded");
    std::lock_guard<std::mutex> lk(st->mu);
    ObjBuilder b(rt);
    b.boolean("streaming", st->streaming).str("camera", st->camInfo)
        .num("frames", static_cast<double>(st->frames.load()))
        .num("unmappedFrames", static_cast<double>(st->unmappedFrames.load()))
        .num("unsupportedFrames", static_cast<double>(st->unsupportedFrames.load()))
        .num("srcW", st->srcW).num("srcH", st->srcH).num("srcFormat", st->srcFormat)
        .num("convMs", st->latestConvMs)
        .num("lastNotification", st->lastNotification.load()).num("notifications", st->notificationCount.load());
    return b.finish("cameraStatus: result");
}

// detect() -> {found,cx,cy,r,rBox,area,maskCount,blobs,w,h,ms,frame,fresh,frameId,convMs,srcW,srcH,tsNs}
CoreJsAbiValueOrError detect_impl(CoreJsAbiRuntime* rt, const CoreJsAbiValue*, const CoreJsAbiValue*, size_t) {
    State* st = g_state;
    if (st == nullptr) return makeError(rt, "detect: module not loaded");
    uint64_t frameId;
    double convMs;
    int srcW, srcH;
    int64_t ts;
    {
        std::lock_guard<std::mutex> lk(st->mu);
        frameId = st->frames.load();
        if (st->latest.w > 0) st->work = st->latest;  // ~57 KB copy at 160x120; keeps the camera thread unblocked
        convMs = st->latestConvMs;
        srcW = st->srcW;
        srcH = st->srcH;
        ts = st->latestTsNs;
    }
    ObjBuilder b(rt);
    if (st->work.w == 0) {
        b.boolean("found", false).boolean("frame", false).num("frameId", 0);
        return b.finish("detect: result");
    }
    balltrack::DetectResult r = st->detector.detect(st->work);
    putResult(b, r);
    b.boolean("frame", true).boolean("fresh", frameId != st->consumedFrame).num("frameId", static_cast<double>(frameId))
        .num("convMs", convMs).num("srcW", srcW).num("srcH", srcH).num("tsMs", static_cast<double>(ts) / 1e6);
    st->consumedFrame = frameId;
    return b.finish("detect: result");
}

// detectRGBA(arrayBuffer, width, height[, procW, procH]): TS fallback path (e.g. pixels read from a
// camera texture via ProceduralTextureProvider.getPixels). Same output as detect().
CoreJsAbiValueOrError detectRGBA_impl(CoreJsAbiRuntime* rt, const CoreJsAbiValue*, const CoreJsAbiValue* args, size_t n) {
    State* st = g_state;
    if (st == nullptr) return makeError(rt, "detectRGBA: module not loaded");
    if (n < 3 || args[0].kind != CoreJsAbiValueKindObject) return makeError(rt, "detectRGBA(buffer: ArrayBuffer, w, h[, procW, procH])");
    CoreJsAbiObject o{args[0].data.pointer};
    if (!rt->vt->object_is_arraybuffer(rt, &o)) return makeError(rt, "detectRGBA: arg0 must be an ArrayBuffer (pass typedArray.buffer)");
    CoreJsAbiArrayBuffer ab{args[0].data.pointer};
    CoreJsAbiUint8SpanOrError sp = rt->vt->get_arraybuffer_span(rt, &ab);
    if (sp.is_error) return makeError(rt, "detectRGBA: get_arraybuffer_span failed");
    const int w = static_cast<int>(numArg(args, n, 1, 0)), h = static_cast<int>(numArg(args, n, 2, 0));
    if (w <= 0 || h <= 0 || sp.span_or_error.span.length < static_cast<size_t>(w) * h * 4) return makeError(rt, "detectRGBA: buffer smaller than w*h*4");
    const int pw = static_cast<int>(numArg(args, n, 3, w)), ph = static_cast<int>(numArg(args, n, 4, h));
    const double t0 = balltrack::nowMs();
    balltrack::downscaleRgb(sp.span_or_error.span.data, w, h, w * 4, 4, st->work, pw, ph);
    const double convMs = balltrack::nowMs() - t0;
    balltrack::DetectResult r = st->detector.detect(st->work);
    ObjBuilder b(rt);
    putResult(b, r);
    b.num("convMs", convMs).num("srcW", w).num("srcH", h);
    return b.finish("detectRGBA: result");
}

// SpecsCamera exposes no intrinsics (checked SpecsCamera*.h, NDK 1.3.0): use the Lens API
// (CameraModule / DeviceCamera in TS) instead. Returns the stream geometry so TS can scale.
CoreJsAbiValueOrError getIntrinsics_impl(CoreJsAbiRuntime* rt, const CoreJsAbiValue*, const CoreJsAbiValue*, size_t) {
    State* st = g_state;
    if (st == nullptr) return makeError(rt, "getIntrinsics: module not loaded");
    std::lock_guard<std::mutex> lk(st->mu);
    ObjBuilder b(rt);
    b.boolean("available", false)
        .str("reason", "SpecsCamera NDK 1.3.0 has no intrinsics/calibration API; use Lens API DeviceCamera intrinsics in TS")
        .num("srcW", st->srcW).num("srcH", st->srcH).num("procW", st->procW).num("procH", st->procH);
    return b.finish("getIntrinsics: result");
}

bool register_export(CoreJsAbiRuntime* runtime, CoreJsAbiObject* moduleObject, std::string_view propName, HostFunction fn) {
    auto wrappedFunction = std::make_unique<HostFunctionWrapper>(std::move(fn));
    CoreJsAbiFunctionOrError functionOrError = runtime->vt->create_function_from_host_function(runtime, wrappedFunction.get());
    if (functionOrError.is_error) {
        // create_function_from_host_function releases hf on error
        wrappedFunction.release();
        return false;
    }
    wrappedFunction.release();
    CoreJsAbiManagedPointer* functionPtr = functionOrError.ptr_or_error.ptr;
    CoreJsAbiValue functionAsAbiValue{.kind = CoreJsAbiValueKindObject, .data = {.pointer = functionPtr}};
    if (runtime->vt->set_object_property_from_string(runtime, moduleObject, propName.data(), propName.size(), &functionAsAbiValue).is_error) {
        return false;  // ownership was transferred
    }
    return true;
}

}  // namespace

void assignNativeFunctions(CoreJsAbiRuntime* runtime, struct CoreJsAbiObject* moduleObject) {
    if (g_state == nullptr) g_state = new (std::nothrow) State();
    (void)(register_export(runtime, moduleObject, "ping", ping_impl) &&
        register_export(runtime, moduleObject, "version", version_impl) &&
        register_export(runtime, moduleObject, "setColor", setColor_impl) &&
        register_export(runtime, moduleObject, "selfTest", selfTest_impl) &&
        register_export(runtime, moduleObject, "startCamera", startCamera_impl) &&
        register_export(runtime, moduleObject, "stopCamera", stopCamera_impl) &&
        register_export(runtime, moduleObject, "cameraStatus", cameraStatus_impl) &&
        register_export(runtime, moduleObject, "detect", detect_impl) &&
        register_export(runtime, moduleObject, "detectRGBA", detectRGBA_impl) &&
        register_export(runtime, moduleObject, "getIntrinsics", getIntrinsics_impl));
}
}  // namespace usercode

extern "C" {
void CoreJsOnLoad(CoreJsAbiRuntime* runtime, struct CoreJsAbiObject* moduleObject, void**) {
    usercode::assignNativeFunctions(runtime, moduleObject);
}

void CoreJsOnUnload(CoreJsAbiRuntime*, void*) {
    // Per-load state is torn down here (statics survive a reload, see abi.h LIBRARY LIFETIME).
    if (usercode::g_state != nullptr) {
        usercode::stopCamera(usercode::g_state);
        delete usercode::g_state;
        usercode::g_state = nullptr;
    }
}
}
