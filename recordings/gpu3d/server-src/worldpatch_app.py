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


import base64
import re

OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"
OPENROUTER_EDIT_MODEL = os.environ.get("OPENROUTER_EDIT_MODEL", "google/gemini-2.5-flash-image")
OPENROUTER_LLM_MODEL = os.environ.get("OPENROUTER_LLM_MODEL", "google/gemini-2.5-flash")

# ---- Bright-for-glasses prompting (SPECS display is additive: black = transparent, dark = faint)
BRIGHT_SUFFIX = (" Style for an additive AR display: bright high-key lighting, luminous, light and saturated colors, "
                 "glowing elements, no dark areas, no black, no night, daylight ambience. "
                 "Keep the original room/street geometry, camera viewpoint and framing unchanged.")
_DARK_RULES = [  # (regex, replacement) applied case-insensitively, in order
    (r"\b(pitch[- ])?dark(ness|ened)?\b", "brightly lit"),
    (r"\b(spooky|creepy|scary|horror|haunted|sinister|menacing)\b", "whimsical-mysterious (pastel, glowing, not scary)"),
    (r"\b(gloomy|grim|bleak|shadowy|murky|moody|noir)\b", "airy, luminous"),
    (r"\bmidnight\b|\bnight[- ]?time\b|\bat night\b|\bnight\b", "glowing golden-hour"),
    (r"\bblack\b", "white"),
    (r"\bunlit\b|\bpoorly lit\b|\bdim(ly lit)?\b", "brightly lit"),
]


def brighten_prompt(prompt: str) -> str:
    p = prompt
    for pat, rpl in _DARK_RULES:
        p = re.sub(pat, rpl, p, flags=re.IGNORECASE)
    # neon/cyberpunk prompts pull the model towards night scenes: spell out the bright variant explicitly
    p = re.sub(r"\bcyberpunk\b", "bright daytime cyberpunk (white and pastel walls, sunlit)", p, flags=re.IGNORECASE)
    p = re.sub(r"\bneon( lights?)?\b", "pastel neon accents on light surfaces", p, flags=re.IGNORECASE)
    p = p.strip()
    if p and p[-1] not in ".!?":
        p += "."
    if re.search(r"sci-?fi|cyber|neon|space", p, re.IGNORECASE):
        p += " Bright sci-fi: neon on white/pastel surfaces, well lit, not dark."
    return p + BRIGHT_SUFFIX


def _openrouter_key():
    k = os.environ.get("OPENROUTER_API_KEY", "")
    if not k:
        raise HTTPException(400, "provider openrouter requested but OPENROUTER_API_KEY is not set on the server")
    return k


def edit_openrouter(img: Image.Image, prompt: str):
    """Gemini image edit through OpenRouter (code path ready; needs OPENROUTER_API_KEY in the env)."""
    import requests
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=92)
    data_url = "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()
    r = requests.post(OPENROUTER_URL, timeout=180, headers={"Authorization": f"Bearer {_openrouter_key()}"}, json={
        "model": OPENROUTER_EDIT_MODEL, "modalities": ["image", "text"],
        "messages": [{"role": "user", "content": [
            {"type": "text", "text": f"Edit this photo: {prompt}. Return the edited image only."},
            {"type": "image_url", "image_url": {"url": data_url}}]}]})
    if r.status_code != 200:
        raise HTTPException(502, f"openrouter edit failed: {r.status_code} {r.text[:300]}")
    msg = r.json()["choices"][0]["message"]
    imgs = msg.get("images") or []
    if not imgs:
        raise HTTPException(502, f"openrouter returned no image: {str(msg.get('content'))[:300]}")
    url = imgs[0]["image_url"]["url"]
    return Image.open(io.BytesIO(base64.b64decode(url.split(",", 1)[1]))).convert("RGB")


def edit_any(img, prompt, seed=0, steps=EDIT_STEPS, provider="qwen", bright=True):
    """Returns (edited image, effective prompt). provider: qwen | openrouter | none."""
    eff = brighten_prompt(prompt) if bright else prompt
    if provider == "none" or not prompt.strip():
        return img, None
    if provider == "openrouter":
        return edit_openrouter(img, eff), eff
    if provider != "qwen":
        raise HTTPException(400, "edit_provider must be qwen | openrouter | none")
    return edit(img, eff, seed, steps), eff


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


