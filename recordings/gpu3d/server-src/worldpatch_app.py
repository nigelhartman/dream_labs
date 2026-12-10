"""
WorldPatch service: photo + instruction -> edited photo (Qwen-Image-Edit-2509, nunchaku FP4, 4-step Lightning)
-> 3D Gaussian splat (Apple ml-sharp) -> optimised splat for AR glasses (.ply + .spz).

Container "specs-worldpatch" (network alias "specs-sharp"), published on 127.0.0.1:8189 only.
Endpoints: GET /health, POST /edit-image, POST /image-to-splat, POST /patch, GET /files/{name}
"""
import gzip
import io
import json
import math
import os
import threading
import time
import traceback
import uuid
from pathlib import Path

import numpy as np
import torch
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse, JSONResponse, Response
from PIL import Image, ImageOps
from plyfile import PlyData, PlyElement

from sharp.models import PredictorParams, create_predictor
from sharp.cli.predict import predict_image
from sharp.utils import color_space as cs_utils
from sharp.utils.gaussians import convert_rgb_to_spherical_harmonics

OUT = Path(os.environ.get("OUT_DIR", "/outputs"))
OUT.mkdir(parents=True, exist_ok=True)
CKPT = os.environ.get("SHARP_CKPT", "/torch_cache/sharp_2572gikvuh.pt")
EDIT_MODEL = os.environ.get(
    "EDIT_MODEL", "nunchaku-ai/nunchaku-qwen-image-edit-2509/lightning-251115/"
                  "svdq-fp4_r32-qwen-image-edit-2509-lightning-4steps-251115.safetensors")
EDIT_STEPS = int(os.environ.get("EDIT_STEPS", "4"))
EDIT_BLOCKS_ON_GPU = int(os.environ.get("EDIT_BLOCKS_ON_GPU", "60"))  # Qwen-Image has 60 blocks
ENABLE_EDIT = os.environ.get("ENABLE_EDIT", "1") == "1"

_lock = threading.Lock()
S = {"sharp_loaded": False, "edit_loaded": False, "edit_error": None, "jobs": 0, "last": None}
M = {}

COORDS = {
    "frame": "OpenCV camera frame of the (edited) photo: +x right, +y down, +z forward (into the scene). "
             "Camera centre at the origin, looking down +z.",
    "units": "metres (metric scale estimated by SHARP from a single image; depends on focal_px - "
             "pass the real camera focal length in pixels for correct scale, else a 30 mm-equivalent is assumed)",
    "to_opengl_or_lens_studio": "p_gl = (x, -y, -z) [y up, camera looks down -z]; Lens Studio uses cm: multiply by 100. "
                                "Quaternion (w,x,y,z) -> (-x, w, -z, y) (= 180 deg rotation about x). "
                                "Use frame=opengl to get this already applied.",
    "anchor": "Place the splat as a child of an object at the capture camera pose (world-from-camera transform at "
              "the moment the photo was taken); with frame=opengl the splat's local space equals the camera's local space.",
    "color": "f_dc_* are degree-0 SH of sRGB colour (SHARP converts its linear output to sRGB on export)",
}


# ---------------------------------------------------------------- models
def load_sharp():
    t = time.time()
    p = create_predictor(PredictorParams())
    p.load_state_dict(torch.load(CKPT, weights_only=True))
    p.eval().to("cuda")
    M["sharp"] = p
    # warm-up: creates cuBLAS/cuSOLVER handles + kernels before the edit model takes its share of VRAM
    predict_image(p, np.zeros((256, 256, 3), np.uint8), 300.0, torch.device("cuda"))
    torch.cuda.empty_cache()
    S["sharp_loaded"] = True
    S["vram_after_sharp_gb"] = round(torch.cuda.memory_allocated() / 2**30, 2)
    S["sharp_load_s"] = round(time.time() - t, 1)