SH_C0 = 0.28209479177387814


def dc_to_rgb(f_dc):
    return np.clip(0.5 + SH_C0 * f_dc, 0.0, 1.0)


def luminance(f_dc):
    rgb = dc_to_rgb(f_dc)
    return rgb @ np.array([0.2126, 0.7152, 0.0722], np.float32)


def optimize(d, max_splats=150_000, max_depth_m=6.0, min_opacity=0.05, min_scale_m=1e-4, max_scale_m=0.5,
             min_luminance=0.0, brightness=1.0, gamma=1.0):
    n0 = len(d["opacity"])
    z = d["xyz"][:, 2]
    alpha = 1 / (1 + np.exp(-d["opacity"]))
    s = np.exp(d["scale"])
    smax = s.max(1)
    keep = (z > 0.05) & (alpha >= min_opacity) & (smax >= min_scale_m) & (smax <= max_scale_m)
    if max_depth_m and max_depth_m > 0:
        keep &= z <= max_depth_m
    keep &= np.isfinite(d["xyz"]).all(1)
    n_geo = int(keep.sum())
    if min_luminance and min_luminance > 0:
        # additive display: near-black splats are invisible but still cost bandwidth/fill-rate
        keep &= luminance(d["f_dc"]) >= min_luminance
    idx = np.nonzero(keep)[0]
    stats = {"input": n0, "after_depth_opacity_scale_filter": n_geo,
             "dark_pruned": n_geo - int(len(idx)), "after_dark_prune": int(len(idx))}
    if max_splats and len(idx) > max_splats:
        # importance = opacity x scale volume (the requested heuristic); volume^(2/3) ~ projected area,
        # which keeps large background splats from crowding out fine foreground detail.
        vol = np.exp(d["scale"][idx].sum(1))
        imp = alpha[idx] * np.power(vol, 2.0 / 3.0)
        top = np.argpartition(-imp, max_splats - 1)[:max_splats]
        idx = np.sort(idx[top])
    stats["output"] = int(len(idx))
    out = {k: v[idx] for k, v in d.items()}
    if brightness != 1.0 or gamma != 1.0:  # optional lift: rgb' = clip(brightness * rgb^(1/gamma))
        rgb = np.clip(brightness * np.power(dc_to_rgb(out["f_dc"]), 1.0 / gamma), 0, 1)
        out["f_dc"] = ((rgb - 0.5) / SH_C0).astype(np.float32)
    return out, stats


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
                         opts["min_scale_m"], opts["max_scale_m"], opts.get("min_luminance", 0.0),
                         opts.get("brightness", 1.0), opts.get("gamma", 1.0))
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


def splat_opts(max_splats, max_depth_m, min_opacity, frame, normals, min_scale_m=1e-4, max_scale_m=0.5,
               min_luminance=0.0, brightness=1.0, gamma=1.0):
    if frame not in ("opencv", "opengl"):
        raise HTTPException(400, "frame must be opencv or opengl")
    return dict(max_splats=max_splats, max_depth_m=max_depth_m, min_opacity=min_opacity, frame=frame,
                normals=normals, min_scale_m=min_scale_m, max_scale_m=max_scale_m,
                min_luminance=min_luminance, brightness=max(0.1, brightness), gamma=max(0.1, gamma))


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


# ---------------------------------------------------------------- ambient audio (TangoFlux)
AMBIENT_SR = 44100


def load_ambient():
    """TangoFlux (declare-lab/TangoFlux, 515M + flan-t5-large) kept in CPU RAM, moved to the GPU per request."""
    if "ambient" not in M:
        from tangoflux import TangoFluxInference
        M["ambient"] = TangoFluxInference(name="declare-lab/TangoFlux", device="cpu")
    return M["ambient"]


def ambient_prompt_from(scene_prompt: str) -> str:
    base = re.sub(r"^(please\s+)?(turn|make|transform|change|convert|flood|fill|cover)\s+(this|the)\s+\w+\s+"
                  r"(into|to|with|look like)?\s*", "", scene_prompt.strip(), flags=re.IGNORECASE)
    base = re.sub(r"^(an?|the)\s+", "", base, flags=re.IGNORECASE)
    return (f"Ambient background soundscape of {base}: continuous natural environmental sounds, "
            f"steady, immersive, no music, no speech, high quality field recording")


def make_loop(wave: np.ndarray, sr: int, xfade_s: float = 1.5) -> np.ndarray:
    """Equal-power crossfade of the tail into the head -> seamless loop of length N - L."""
    L = int(xfade_s * sr)
    n = wave.shape[-1]
    if n < 3 * L:
        return wave
    t = np.linspace(0, np.pi / 2, L, dtype=np.float32)
    fade_in, fade_out = np.sin(t), np.cos(t)
    out = wave[..., : n - L].copy()
    out[..., :L] = wave[..., :L] * fade_in + wave[..., n - L:] * fade_out
    peak = np.abs(out).max()
    if peak > 0:
        out = out * (0.89 / peak)  # normalise to -1 dBFS
    return out


def generate_ambient(job: str, scene_prompt: str, duration: float = 15.0, steps: int = 25, seed: int = 0,
                     audio_prompt: str = ""):
    import soundfile as sf
    t = time.time()
    m = load_ambient()
    t_load = time.time() - t
    ap = audio_prompt.strip() or ambient_prompt_from(scene_prompt)
    dur = float(max(5.0, min(28.0, duration)))
    t1 = time.time()
    m.model.to("cuda"); m.vae.to("cuda")
    try:
        torch.manual_seed(seed)
        with torch.no_grad():
            lat = m.model.inference_flow(ap, duration=dur + 1.5, num_inference_steps=steps, guidance_scale=4.5,
                                         seed=seed, disable_progress=True)
            wave = m.vae.decode(lat.transpose(2, 1)).sample.float().cpu()[0].numpy()
    finally:
        m.model.to("cpu"); m.vae.to("cpu")
        torch.cuda.empty_cache()
    wave = wave[:, : int((dur + 1.5) * AMBIENT_SR)]
    loop = make_loop(wave, AMBIENT_SR)
    wav, ogg = OUT / f"{job}_ambient.wav", OUT / f"{job}_ambient.ogg"
    sf.write(wav, loop.T, AMBIENT_SR, subtype="PCM_16")
    sf.write(ogg, loop.T, AMBIENT_SR, format="OGG", subtype="VORBIS")
    return {"ambient_url": f"/files/{ogg.name}", "ambient_wav_url": f"/files/{wav.name}", "audio_prompt": ap,
            "loop_seconds": round(loop.shape[-1] / AMBIENT_SR, 2), "ogg_bytes": ogg.stat().st_size,
            "wav_bytes": wav.stat().st_size, "seconds": round(time.time() - t1, 2), "load_seconds": round(t_load, 2)}


# ---------------------------------------------------------------- scene agent LLM
BEHAVIORS = ["flutter_wander", "swim_school", "orbit", "hover_bob", "drift_float", "hop"]
LLM_LOCAL = os.environ.get("LLM_LOCAL_MODEL", "Qwen/Qwen2.5-3B-Instruct")
SCENE_SYSTEM = f"""You design small animated creatures/objects for an AR scene on bright, additive AR glasses.
Return ONLY a JSON object, no prose, matching exactly:
{{"creatures":[{{"name":str,"count":int 1-12,"mesh_prompt":str,"behavior":one of {BEHAVIORS},
"speed":float m/s 0.05-2,"height_range":[min_m,max_m] each 0-3,"radius":float m 0.2-5,"color":"#RRGGBB","scale":float m 0.03-1}}],
"ambient_prompt":str}}
Rules: 1-3 creatures that fit the scene; small, cute, low-poly game-asset style; bright saturated colors (never black/dark);
mesh_prompt describes ONE object, centered, e.g. "a small colorful butterfly, wings open, low poly game asset";
behavior must be one of the list (fish->swim_school, birds/butterflies->flutter_wander, drones/lanterns->hover_bob,
leaves/bubbles/petals->drift_float, frogs/rabbits->hop, planets/fairies->orbit);
ambient_prompt = a text-to-audio prompt for a seamless background soundscape of the scene (no music, no speech).
Creatures must be small living animals (fish, birds, butterflies, frogs, ducks, fireflies...) or small floating
objects (lanterns, bubbles, petals, drones) - NEVER places, buildings, vehicles, people or the scenery itself.
"name" is 1-2 lowercase words (e.g. "butterfly"). Choose creatures that can actually perform their behavior.
Example for "turn this room into an underwater reef":
{{"creatures":[{{"name":"clownfish","count":8,"mesh_prompt":"a small orange and white clownfish, side view, low poly game asset","behavior":"swim_school","speed":0.4,"height_range":[0.5,1.8],"radius":1.5,"color":"#FF8C2A","scale":0.12}},
{{"name":"jellyfish","count":3,"mesh_prompt":"a glowing pink jellyfish with long tentacles, low poly game asset","behavior":"drift_float","speed":0.1,"height_range":[1.2,2.4],"radius":1.0,"color":"#FF7BD5","scale":0.25}}],
"ambient_prompt":"underwater ambience, gentle bubbles, muffled water movement, soft distant whale calls"}}"""