def load_edit():
    t = time.time()
    from diffusers import FlowMatchEulerDiscreteScheduler, QwenImageEditPlusPipeline
    from nunchaku import NunchakuQwenImageTransformer2DModel
    sched = FlowMatchEulerDiscreteScheduler.from_config({
        "base_image_seq_len": 256, "base_shift": math.log(3), "invert_sigmas": False, "max_image_seq_len": 8192,
        "max_shift": math.log(3), "num_train_timesteps": 1000, "shift": 1.0, "shift_terminal": None,
        "stochastic_sampling": False, "time_shift_type": "exponential", "use_beta_sigmas": False,
        "use_dynamic_shifting": True, "use_exponential_sigmas": False, "use_karras_sigmas": False})
    tr = NunchakuQwenImageTransformer2DModel.from_pretrained(EDIT_MODEL)
    if EDIT_BLOCKS_ON_GPU < 60:  # must happen before the pipeline is assembled
        tr.set_offload(True, use_pin_memory=False, num_blocks_on_gpu=EDIT_BLOCKS_ON_GPU)
    pipe = QwenImageEditPlusPipeline.from_pretrained(
        "Qwen/Qwen-Image-Edit-2509", transformer=tr, scheduler=sched, torch_dtype=torch.bfloat16)
    # VRAM budget: the 7B text encoder (16 GB bf16) is streamed layer-by-layer from CPU RAM
    # (sequential offload); the FP4 transformer keeps EDIT_BLOCKS_ON_GPU of its 60 blocks resident.
    if EDIT_BLOCKS_ON_GPU < 60:
        pipe._exclude_from_cpu_offload.append("transformer")
        pipe.enable_sequential_cpu_offload()
    else:
        tr.to("cuda")
        pipe._exclude_from_cpu_offload.append("transformer")
        pipe.enable_sequential_cpu_offload()
    M["edit"] = pipe
    torch.cuda.empty_cache()
    S["vram_after_edit_gb"] = round(torch.cuda.memory_allocated() / 2**30, 2)
    S["edit_loaded"] = True
    S["edit_load_s"] = round(time.time() - t, 1)


def load_whisper():
    t = time.time()
    from faster_whisper import WhisperModel
    M["asr"] = WhisperModel(os.environ.get("ASR_MODEL", "large-v3-turbo"), device="cuda", compute_type="float16")
    S["asr_loaded"] = True
    S["asr_load_s"] = round(time.time() - t, 1)


def decode_audio(data: bytes) -> np.ndarray:
    """Any container/codec PyAV can read -> 16 kHz mono float32."""
    import av
    out = []
    with av.open(io.BytesIO(data), mode="r") as c:
        rs = av.AudioResampler(format="s16", layout="mono", rate=16000)
        for frame in c.decode(audio=0):
            for f in rs.resample(frame):
                out.append(f.to_ndarray().reshape(-1))
        for f in rs.resample(None):
            out.append(f.to_ndarray().reshape(-1))
    return (np.concatenate(out).astype(np.float32) / 32768.0) if out else np.zeros(1600, np.float32)


def transcribe_bytes(data: bytes, language=None):
    if "asr" not in M:
        raise HTTPException(503, "ASR model not loaded")
    t = time.time()
    segs, info = M["asr"].transcribe(decode_audio(data), language=language or None, vad_filter=True, beam_size=5)
    text = " ".join(s.text.strip() for s in segs).strip()
    return {"text": text, "language": info.language, "language_probability": round(info.language_probability, 3),
            "audio_seconds": round(info.duration, 2), "seconds": round(time.time() - t, 2)}


def _load_all():
    try:
        load_whisper()
    except Exception:
        S["asr_error"] = traceback.format_exc()[-400:]
        traceback.print_exc()
    try:
        load_sharp()
    except Exception:
        S["sharp_error"] = traceback.format_exc()
        traceback.print_exc()
    if ENABLE_EDIT:
        try:
            load_edit()
        except Exception:
            S["edit_error"] = traceback.format_exc()
            traceback.print_exc()


# ---------------------------------------------------------------- helpers
def read_image(data: bytes):
    """Returns (RGB PIL image, focal length in px from EXIF or 30mm-equivalent default)."""
    img = Image.open(io.BytesIO(data))
    exif = img.getexif()
    f35 = None
    try:
        sub = exif.get_ifd(0x8769)
        f35 = sub.get(0xA405) or None  # FocalLengthIn35mmFilm
    except Exception:
        pass
    img = ImageOps.exif_transpose(img).convert("RGB")
    f35 = float(f35) if f35 else 30.0
    w, h = img.size
    f_px = f35 * math.hypot(w, h) / math.hypot(36, 24)
    return img, f_px


def edit(img: Image.Image, prompt: str, seed=0, steps=EDIT_STEPS):
    if "edit" not in M:
        raise HTTPException(503, f"edit model not loaded: {S.get('edit_error') or 'still loading'}")
    g = torch.Generator("cpu").manual_seed(seed)
    out = M["edit"](image=[img], prompt=prompt, true_cfg_scale=1.0, num_inference_steps=steps,
                    generator=g).images[0]
    torch.cuda.empty_cache()
    return out


def sharp_arrays(img: Image.Image, f_px: float):
    """Run SHARP; return dict of float32 numpy arrays in the standard 3DGS PLY parameterisation."""
    arr = np.asarray(img.convert("RGB"))
    g = predict_image(M["sharp"], arr, f_px, torch.device("cuda"))
    xyz = g.mean_vectors.flatten(0, 1)
    col = convert_rgb_to_spherical_harmonics(cs_utils.linearRGB2sRGB(g.colors.flatten(0, 1)))
    op = g.opacities.flatten(0, 1).clamp(1e-6, 1 - 1e-6)
    d = {
        "xyz": xyz.float().cpu().numpy(),
        "f_dc": col.float().cpu().numpy(),
        "opacity": torch.log(op / (1 - op)).float().cpu().numpy().reshape(-1),
        "scale": torch.log(g.singular_values.flatten(0, 1)).float().cpu().numpy(),
        "rot": g.quaternions.flatten(0, 1).float().cpu().numpy(),  # (w, x, y, z)
    }
    del g
    torch.cuda.empty_cache()
    return d


def optimize(d, max_splats=150_000, max_depth_m=6.0, min_opacity=0.05, min_scale_m=1e-4, max_scale_m=0.5):
    n0 = len(d["opacity"])
    z = d["xyz"][:, 2]
    alpha = 1 / (1 + np.exp(-d["opacity"]))
    s = np.exp(d["scale"])
    smax = s.max(1)
    keep = (z > 0.05) & (alpha >= min_opacity) & (smax >= min_scale_m) & (smax <= max_scale_m)
    if max_depth_m and max_depth_m > 0:
        keep &= z <= max_depth_m
    keep &= np.isfinite(d["xyz"]).all(1)
    idx = np.nonzero(keep)[0]
    stats = {"input": n0, "after_depth_opacity_scale_filter": int(len(idx))}
    if max_splats and len(idx) > max_splats:
        # importance = opacity x scale volume (the requested heuristic); volume^(2/3) ~ projected area,
        # which keeps large background splats from crowding out fine foreground detail.
        vol = np.exp(d["scale"][idx].sum(1))
        imp = alpha[idx] * np.power(vol, 2.0 / 3.0)
        top = np.argpartition(-imp, max_splats - 1)[:max_splats]
        idx = np.sort(idx[top])
    stats["output"] = int(len(idx))
    return {k: v[idx] for k, v in d.items()}, stats


def to_frame(d, frame):
    if frame != "opengl":
        return d
    d = dict(d)
    d["xyz"] = d["xyz"] * np.array([1, -1, -1], np.float32)
    w, x, y, z = d["rot"].T
    d["rot"] = np.stack([-x, w, -z, y], 1)
    return d


def write_ply(d, path, normals=True):
    n = len(d["opacity"])
    names = ["x", "y", "z"] + (["nx", "ny", "nz"] if normals else []) + \
            ["f_dc_0", "f_dc_1", "f_dc_2", "opacity", "scale_0", "scale_1", "scale_2", "rot_0", "rot_1", "rot_2", "rot_3"]
    el = np.empty(n, dtype=[(k, "<f4") for k in names])
    for i, k in enumerate("xyz"):
        el[k] = d["xyz"][:, i]
    if normals:
        el["nx"] = el["ny"] = el["nz"] = 0
    for i in range(3):
        el[f"f_dc_{i}"] = d["f_dc"][:, i]
        el[f"scale_{i}"] = d["scale"][:, i]
    el["opacity"] = d["opacity"]
    rot = d["rot"] / np.linalg.norm(d["rot"], axis=1, keepdims=True).clip(1e-8)
    for i in range(4):
        el[f"rot_{i}"] = rot[:, i]
    PlyData([PlyElement.describe(el, "vertex")], text=False, byte_order="<").write(str(path))