# keyword sanity check: obvious animal -> behavior mapping overrides an LLM mismatch
BEHAVIOR_HINTS = [
    (r"fish|shark|whale|dolphin|turtle|eel|ray\b|seahorse|duck|swan|goose|mermaid", "swim_school"),
    (r"butterfl|bird|parrot|bat\b|moth|dragonfly|bee\b|hummingbird|toucan|seagull|pigeon", "flutter_wander"),
    (r"frog|rabbit|bunny|kangaroo|grasshopper|cricket|toad", "hop"),
    (r"jellyfish|bubble|leaf|leaves|petal|feather|lantern|balloon|snow|spore|dandelion|ember", "drift_float"),
    (r"drone|ufo|robot|orb|wisp|firefl", "hover_bob"),
    (r"planet|moon|satellite|fairy|fairies|comet|asteroid", "orbit"),
    (r"monkey|squirrel|lizard|cat\b|dog\b|fox", "hop"),
]


def hint_behavior(name, mesh_prompt, beh):
    for txt in (name.lower(), mesh_prompt.lower()):  # the name is the most reliable signal
        for pat, b in BEHAVIOR_HINTS:
            if re.search(pat, txt):
                return b
    return beh


def load_llm():
    if "llm" not in M:
        from transformers import AutoModelForCausalLM, AutoTokenizer
        tok = AutoTokenizer.from_pretrained(LLM_LOCAL)
        mdl = AutoModelForCausalLM.from_pretrained(LLM_LOCAL, torch_dtype=torch.bfloat16)  # CPU; GPU per call
        M["llm"] = (tok, mdl)
    return M["llm"]


def llm_local(system, user, max_new_tokens=600):
    tok, mdl = load_llm()
    msgs = [{"role": "system", "content": system}, {"role": "user", "content": user}]
    ids = tok.apply_chat_template(msgs, add_generation_prompt=True, return_tensors="pt")
    mdl.to("cuda")
    try:
        with torch.no_grad():
            out = mdl.generate(ids.to("cuda"), max_new_tokens=max_new_tokens, do_sample=True, temperature=0.4,
                               top_p=0.9, pad_token_id=tok.eos_token_id)
    finally:
        mdl.to("cpu")
        torch.cuda.empty_cache()
    return tok.decode(out[0, ids.shape[1]:], skip_special_tokens=True)


def llm_openrouter(system, user):
    import requests
    r = requests.post(OPENROUTER_URL, timeout=120, headers={"Authorization": f"Bearer {_openrouter_key()}"}, json={
        "model": OPENROUTER_LLM_MODEL, "response_format": {"type": "json_object"},
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}]})
    if r.status_code != 200:
        raise HTTPException(502, f"openrouter llm failed: {r.status_code} {r.text[:300]}")
    return r.json()["choices"][0]["message"]["content"]


def _hex(c):
    c = str(c).strip()
    return c if re.fullmatch(r"#[0-9a-fA-F]{6}", c) else "#FFD54F"