def write_spz(d, path):
    """SPZ v2, SH degree 0 (port of Pico_OpenDream/backend/server/ply-to-spz.js)."""
    n = len(d["opacity"])
    fixed = np.round(d["xyz"].astype(np.float64) * 4096).astype(np.int32)
    pos = np.stack([fixed & 0xFF, (fixed >> 8) & 0xFF, (fixed >> 16) & 0xFF], -1).astype(np.uint8).reshape(-1)
    u8 = lambda a: np.clip(np.round(a), 0, 255).astype(np.uint8)
    alpha = u8(1 / (1 + np.exp(-d["opacity"].astype(np.float64))) * 255)
    col = u8(d["f_dc"] * (0.15 * 255) + 127.5).reshape(-1)
    scl = u8((d["scale"] + 10) * 16).reshape(-1)
    q = np.concatenate([d["rot"][:, 1:4], d["rot"][:, :1]], 1).astype(np.float64)  # x,y,z,w
    ln = np.linalg.norm(q, axis=1)
    bad = ~(np.isfinite(ln) & (ln > 0))
    q[bad] = [0, 0, 0, 1]
    ln[bad] = 1
    sgn = np.where(q[:, 3] < 0, -127.5, 127.5) / ln
    rot = u8(q[:, :3] * sgn[:, None] + 127.5).reshape(-1)
    hdr = np.array([0x5053474E, 2, n], dtype="<u4").tobytes() + bytes([0, 12, 0, 0])
    Path(path).write_bytes(gzip.compress(hdr + pos.tobytes() + alpha.tobytes() + col.tobytes() + scl.tobytes() + rot.tobytes(), 6))


def splat_outputs(job, d, opts, timings):
    t = time.time()
    od, stats = optimize(d, opts["max_splats"], opts["max_depth_m"], opts["min_opacity"],
                         opts["min_scale_m"], opts["max_scale_m"])
    od = to_frame(od, opts["frame"])
    ply, spz = OUT / f"{job}.ply", OUT / f"{job}.spz"
    write_ply(od, ply, normals=opts["normals"])
    write_spz(od, spz)
    timings["optimize_and_write"] = round(time.time() - t, 2)
    xyz = od["xyz"]
    bounds = {"min": xyz.min(0).round(3).tolist(), "max": xyz.max(0).round(3).tolist()} if len(xyz) else None
    return {"ply_url": f"/files/{ply.name}", "spz_url": f"/files/{spz.name}",
            "ply_bytes": ply.stat().st_size, "spz_bytes": spz.stat().st_size,
            "splat_count": stats["output"], "prune_stats": stats, "bounds_m": bounds}


def splat_opts(max_splats, max_depth_m, min_opacity, frame, normals, min_scale_m=1e-4, max_scale_m=0.5):
    if frame not in ("opencv", "opengl"):
        raise HTTPException(400, "frame must be opencv or opengl")
    return dict(max_splats=max_splats, max_depth_m=max_depth_m, min_opacity=min_opacity, frame=frame,
                normals=normals, min_scale_m=min_scale_m, max_scale_m=max_scale_m)


def intrinsics(img, f_px):
    w, h = img.size
    return {"width": w, "height": h, "fx": round(f_px, 2), "fy": round(f_px, 2), "cx": w / 2, "cy": h / 2}


# ---------------------------------------------------------------- API
app = FastAPI(title="WorldPatch (Qwen-Image-Edit-2509 nunchaku + Apple SHARP)")


@app.on_event("startup")
def _startup():
    threading.Thread(target=_load_all, daemon=True).start()


@app.get("/health")
def health():
    free, total = torch.cuda.mem_get_info()
    return {"ok": S["sharp_loaded"], "busy": _lock.locked(), "gpu_free_gb": round(free / 2**30, 2),
            "torch_allocated_gb": round(torch.cuda.memory_allocated() / 2**30, 2),
            "torch_reserved_gb": round(torch.cuda.memory_reserved() / 2**30, 2),
            **{k: (v if k != "edit_error" or v is None else v[-400:]) for k, v in S.items()}}


@app.get("/files/{name}")
def files(name: str):
    p = OUT / os.path.basename(name)
    if not p.exists():
        raise HTTPException(404, "not found")
    return FileResponse(p, filename=p.name)


@app.post("/edit-image")
def edit_image(image: UploadFile = File(...), prompt: str = Form(...), seed: int = Form(0),
               steps: int = Form(EDIT_STEPS)):
    img, _ = read_image(image.file.read())
    t = time.time()
    with _lock:
        out = edit(img, prompt, seed, steps)
    buf = io.BytesIO()
    out.save(buf, format="PNG")
    return Response(buf.getvalue(), media_type="image/png", headers={"X-Edit-Seconds": f"{time.time() - t:.2f}"})