def validate_plan(raw: str):
    m = re.search(r"\{.*\}", raw, re.DOTALL)
    if not m:
        raise ValueError("no JSON object")
    j = json.loads(m.group(0))
    cs = []
    for c in (j.get("creatures") or [])[:3]:
        beh = str(c.get("behavior", "")).strip()
        if beh not in BEHAVIORS:
            raise ValueError(f"bad behavior {beh}")
        hr = c.get("height_range") or [0.5, 1.5]
        lo, hi = sorted([float(np.clip(float(hr[0]), 0, 3)), float(np.clip(float(hr[-1]), 0, 3))])
        name = " ".join(str(c.get("name", "creature")).split()[:3])[:30]
        mp = str(c.get("mesh_prompt") or name)[:200]
        cs.append({"name": name,
                   "count": int(np.clip(int(c.get("count", 3)), 1, 12)),
                   "mesh_prompt": mp,
                   "behavior": hint_behavior(name, mp, beh),
                   "behavior_llm": beh,
                   "speed": round(float(np.clip(float(c.get("speed", 0.3)), 0.05, 2.0)), 3),
                   "height_range": [round(lo, 2), round(hi, 2)],
                   "radius": round(float(np.clip(float(c.get("radius", 1.5)), 0.2, 5.0)), 2),
                   "color": _hex(c.get("color", "#FFD54F")),
                   "scale": round(float(np.clip(float(c.get("scale", 0.15)), 0.03, 1.0)), 3)})
    if not cs:
        raise ValueError("no creatures")
    return {"creatures": cs, "ambient_prompt": str(j.get("ambient_prompt") or "")[:300]}


def scene_plan(prompt: str, provider="local"):
    user = f"Scene: {prompt}"
    errs = []
    for attempt in range(3):
        t = time.time()
        raw = llm_openrouter(SCENE_SYSTEM, user) if provider == "openrouter" else llm_local(SCENE_SYSTEM, user)
        try:
            plan = validate_plan(raw)
            plan.update({"llm_provider": provider, "llm_model": OPENROUTER_LLM_MODEL if provider == "openrouter" else LLM_LOCAL,
                         "llm_seconds": round(time.time() - t, 2), "attempts": attempt + 1})
            return plan
        except Exception as e:  # invalid JSON / schema -> retry
            errs.append(f"{type(e).__name__}: {e}")
    raise HTTPException(502, f"LLM did not return a valid plan: {errs}")


# ---------------------------------------------------------------- API (edit / splat / patch / asr / ambient / plan)
@app.post("/edit-image")
def edit_image(image: UploadFile = File(...), prompt: str = Form(...), seed: int = Form(0),
               steps: int = Form(EDIT_STEPS), bright: bool = Form(True), edit_provider: str = Form("qwen")):
    img, _ = read_image(image.file.read())
    t = time.time()
    with _lock:
        out, eff = edit_any(img, prompt, seed, steps, edit_provider, bright)
    buf = io.BytesIO()
    out.save(buf, format="PNG")
    return Response(buf.getvalue(), media_type="image/png",
                    headers={"X-Edit-Seconds": f"{time.time() - t:.2f}",
                             "X-Effective-Prompt": (eff or "").encode("ascii", "ignore").decode()[:900]})


@app.post("/image-to-splat")
def image_to_splat(image: UploadFile = File(...), focal_px: float = Form(0.0), fmt: str = Form("json"),
                   optimize_splats: bool = Form(True, alias="optimize"), max_splats: int = Form(150000),
                   max_depth_m: float = Form(6.0), min_opacity: float = Form(0.05), frame: str = Form("opencv"),
                   normals: bool = Form(True), min_luminance: float = Form(0.1), brightness: float = Form(1.0),
                   gamma: float = Form(1.0)):
    """fmt: json (urls + stats) | ply | spz. optimize=false returns all ~1.2M splats (no filters/cap)."""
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
    if optimize_splats:
        opts = splat_opts(max_splats, max_depth_m, min_opacity, frame, normals, min_luminance=min_luminance,
                          brightness=brightness, gamma=gamma)
    else:
        opts = splat_opts(0, 0, 0, frame, normals, 0.0, 1e9)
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


@app.post("/ambient")
def ambient(prompt: str = Form(""), audio_prompt: str = Form(""), duration: float = Form(15.0),
            steps: int = Form(25), seed: int = Form(0), image: UploadFile | None = File(None)):
    """Scene prompt -> seamlessly loopable ambient audio (ogg + wav). image is accepted but not used yet."""
    if not (prompt.strip() or audio_prompt.strip()):
        raise HTTPException(400, "prompt or audio_prompt required")
    job = time.strftime("%Y%m%d-%H%M%S") + "-" + uuid.uuid4().hex[:6]
    with _lock:
        res = generate_ambient(job, prompt, duration, steps, seed, audio_prompt)
    print("AMBIENT", res, flush=True)
    return {"id": job, **res}


@app.post("/scene-plan")
def scene_plan_ep(prompt: str = Form(...), llm_provider: str = Form("local")):
    """Scene prompt -> JSON plan of 1-3 animated creatures (+ ambient prompt). Meshes are made by :8188 /scene-agent."""
    if llm_provider not in ("local", "openrouter"):
        raise HTTPException(400, "llm_provider must be local | openrouter")
    with _lock:
        return scene_plan(prompt, llm_provider)


@app.post("/patch")
def patch(image: UploadFile = File(...), prompt: str = Form(""), audio: UploadFile | None = File(None),
          language: str = Form(""), max_splats: int = Form(150000),
          focal_px: float = Form(0.0), max_depth_m: float = Form(6.0), min_opacity: float = Form(0.05),
          frame: str = Form("opencv"), normals: bool = Form(True), seed: int = Form(0),
          steps: int = Form(EDIT_STEPS), bright: bool = Form(True), edit_provider: str = Form("qwen"),
          min_luminance: float = Form(0.1), brightness: float = Form(1.0), gamma: float = Form(1.0),
          ambient: bool = Form(False), ambient_seconds: float = Form(15.0)):
    """photo + prompt (or spoken audio) -> [bright] edit -> SHARP -> optimise [-> ambient loop]. Empty prompt skips the edit."""
    if not S["sharp_loaded"]:
        raise HTTPException(503, "SHARP still loading")
    job = time.strftime("%Y%m%d-%H%M%S") + "-" + uuid.uuid4().hex[:6]
    img, f = read_image(image.file.read())
    f = focal_px if focal_px > 0 else f
    img.save(OUT / f"{job}_input.jpg", quality=92)
    timings = {}
    t_all = time.time()
    asr = None
    amb = None
    with _lock:
        torch.cuda.reset_peak_memory_stats()
        if audio is not None and not prompt.strip():  # spoken prompt
            asr = transcribe_bytes(audio.file.read(), language)
            prompt = asr["text"]
            timings["transcribe"] = asr["seconds"]
        t = time.time()
        ed, eff = edit_any(img, prompt, seed, steps, edit_provider, bright)
        if eff is not None:
            timings["edit"] = round(time.time() - t, 2)
            f = f * ed.size[0] / img.size[0]  # keep the same field of view after the edit's resize
        ed.save(OUT / f"{job}_edited.png")
        t = time.time()
        d = sharp_arrays(ed, f)
        timings["sharp"] = round(time.time() - t, 2)
        if ambient and prompt.strip():
            amb = generate_ambient(job, prompt, ambient_seconds)
            timings["ambient"] = amb["seconds"]
        peak = round(torch.cuda.max_memory_allocated() / 2**30, 2)
    res = splat_outputs(job, d, splat_opts(max_splats, max_depth_m, min_opacity, frame, normals,
                                           min_luminance=min_luminance, brightness=brightness, gamma=gamma), timings)
    timings["total"] = round(time.time() - t_all, 2)
    info = {"id": job, "prompt": prompt, "effective_prompt": eff, "edit_provider": edit_provider, "bright": bright,
            "transcription": asr, "input_image_url": f"/files/{job}_input.jpg",
            "edited_image_url": f"/files/{job}_edited.png", **res,
            "ambient_url": amb["ambient_url"] if amb else None, "ambient": amb, "timings_s": timings,
            "intrinsics": intrinsics(ed, f), "frame": frame, "coordinates": COORDS, "torch_peak_vram_gb": peak}
    (OUT / f"{job}.json").write_text(json.dumps(info, indent=1))
    S["jobs"] += 1
    S["last"] = {k: info[k] for k in ("id", "splat_count", "timings_s")}
    print("PATCH", S["last"], flush=True)
    return JSONResponse(info)