@app.post("/image-to-splat")
def image_to_splat(image: UploadFile = File(...), focal_px: float = Form(0.0), fmt: str = Form("json"),
                   optimize_splats: bool = Form(True, alias="optimize"), max_splats: int = Form(150000),
                   max_depth_m: float = Form(6.0), min_opacity: float = Form(0.05), frame: str = Form("opencv"),
                   normals: bool = Form(True)):
    """fmt: json (urls + stats) | ply | spz. optimize=false returns all ~1.2M splats (no depth/opacity/cap)."""
    if not S["sharp_loaded"]:
        raise HTTPException(503, "SHARP still loading")
    job = time.strftime("%Y%m%d-%H%M%S") + "-" + uuid.uuid4().hex[:6]
    img, f = read_image(image.file.read())
    f = focal_px if focal_px > 0 else f
    timings = {}
    t = time.time()
    with _lock:
        d = sharp_arrays(img, f)
    timings["sharp"] = round(time.time() - t, 2)
    opts = splat_opts(max_splats if optimize_splats else 0, max_depth_m if optimize_splats else 0,
                      min_opacity if optimize_splats else 0, frame, normals,
                      *(() if optimize_splats else (0.0, 1e9)))
    res = splat_outputs(job, d, opts, timings)
    info = {"id": job, **res, "timings_s": timings, "intrinsics": intrinsics(img, f), "coordinates": COORDS,
            "frame": frame}
    (OUT / f"{job}.json").write_text(json.dumps(info, indent=1))
    S["jobs"] += 1
    S["last"] = {k: info[k] for k in ("id", "splat_count", "timings_s")}
    print("SPLAT", S["last"], flush=True)
    hdr = {"X-Job-Id": job, "X-Splats": str(res["splat_count"])}
    if fmt == "ply":
        return FileResponse(OUT / f"{job}.ply", filename=f"{job}.ply", headers=hdr)
    if fmt == "spz":
        return FileResponse(OUT / f"{job}.spz", filename=f"{job}.spz", headers=hdr)
    return JSONResponse(info, headers=hdr)


@app.post("/transcribe")
def transcribe(audio: UploadFile = File(...), language: str = Form("")):
    """Speech-to-text (faster-whisper large-v3-turbo). Accepts wav/webm/m4a/mp3/ogg/aiff (decoded with PyAV)."""
    data = audio.file.read()
    with _lock:
        return transcribe_bytes(data, language)


@app.post("/patch")
def patch(image: UploadFile = File(...), prompt: str = Form(""), audio: UploadFile | None = File(None),
          language: str = Form(""), max_splats: int = Form(150000),
          focal_px: float = Form(0.0), max_depth_m: float = Form(6.0), min_opacity: float = Form(0.05),
          frame: str = Form("opencv"), normals: bool = Form(True), seed: int = Form(0),
          steps: int = Form(EDIT_STEPS)):
    """photo + prompt -> edit -> SHARP -> optimise. Empty prompt skips the edit."""
    if not S["sharp_loaded"]:
        raise HTTPException(503, "SHARP still loading")
    job = time.strftime("%Y%m%d-%H%M%S") + "-" + uuid.uuid4().hex[:6]
    img, f = read_image(image.file.read())
    f = focal_px if focal_px > 0 else f
    img.save(OUT / f"{job}_input.jpg", quality=92)
    timings = {}
    t_all = time.time()
    asr = None
    with _lock:
        torch.cuda.reset_peak_memory_stats()
        if audio is not None and not prompt.strip():  # spoken prompt
            asr = transcribe_bytes(audio.file.read(), language)
            prompt = asr["text"]
            timings["transcribe"] = asr["seconds"]
        if prompt.strip():
            t = time.time()
            ed = edit(img, prompt, seed, steps)
            timings["edit"] = round(time.time() - t, 2)
            f = f * ed.size[0] / img.size[0]  # keep the same field of view after the edit's resize
        else:
            ed = img
        ed.save(OUT / f"{job}_edited.png")
        t = time.time()
        d = sharp_arrays(ed, f)
        timings["sharp"] = round(time.time() - t, 2)
        peak = round(torch.cuda.max_memory_allocated() / 2**30, 2)
    res = splat_outputs(job, d, splat_opts(max_splats, max_depth_m, min_opacity, frame, normals), timings)
    timings["total"] = round(time.time() - t_all, 2)
    info = {"id": job, "prompt": prompt, "transcription": asr, "input_image_url": f"/files/{job}_input.jpg",
            "edited_image_url": f"/files/{job}_edited.png", **res, "timings_s": timings,
            "intrinsics": intrinsics(ed, f), "frame": frame, "coordinates": COORDS, "torch_peak_vram_gb": peak}
    (OUT / f"{job}.json").write_text(json.dumps(info, indent=1))
    S["jobs"] += 1
    S["last"] = {k: info[k] for k in ("id", "splat_count", "timings_s")}
    print("PATCH", S["last"], flush=True)
    return JSONResponse(info)
