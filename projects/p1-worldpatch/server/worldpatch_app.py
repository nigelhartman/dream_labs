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
        load_live_asr()
    except Exception:
        S["live_asr_error"] = traceback.format_exc()[-400:]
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


# ---------------------------------------------------------------- live wake-phrase ASR (Parakeet CTC)
# The lens streams ~0.5 s raw PCM chunks (s16le 16 kHz mono) to POST /transcribe with live_session=<id>.
# Idle: transcribe the last ~4 s when there is speech and look for "I dream / I imagine / imagine / I wish".
# Dream: transcribe everything since the wake window; ~1.3 s of silence after >= 2 content words ends it.
# Own lock: /patch holds _lock for ~30 s, live ASR must keep answering in ~50 ms meanwhile.
import re as _re
LIVE_MODEL = os.environ.get("LIVE_ASR_MODEL", "nvidia/parakeet-ctc-1.1b")
_live_lock = threading.Lock()
_live_sessions = {}
LIVE_SR = 16000
# wake phrases (Parakeet: lowercase, no punctuation, small mishearings like "dreamed", "off")
WAKE_RE = _re.compile(
    r"\b(?:"
    r"i\s*(?:have|had|m\s+having|am\s+having|ve\s+got)\s+(?:a\s+)?dreams?"
    r"|my\s+dream\s+(?:is|was|would\s+be)"
    r"|i\s*(?:am|m)?\s*(?:dream(?:s|ed|t|ing)?|imagin(?:e|ed|ing))"
    r"|i\s*(?:would|d)\s+love(?:\s+to\s+see)?"
    r"|imagine(?:\s+if)?|what\s+if|let\s+me\s+dream|i\s+wish|dream\s+(?:of|off|about)"
    r")\b(?:\s+(?:off|of|about|that|is|if|like|for)\b)?", _re.I)
LEAD_RE = _re.compile(r"^(?:(?:of|off|about|that|is|like|if|for|um+|uh+|so|and|to\s+see)\s+)+", _re.I)
# tutorial mode: only skip-type commands (the tutorial voice says "welcome to dream labs ... say i dream of ... now it is your turn")
SKIP_RE = _re.compile(r"\b(?:skip(?:s|ped|ping|it)?|skit|skiff|kip|escape|ski\s+it"
    r"|(?:stop|end|enough|no\s+more|close)\s+(?:the\s+|this\s+)?(?:intro|tutorial|introduction)"
    r"|lets\s+go|let\s+s\s+go|let\s+us\s+go|i\s*m\s+ready|i\s+am\s+ready|get\s+started)\b", _re.I)
# restart (any time): "restart" = tutorial again, dreams stay; "full restart" = also clears every dream
FULL_RESTART_RE = _re.compile(r"\b(?:(?:full|complete|total|hard|whole)\s+(?:re\s*start|reset)|(?:re\s*start|reset|clear|delete|remove)\s+(?:everything|all|it\s+all|all\s+(?:the\s+)?dreams|the\s+dreams)|from\s+scratch)\b", _re.I)
RESTART_RE = _re.compile(r"\b(?:(?:re\s*start|reset)(?!\s+(?:the\s+|some\s+)?(?:music|song))|start\s+over|(?:replay|repeat|show|play)\s+(?:the\s+)?(?:tutorial|intro|introduction)|(?:tutorial|intro)\s+again)\b", _re.I)


def _restart_cmd(text):
    t = _re.sub(r"[^a-z ]+", " ", text.lower().replace("'", "").replace("’", ""))
    t = _re.sub(r"\s+", " ", t).strip()
    if FULL_RESTART_RE.search(t):
        return "full_restart"
    if RESTART_RE.search(t):
        return "restart"
    return None


_tut_log_t = [0.0]


def _whisper_dream(x):
    """Re-decodes the whole dream utterance with Whisper large-v3-turbo (much better words than Parakeet CTC)."""
    if "asr" not in M or len(x) < LIVE_SR // 2:
        return None
    if not _lock.acquire(timeout=0.05):  # a /patch is running: keep the Parakeet text
        return None
    try:
        t = time.time()
        segs, _ = M["asr"].transcribe(x.astype(np.float32), language="en", beam_size=5, vad_filter=False,
                                      initial_prompt="I dream of a cozy garden with a fountain, a clean bathroom, a beach.")
        txt = " ".join(sg.text.strip() for sg in segs).strip()
        print("WHISPER", repr(txt), round(time.time() - t, 2), "s", flush=True)
        return txt
    except Exception as e:
        print("WHISPER failed", e, flush=True)
        return None
    finally:
        _lock.release()
SESSION_RE = _re.compile(r"^[A-Za-z0-9-]{8,48}$")
# music voice commands (idle + tutorial only; never inside a dream). Parakeet: lowercase, no punctuation.
_MU = r"(?:the\s+|some\s+|this\s+|that\s+|my\s+|background\s+)?(?:music|musics|musik|muzic|muzak|song|songs|soundtrack)"
MUSIC_OFF_RE = _re.compile(
    r"\b(?:" + _MU + r"\s+(?:off|of|stop|stopped|pause|paused|mute|muted|away|out)"
    r"|(?:turn|switch|shut|put|cut)\s+(?:off|of|out|down)\s+" + _MU + r"(?!\s+(?:down|lower|softer|quieter))"
    r"|(?:turn|switch|shut|cut)\s+" + _MU + r"\s+(?:off|of|out)"
    r"|(?:stop|stopped|pause|mute|kill|disable|end|cancel|silence|no|without)\s+" + _MU +
    r"|(?:no\s+more|enough)\s+" + _MU +
    r"|silence(?:\s+please)?$|^silence|quiet\s+please|be\s+quiet|shut\s+up"
    r")\b", _re.I)
MUSIC_ON_RE = _re.compile(
    r"\b(?:" + _MU + r"\s+(?:on|back|please|again|start|play)"
    r"|(?:turn|switch|put)\s+on\s+" + _MU + r"|(?:turn|switch|put)\s+" + _MU + r"\s+on"
    r"|(?:play|start|unmute|resume|enable|restart)\s+(?:the\s+|some\s+)?" + _MU +
    r"|(?:bring|give\s+me)\s+(?:back\s+)?" + _MU + r"(?:\s+back)?"
    r"|i\s+want\s+(?:some\s+)?music"
    r")\b", _re.I)
MUSIC_UP_RE = _re.compile(r"\b(?:(?:louder|more)\s+" + _MU + r"|" + _MU + r"\s+(?:louder|up|higher)|(?:turn|crank)\s+(?:up\s+" + _MU + r"|" + _MU + r"\s+up))\b", _re.I)
MUSIC_DOWN_RE = _re.compile(r"\b(?:(?:quieter|softer|less|lower)\s+" + _MU + r"|" + _MU + r"\s+(?:quieter|softer|lower|down)|(?:turn|bring)\s+(?:down\s+" + _MU + r"|" + _MU + r"\s+down))\b", _re.I)


def _music_cmd(text):
    t = _re.sub(r"[^a-z ]+", " ", text.lower().replace("'", "").replace("’", ""))
    t = _re.sub(r"\s+", " ", t).strip()
    if not t:
        return None
    # up/down first ("turn the music down" must not read as off), then on before off ("music on" vs "music of")
    if MUSIC_DOWN_RE.search(t):
        return "music_down"
    if MUSIC_UP_RE.search(t):
        return "music_up"
    if MUSIC_ON_RE.search(t):
        return "music_on"
    if MUSIC_OFF_RE.search(t):
        return "music_off"
    return None


def load_live_asr():
    t = time.time()
    from transformers import AutoProcessor, ParakeetForCTC
    M["live_proc"] = AutoProcessor.from_pretrained(LIVE_MODEL)
    M["live_asr"] = ParakeetForCTC.from_pretrained(LIVE_MODEL, dtype=torch.float16).to("cuda").eval()
    _live_asr(np.zeros(LIVE_SR, np.float32))  # warm-up (first call ~1 s)
    S["live_asr_loaded"] = True
    S["live_asr_model"] = LIVE_MODEL
    S["live_asr_load_s"] = round(time.time() - t, 1)


def _live_asr(x):
    if len(x) < LIVE_SR // 4:
        return ""
    p = M["live_proc"]
    inp = p(x, sampling_rate=LIVE_SR, return_tensors="pt").to("cuda", torch.float16)
    with torch.no_grad():
        out = M["live_asr"].generate(**inp)
    return p.batch_decode(out, skip_special_tokens=True)[0].strip()


def _after_wake(text):
    m = WAKE_RE.search(text)
    if not m:
        return None
    return LEAD_RE.sub("", text[m.end():].strip()).strip()


def live_chunk(sid, pcm, busy=False, reset=False, mode="normal"):
    t0 = time.time()
    now = t0
    for k in [k for k, v in _live_sessions.items() if now - v["t"] > 60]:
        _live_sessions.pop(k, None)
    if reset:
        _live_sessions.pop(sid, None)
    ss = _live_sessions.get(sid)
    if ss is None:
        ss = _live_sessions[sid] = {"buf": np.zeros(0, np.float32), "off": 0, "state": "idle", "start": 0,
                                    "wake_t": 0, "last_voice": -10 ** 9, "floor": 0.004, "partial": "", "t": now}
    ss["t"] = now
    x = np.frombuffer(pcm[: len(pcm) // 2 * 2], dtype="<i2").astype(np.float32) / 32768.0
    rms = float(np.sqrt(np.mean(x * x))) if len(x) else 0.0
    # adaptive energy VAD
    voice = rms > max(0.006, ss["floor"] * 3.0)
    if not voice:
        ss["floor"] = 0.9 * ss["floor"] + 0.1 * max(rms, 1e-4)
    ss["buf"] = np.concatenate([ss["buf"], x])
    end = ss["off"] + len(ss["buf"])  # absolute sample index of the buffer end
    if voice:
        ss["last_voice"] = end
    ev, text = None, ""

    def keep_from(a):
        cut = max(0, a - ss["off"])
        if cut:
            ss["buf"] = ss["buf"][cut:]
            ss["off"] += cut

    if busy:
        if ss["state"] == "dream":
            ev = "cancel"
        ss["state"], ss["partial"] = "idle", ""
        keep_from(end - LIVE_SR)
    elif mode == "tutorial":
        # never wake/dream; only listen for "skip" in the last ~3 s of voice
        ss["state"], ss["partial"] = "idle", ""
        keep_from(end - 4 * LIVE_SR)
        # no VAD gate in the intro: the tutorial voice/music skew the energy floor (12-11: "skip" never ran ASR)
        if True:
            win0 = max(ss["off"], end - 3 * LIVE_SR)
            hyp = _live_asr(ss["buf"][win0 - ss["off"]:])
            ss["partial"] = hyp
            if now - _tut_log_t[0] > 1.0:
                _tut_log_t[0] = now
                print("TUT heard", repr(hyp), "rms", round(rms, 4), "floor", round(ss["floor"], 4), "voice", voice, "samples", len(x), flush=True)
            rc = _restart_cmd(hyp)
            if rc:
                ev, text = rc, hyp
                keep_from(end)
                ss["partial"] = ""
            elif SKIP_RE.search(hyp.replace("'", "").replace("’", "")):
                ev, text = "skip", hyp
                keep_from(end)
                ss["partial"] = ""
            else:
                mc = _music_cmd(hyp)
                if mc:
                    ev, text = mc, hyp
                    keep_from(end)  # dedupe: the same words never fire twice
                    ss["partial"] = ""
    elif ss["state"] == "idle":
        keep_from(end - 6 * LIVE_SR)
        if end - ss["last_voice"] < 4 * LIVE_SR:
            win0 = max(ss["off"], end - 4 * LIVE_SR)
            hyp = _live_asr(ss["buf"][win0 - ss["off"]:])
            rest = _after_wake(hyp)
            rc = _restart_cmd(hyp) if rest is None else None
            if rc:
                ev, text = rc, hyp
                keep_from(end)
            elif rest is not None:
                ss.update(state="dream", start=win0, wake_t=now, partial=rest)
                ev = "wake"
            else:
                mc = _music_cmd(hyp)
                if mc:
                    ev, text = mc, hyp
                    keep_from(end)  # dedupe: clear the window so the same words never fire twice
    else:
        a0 = max(ss["start"], end - 25 * LIVE_SR)
        hyp = _live_asr(ss["buf"][a0 - ss["off"]:])
        rest = _after_wake(hyp)
        if rest is None:  # wake phrase fell out of the window (very long dream)
            rest = hyp
        ss["partial"] = rest
        words = len(rest.split())
        silence = (end - ss["last_voice"]) / LIVE_SR
        if (words >= 2 and silence >= 1.3) or end - ss["start"] >= 25 * LIVE_SR:
            ev, text = "dream", rest
            wt = _whisper_dream(ss["buf"][a0 - ss["off"]:])
            if wt:
                wl = _re.sub(r"[^a-z0-9 ]+", " ", wt.lower().replace("'", ""))
                wl = _re.sub(r"\s+", " ", wl).strip()
                wr = _after_wake(wl)
                if wr is None:
                    wr = wl
                if len(wr.split()) >= 2:
                    print("DREAM parakeet", repr(rest), "-> whisper", repr(wr), flush=True)
                    text = wr
            ss["state"], ss["partial"] = "idle", ""
            keep_from(end)
        elif words == 0 and now - ss["wake_t"] > 7:
            ev = "cancel"
            ss["state"], ss["partial"] = "idle", ""
            keep_from(end)
    return {"state": ss["state"], "partial": ss["partial"], "event": ev, "text": text, "rms": round(rms, 4),
            "ms": int((time.time() - t0) * 1000)}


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
OPENROUTER_IMAGE_SIZE = os.environ.get("OPENROUTER_IMAGE_SIZE", "1K")
OPENROUTER_LLM_MODEL = os.environ.get("OPENROUTER_LLM_MODEL", "google/gemini-2.5-flash")

# ---- Bright-for-glasses prompting (SPECS display is additive: black = transparent, dark = faint)
BRIGHT_SUFFIX = (" Photorealistic, natural true-to-life colors and materials, matching the photo's perspective and lighting; "
                 ""
                 "Change only what was asked; keep everything else in the image exactly the same, same camera viewpoint and framing.")
_DARK_RULES = [  # (regex, replacement) applied case-insensitively, in order
    (r"\b(pitch[- ])?dark(ness|ened)?\b", "brightly lit"),
    (r"\b(spooky|creepy|scary|horror|haunted|sinister|menacing)\b", "whimsical-mysterious (pastel, glowing, not scary)"),
    (r"\b(gloomy|grim|bleak|shadowy|murky|moody|noir)\b", "airy, luminous"),
    (r"\bmidnight\b|\bnight[- ]?time\b|\bat night\b|\bnight\b", "glowing golden-hour"),
    (r"\bblack\b", "white"),
    (r"\bunlit\b|\bpoorly lit\b|\bdim(ly lit)?\b", "brightly lit"),
]


def brighten_prompt(prompt: str) -> str:
    p = re.sub(r"^\s*at (a|an|the|some)\b", r"Add \1", prompt, flags=re.IGNORECASE)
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


EDIT_MODELS_OK = {"google/gemini-2.5-flash-image", "google/gemini-3.1-flash-image",
                  "google/gemini-nano-banana-2.1", "google/gemini-nano-banana-3"}


def edit_openrouter(img: Image.Image, prompt: str, model: str = ""):
    """Gemini image edit through OpenRouter (code path ready; needs OPENROUTER_API_KEY in the env)."""
    import requests
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=92)
    data_url = "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()
    r = requests.post(OPENROUTER_URL, timeout=180, headers={"Authorization": f"Bearer {_openrouter_key()}"}, json={
        "model": model if model in EDIT_MODELS_OK else OPENROUTER_EDIT_MODEL, "modalities": ["image", "text"],
        "image_config": {"image_size": OPENROUTER_IMAGE_SIZE, "aspect_ratio": min(
            ["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9"],
            key=lambda a: abs(np.log(img.size[0] / img.size[1]) - np.log(int(a.split(":")[0]) / int(a.split(":")[1]))))},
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


def align_to_input(img, ed):
    """Edit models (Gemini especially) return a slightly different aspect/crop. Warp the edit back onto the
    input's exact geometry (ORB + RANSAC homography) so the change mask, SHARP depth and the lens placement
    all agree with reality. Falls back to a plain resize to the input aspect."""
    W = ed.size[0]; H = int(round(W * img.size[1] / img.size[0]))
    try:
        import sys
        if "/app/_deps" not in sys.path: sys.path.append("/app/_deps")
        import cv2
        A = np.asarray(img.convert("RGB").resize((W, H), Image.BICUBIC))
        B = np.asarray(ed.convert("RGB"))
        ga = cv2.cvtColor(A, cv2.COLOR_RGB2GRAY); gb = cv2.cvtColor(B, cv2.COLOR_RGB2GRAY)
        orb = cv2.ORB_create(4000)
        ka, da = orb.detectAndCompute(ga, None); kb, db = orb.detectAndCompute(gb, None)
        m = cv2.BFMatcher(cv2.NORM_HAMMING, crossCheck=True).match(db, da)
        if len(m) >= 40:
            pb = np.float32([kb[x.queryIdx].pt for x in m]); pa = np.float32([ka[x.trainIdx].pt for x in m])
            Hm, inl = cv2.findHomography(pb, pa, cv2.RANSAC, 3.0)
            if Hm is not None and inl.sum() >= 30:
                out = cv2.warpPerspective(B, Hm, (W, H), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
                return Image.fromarray(out), int(inl.sum())
    except Exception as e:
        print("align_to_input failed:", e, flush=True)
    return ed.convert("RGB").resize((W, H), Image.BICUBIC), 0


def edit_any(img, prompt, seed=0, steps=EDIT_STEPS, provider="qwen", bright=True, model=""):
    """Returns (edited image, effective prompt). provider: qwen | openrouter | none."""
    eff = brighten_prompt(prompt) if bright else prompt
    if provider == "none" or not prompt.strip():
        return img, None
    if provider == "auto":
        provider = "openrouter" if os.environ.get("OPENROUTER_API_KEY") else "qwen"
        if provider == "openrouter":
            try:
                return edit_openrouter(img, eff, model), eff
            except Exception as e:  # cloud hiccup -> local model
                print("openrouter edit failed, falling back to qwen:", str(e)[:200], flush=True)
                provider = "qwen"
    if provider == "openrouter":
        return edit_openrouter(img, eff, model), eff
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


def change_mask(inp, ed, thr=0.12, blur=4):
    """Pixels where the edit changed the photo. Edits often re-grade the whole image (white balance/exposure),
    so first match the edit's global colour to the input (per-channel median gain), then threshold the RGB
    distance, clean up, fill holes and keep only large regions. Unchanged reality stays real."""
    from PIL import ImageFilter
    from scipy.ndimage import binary_fill_holes, binary_opening, binary_closing, label
    a = inp.convert("RGB").resize(ed.size, Image.BICUBIC).filter(ImageFilter.GaussianBlur(blur))
    b = ed.convert("RGB").filter(ImageFilter.GaussianBlur(blur))
    A = np.asarray(a, np.float32) / 255; B = np.asarray(b, np.float32) / 255
    g = np.median(A.reshape(-1, 3), 0) / np.maximum(np.median(B.reshape(-1, 3), 0), 1e-3)
    B = np.clip(B * g, 0, 1)
    m = np.sqrt(((A - B) ** 2).sum(2)) / np.sqrt(3) > thr
    m = binary_opening(m, np.ones((5, 5)))
    m = binary_closing(m, np.ones((25, 25)))
    m = binary_fill_holes(m)
    lab, n = label(m)
    if n:
        sizes = np.bincount(lab.ravel()); sizes[0] = 0
        big = np.nonzero(sizes >= 0.002 * m.size)[0]
        m = np.isin(lab, big)
        # no holes from the viewer: fill each region to its convex hull (concave gaps, thin parts)
        try:
            import sys
            if "/app/_deps" not in sys.path: sys.path.append("/app/_deps")
            import cv2
            hull = np.zeros(m.shape, np.uint8)
            for k in big:
                pts = np.argwhere(lab == k)[:, ::-1].astype(np.int32)
                cv2.fillConvexPoly(hull, cv2.convexHull(pts), 1)
            m = m | hull.astype(bool)
        except Exception as e:
            print("convex fill skipped:", e, flush=True)
    # be generous: grow the region so object edges/thin parts are not cut (more visible effect)
    from scipy.ndimage import binary_dilation
    r = max(3, int(0.012 * max(m.shape)))
    m = binary_dilation(m, np.ones((2 * r + 1, 2 * r + 1), bool))
    return m


def soft_mask(m, frac=0.045):
    """1 inside the change mask, fading linearly to 0 over frac*max(dim) outside: the dream blends into reality."""
    from scipy.ndimage import distance_transform_edt
    R = max(4.0, frac * max(m.shape))
    dist = distance_transform_edt(~m)
    return np.clip(1.0 - dist / R, 0.0, 1.0).astype(np.float32)


def mask_keep(xyz, mask, intr):
    """opencv-frame splat centres -> pixel -> keep if inside the change mask."""
    z = np.maximum(xyz[:, 2], 1e-3)
    u = np.round(intr["fx"] * xyz[:, 0] / z + intr["cx"]).astype(np.int64)
    v = np.round(intr["fy"] * xyz[:, 1] / z + intr["cy"]).astype(np.int64)
    h, w = mask.shape
    ok = (u >= 0) & (u < w) & (v >= 0) & (v < h)
    keep = np.zeros(len(xyz), bool)
    keep[ok] = mask[v[ok], u[ok]] > 0.02
    return keep


def mask_weight(xyz, mask, intr):
    z = np.maximum(xyz[:, 2], 1e-3)
    u = np.round(intr["fx"] * xyz[:, 0] / z + intr["cx"]).astype(np.int64)
    v = np.round(intr["fy"] * xyz[:, 1] / z + intr["cy"]).astype(np.int64)
    h, w = mask.shape
    ok = (u >= 0) & (u < w) & (v >= 0) & (v < h)
    wt = np.zeros(len(xyz), np.float32)
    wt[ok] = mask[v[ok], u[ok]]
    return wt


IMP_URL = os.environ.get("IMP_URL", "http://wp-imp:8190/importance")
# SPECS cost model (on-device bench 12-11, 6 points, ~3 % fit): ms = 21.9 + 1.86 * overdraw + 78.7 * Msplats
COST_BASE_MS, COST_OD_MS, COST_SPLAT_MS = 21.9, 1.86, 78.7e-6
# 12-11 morning (device): close dreams (bed 1-2 m) lagged at the budget, far ones were fine -> price splats as if the
# viewer stepped WALK_IN_M closer (footprint ~1/z^2), enlarge kept splats a little, fill walking holes (sidecar).
WALK_IN_M = 0.3
GROW = 1.05
HOLE_LAMBDA = 2.0


def splat_cost_ms(xyz, log_scale, opacity_logit, intr):
    """Per-splat device frame-time cost: screen footprint share (renderer cutoff alpha 1/255) + fixed per-splat cost."""
    W, H, F = intr["width"], intr["height"], intr["fx"]
    z = np.abs(xyz[:, 2]).astype(np.float64).clip(0.05)
    z = np.maximum(z - WALK_IN_M, 0.6 * z)  # cost as seen after stepping closer: close dreams get fewer splats
    s = np.sort(np.exp(log_scale.astype(np.float64)), 1)
    a = 1 / (1 + np.exp(-opacity_logit.astype(np.float64)))
    k2 = np.clip(2 * np.log(np.maximum(255 * a, 1.0001)), 0, 9)
    area = np.pi * k2 * (F / z) ** 2 * s[:, 2] * s[:, 1]
    inview = (np.abs(xyz[:, 0] / z * F) < W) & (np.abs(xyz[:, 1] / z * F) < H)
    return COST_OD_MS * area * inview / (W * H) + COST_SPLAT_MS


def splat_importance(d, idx, intr, fill=None):
    """Blend weight of every splat from 5 viewpoints around the capture pose (gsplat sidecar). None if unavailable."""
    import urllib.request
    buf = io.BytesIO()
    np.savez(buf, xyz=d["xyz"][idx].astype(np.float32), rot=d["rot"][idx].astype(np.float32),
             ls=d["scale"][idx].astype(np.float32), op=d["opacity"][idx].astype(np.float32),
             K=np.array([intr["width"], intr["height"], intr["fx"], intr["fy"], intr["cx"], intr["cy"]], np.float32),
             **(fill or {}))
    try:
        req = urllib.request.Request(IMP_URL, data=buf.getvalue(), method="POST",
                                     headers={"Content-Type": "application/octet-stream"})
        with urllib.request.urlopen(req, timeout=30) as r:
            imp = np.frombuffer(r.read(), dtype=np.float32)
        return imp if len(imp) == len(idx) else None
    except Exception as e:
        print("importance sidecar failed:", e, flush=True)
        return None


BOOST_K = 2.2  # opacity boost a' = 1 - (1 - a)^k after selection: closes see-through holes


def budget_select(d, idx, intr, budget_ms, max_splats=0, pixel_mask=None):
    """Most image contribution per device millisecond first, until the predicted frame time hits budget_ms.
    Cost uses the FINAL opacity (after boost and soft-edge mask weight), so the prediction matches the file.
    Without the importance sidecar a proxy (final alpha x footprint) runs the same greedy loop.
    Returns (selected idx, stats) or (None, reason)."""
    budget_ms = max(float(budget_ms), COST_BASE_MS + 8.0)
    a = 1 / (1 + np.exp(-d["opacity"][idx].astype(np.float64)))
    a_fin = 1 - (1 - a) ** BOOST_K
    wt = None
    if pixel_mask is not None and pixel_mask.dtype != bool:
        wt = np.clip(mask_weight(d["xyz"][idx], pixel_mask, intr), 0.0, 1.0).astype(np.float64)
        a_fin = a_fin * np.clip(wt, 0.02, 1.0)
    a_fin = np.clip(a_fin, 1e-4, 0.999)
    ls_fin = d["scale"][idx] + np.float32(np.log(GROW))
    op_fin = np.log(a_fin / (1 - a_fin))
    c = splat_cost_ms(d["xyz"][idx], ls_fin, op_fin, intr)
    fill = {"opf": op_fin.astype(np.float32), "lsf": ls_fin.astype(np.float32), "cost": c.astype(np.float32),
            "wt": (np.ones(len(idx)) if wt is None else wt).astype(np.float32),
            "budget": np.array([budget_ms, COST_BASE_MS, HOLE_LAMBDA], np.float32)}
    imp = splat_importance(d, idx, intr, fill)
    proxy = imp is None
    if proxy:
        area = (c - COST_SPLAT_MS) / COST_OD_MS * intr["width"] * intr["height"]
        imp = a_fin * np.sqrt(np.minimum(area, 400.0))  # sqrt: offline PSNR 23.0 vs 16.7 linear (garden, 65 ms)
    else:
        imp = imp.astype(np.float64)
    if wt is not None:
        imp = imp * wt
        imp[wt < 0.05] = 0  # faint soft-edge splats: full cost, almost no picture
    order = np.argsort(-(imp / c))
    order = order[imp[order] > 0]  # never seen from any viewpoint: drop
    if not len(order):
        return None, "nothing visible"
    cum = COST_BASE_MS + np.cumsum(c[order])
    n = int(np.searchsorted(cum, budget_ms))
    if max_splats:
        n = min(n, max_splats)
    n = max(n, 1)
    sel = np.sort(idx[order[:n]])
    return sel, {"budget_ms": budget_ms, "pred_ms": round(float(cum[n - 1]), 1), "importance": "proxy" if proxy else "gsplat"}


def optimize(d, max_splats=150_000, max_depth_m=6.0, min_opacity=0.05, min_scale_m=1e-4, max_scale_m=0.5,
             min_luminance=0.0, brightness=1.0, gamma=1.0, pixel_mask=None, intr=None, perf_budget_ms=0.0):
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
    n_lum = int(keep.sum())
    if pixel_mask is not None and intr is not None:
        keep &= mask_keep(d["xyz"], pixel_mask, intr)
    idx = np.nonzero(keep)[0]
    stats = {"input": n0, "after_depth_opacity_scale_filter": n_geo,
             "dark_pruned": n_geo - n_lum, "after_dark_prune": n_lum, "after_change_mask": int(len(idx))}
    budget_done = False
    if perf_budget_ms and perf_budget_ms > 0 and intr is not None and len(idx):
        # 12-11 night: cost-aware selection (replaces grid thinning + growth, which exploded overdraw to 130-200x)
        t_b = time.time()
        sel, info = budget_select(d, idx, intr, float(perf_budget_ms), max_splats, pixel_mask)
        if sel is not None and len(sel):
            idx = sel
            budget_done = True
            d = dict(d)
            a_sel = np.clip(1 - (1 - 1 / (1 + np.exp(-d["opacity"][idx].astype(np.float64)))) ** BOOST_K, 1e-4, 0.999)
            d["opacity"] = d["opacity"].copy()
            d["opacity"][idx] = np.log(a_sel / (1 - a_sel)).astype(np.float32)  # opacity boost: closes see-through holes
            d["scale"] = d["scale"].copy()
            d["scale"][idx] += np.float32(np.log(GROW))  # small growth, already priced in budget_select
            stats.update(info)
            stats["budget_s"] = round(time.time() - t_b, 2)
        else:
            stats["budget_fallback"] = info
    if budget_done:
        pass
    elif max_splats and len(idx) > max_splats and intr is not None:
        # even coverage: one splat per pixel cell (highest opacity), grow kept splats to close the gaps
        xyz = d["xyz"][idx]; z = np.maximum(xyz[:, 2], 1e-3)
        u = intr["fx"] * xyz[:, 0] / z + intr["cx"]; v = intr["fy"] * xyz[:, 1] / z + intr["cy"]
        cell = max(1.0, float(np.sqrt(len(idx) / max_splats)) * 1.15)
        for _ in range(6):
            key = np.floor(u / cell).astype(np.int64) * 100003 + np.floor(v / cell).astype(np.int64)
            order = np.lexsort((-alpha[idx], key))
            k_sorted = key[order]
            first = np.ones(len(order), bool); first[1:] = k_sorted[1:] != k_sorted[:-1]
            sel = order[first]
            if len(sel) <= max_splats: break
            cell *= 1.04
        idx = np.sort(idx[sel])
        stats["grid_cell_px"] = round(cell, 2)
        grow = float(np.log(max(1.0, cell * 0.85)))
        d = dict(d); d["scale"] = d["scale"].copy(); d["scale"][idx] += grow
    elif max_splats and len(idx) > max_splats:
        # importance = opacity x scale volume (the requested heuristic); volume^(2/3) ~ projected area,
        # which keeps large background splats from crowding out fine foreground detail.
        vol = np.exp(d["scale"][idx].sum(1))
        imp = alpha[idx] * np.power(vol, 2.0 / 3.0)
        top = np.argpartition(-imp, max_splats - 1)[:max_splats]
        idx = np.sort(idx[top])
    stats["output"] = int(len(idx))
    out = {k: v[idx] for k, v in d.items()}
    if pixel_mask is not None and intr is not None and pixel_mask.dtype != bool and len(idx):
        # soft edge: fade opacity towards the border of the (grown) mask
        wt = np.clip(mask_weight(out["xyz"], pixel_mask, intr), 0.02, 1.0)
        a = 1 / (1 + np.exp(-out["opacity"])) * wt
        a = np.clip(a, 1e-4, 1 - 1e-4)
        out["opacity"] = np.log(a / (1 - a)).astype(np.float32)
    if brightness != 1.0 or gamma != 1.0:  # optional lift: rgb' = clip(brightness * rgb^(1/gamma))
        rgb = np.clip(brightness * np.power(dc_to_rgb(out["f_dc"]), 1.0 / gamma), 0, 1)
        out["f_dc"] = ((rgb - 0.5) / SH_C0).astype(np.float32)
    if pixel_mask is not None and len(idx):
        # additive display: dark = see-through. Auto-expose the patch so its median luminance is ~0.5
        # (uniform gain keeps hue/realism; only lifts, never darkens).
        rgb = dc_to_rgb(out["f_dc"]); lum = rgb @ np.array([0.2126, 0.7152, 0.0722], np.float32)
        gain = float(np.clip(0.5 / max(float(np.median(lum)), 1e-3), 1.0, 2.8))
        if gain > 1.02:
            rgb = np.clip(rgb * gain, 0, 1)
            out["f_dc"] = ((rgb - 0.5) / SH_C0).astype(np.float32)
        stats["auto_gain"] = round(gain, 2)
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
                         opts.get("brightness", 1.0), opts.get("gamma", 1.0),
                         opts.get("pixel_mask"), opts.get("intr"), opts.get("perf_budget_ms", 0.0))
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


def _ambient_bg(job, prompt, seconds):
    import soundfile as sf
    try:
        t = time.time()
        with _lock:
            amb = generate_ambient(job + "-bg", prompt, seconds)
        src = OUT / f"{job}-bg_ambient.wav"
        x, sr = sf.read(src, dtype="float32")
        if x.ndim > 1:
            x = x.mean(1)
        tmp = OUT / f"{job}_ambient.tmp.wav"
        sf.write(tmp, x, sr, subtype="PCM_16", format="WAV")
        os.replace(tmp, OUT / f"{job}_ambient.wav")
        for ext in ("wav", "ogg"):
            try:
                (OUT / f"{job}-bg_ambient.{ext}").unlink()
            except Exception:
                pass
        print("AMBIENT-BG", job, round(time.time() - t, 1), "s", amb["audio_prompt"][:80], flush=True)
    except Exception as e:
        print("AMBIENT-BG failed", job, e, flush=True)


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
               steps: int = Form(EDIT_STEPS), bright: bool = Form(True), edit_provider: str = Form("auto")):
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
def transcribe(audio: UploadFile = File(...), language: str = Form(""), live_session: str = Form(""),
               busy: str = Form(""), reset: str = Form(""), mode: str = Form("normal")):
    """Speech-to-text (faster-whisper large-v3-turbo). Accepts wav/webm/m4a/mp3/ogg/aiff (decoded with PyAV).
    With live_session: audio is a raw s16le 16 kHz mono chunk for the live wake-phrase ASR (Parakeet)."""
    data = audio.file.read()
    if live_session:
        if not SESSION_RE.match(live_session):
            raise HTTPException(400, "bad live_session")
        if "live_asr" not in M:
            raise HTTPException(503, "live ASR not loaded")
        with _live_lock:
            r = live_chunk(live_session, data, busy == "1", reset == "1", "tutorial" if mode == "tutorial" else "normal")
        if r["event"]:
            print("LIVE", live_session[:8], r["event"], repr(r["text"] or r["partial"]), r["ms"], "ms", flush=True)
        return r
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
          steps: int = Form(EDIT_STEPS), bright: bool = Form(True), edit_provider: str = Form("auto"),
          min_luminance: float = Form(0.012), brightness: float = Form(1.0), gamma: float = Form(1.0),
          ambient: bool = Form(False), ambient_seconds: float = Form(15.0), ambient_bg: bool = Form(False),
          only_changed: bool = Form(True), change_threshold: float = Form(0.12), job_id: str = Form(""),
          perf_budget_ms: float = Form(0.0), edit_model: str = Form("")):
    """photo + prompt (or spoken audio) -> [bright] edit -> SHARP -> optimise [-> ambient loop]. Empty prompt skips the edit."""
    if not S["sharp_loaded"]:
        raise HTTPException(503, "SHARP still loading")
    import re as _re
    job = job_id if _re.fullmatch(r"[A-Za-z0-9-]{8,48}", job_id or "") else time.strftime("%Y%m%d-%H%M%S") + "-" + uuid.uuid4().hex[:6]
    img, f = read_image(image.file.read())
    f = focal_px if focal_px > 0 else f
    img.save(OUT / f"{job}_input.jpg", quality=92)
    timings = {}
    t_all = time.time()
    asr = None
    amb = None
    with _lock:
        torch.cuda.reset_peak_memory_stats()
        ab = audio.file.read() if audio is not None else b""
        if len(ab) > 2000:  # spoken prompt: server Whisper (language forced, e.g. en) wins over the device transcript
            try:
                asr = transcribe_bytes(ab, language)
                asr["device_prompt"] = prompt
                timings["transcribe"] = asr["seconds"]
                if len(asr["text"].strip()) >= 3:
                    prompt = asr["text"].strip()
            except Exception as e:
                print("server ASR failed, keeping device prompt:", e, flush=True)
        if len(prompt.strip()) < 3:
            # neither the device nor Whisper understood anything: never dream a random edit
            raise HTTPException(422, "no speech understood")
        t = time.time()
        ed, eff = edit_any(img, prompt, seed, steps, edit_provider, bright, edit_model)
        if eff is not None:
            timings["edit"] = round(time.time() - t, 2)
            f = f * ed.size[0] / img.size[0]  # keep the same field of view after the edit's resize
            t2 = time.time(); ed, inl = align_to_input(img, ed)
            timings["align"] = round(time.time() - t2, 2); timings["align_inliers"] = inl
        ed.save(OUT / f"{job}_edited.png")
        # early preview for the lens (polled while SHARP runs): write to a temp name, then rename atomically
        try:
            _w = min(1024, ed.size[0]); _tmp = OUT / f"{job}_edited.tmp.jpg"
            ed.convert("RGB").resize((_w, int(round(_w * ed.size[1] / ed.size[0]))), Image.BICUBIC).save(_tmp, "JPEG", quality=85)
            os.replace(_tmp, OUT / f"{job}_edited.jpg")
        except Exception as e:
            print("early edited jpg failed:", e, flush=True)
        pm = None
        if only_changed and eff is not None:
            t = time.time()
            pm = change_mask(img, ed, change_threshold)
            pm_soft = soft_mask(pm)
            timings["change_mask"] = round(time.time() - t, 2)
        t = time.time()
        crop = None
        if pm is not None and 0.02 < pm.mean() < 0.6:
            # SHARP emits a fixed number of splats per image: crop to the changed region (incl. soft edge) so the object gets them all.
            ys, xs = np.nonzero(pm_soft > 0.02); W, H = ed.size
            bw, bh = xs.max() - xs.min(), ys.max() - ys.min()
            mx, my = int(0.04 * bw) + 8, int(0.04 * bh) + 8
            x0, x1 = max(0, xs.min() - mx), min(W, xs.max() + mx + 1)
            y0, y1 = max(0, ys.min() - my), min(H, ys.max() + my + 1)
            if (x1 - x0) * (y1 - y0) < 0.7 * W * H:
                crop = (int(x0), int(y0), int(x1), int(y1))
        if crop:
            d = sharp_arrays(ed.crop(crop), f)
            # SHARP assumes a centred principal point: shift back into the full-image camera (x += z*ox/f)
            ox = (crop[0] + crop[2]) / 2 - ed.size[0] / 2; oy = (crop[1] + crop[3]) / 2 - ed.size[1] / 2
            d["xyz"][:, 0] += d["xyz"][:, 2] * (ox / f); d["xyz"][:, 1] += d["xyz"][:, 2] * (oy / f)
            timings["crop"] = list(crop)
        else:
            d = sharp_arrays(ed, f)
        timings["sharp"] = round(time.time() - t, 2)
        if ambient and prompt.strip():
            amb = generate_ambient(job, prompt, ambient_seconds)
            timings["ambient"] = amb["seconds"]
        peak = round(torch.cuda.max_memory_allocated() / 2**30, 2)
    opts = splat_opts(max_splats, max_depth_m, min_opacity, frame, normals,
                      min_luminance=min_luminance, brightness=brightness, gamma=gamma)
    changed_frac = None
    opts["intr"] = intrinsics(ed, f)
    opts["perf_budget_ms"] = max(0.0, min(400.0, perf_budget_ms))
    if pm is not None:
        changed_frac = round(float(pm.mean()), 3)
        if changed_frac > 0.02:  # nothing changed -> fall back to the full splat
            opts["pixel_mask"] = pm_soft
            Image.fromarray((pm * 255).astype(np.uint8)).save(OUT / f"{job}_mask.png")
    res = splat_outputs(job, d, opts, timings)
    res["changed_fraction"] = changed_frac
    # Lens FX: small JPEG of the edit + a GRID x GRID depth grid (median z in m of the kept region, 0 = empty)
    try:
        t = time.time()
        ed.convert("RGB").resize((min(1024, ed.size[0]), int(round(min(1024, ed.size[0]) * ed.size[1] / ed.size[0]))), Image.BICUBIC).save(OUT / f"{job}_edited.jpg", quality=85)
        res["edited_jpg_url"] = f"/files/{job}_edited.jpg"
        GRID = 50
        I = intrinsics(ed, f); W, H = ed.size
        xyz = d["xyz"]; z = xyz[:, 2]
        ok = (z > 0.05) & np.isfinite(xyz).all(1)
        if max_depth_m and max_depth_m > 0: ok &= z <= max_depth_m
        u = I["fx"] * xyz[:, 0] / np.maximum(z, 1e-3) + I["cx"]; v = I["fy"] * xyz[:, 1] / np.maximum(z, 1e-3) + I["cy"]
        ok &= (u >= 0) & (u < W) & (v >= 0) & (v < H)
        if opts.get("pixel_mask") is not None:
            pmk = opts["pixel_mask"]; ok[ok] = 0.3 < pmk[(v[ok] * pmk.shape[0] / H).astype(int).clip(0, pmk.shape[0] - 1), (u[ok] * pmk.shape[1] / W).astype(int).clip(0, pmk.shape[1] - 1)]
        gi = (u[ok] * GRID / W).astype(int).clip(0, GRID - 1); gj = (v[ok] * GRID / H).astype(int).clip(0, GRID - 1)
        cell = gj * GRID + gi; zz = z[ok]
        grid = np.zeros(GRID * GRID, np.float32)
        if len(cell):
            order = np.argsort(cell); cs = cell[order]; zs = zz[order]
            starts = np.r_[0, np.nonzero(np.diff(cs))[0] + 1]; ends = np.r_[starts[1:], len(cs)]
            for a, b in zip(starts, ends):
                if b - a >= 3: grid[cs[a]] = float(np.median(zs[a:b]))
        res["depth_grid"] = {"n": GRID, "z": [round(float(x), 3) for x in grid]}
        timings["fx_grid"] = round(time.time() - t, 2)
    except Exception as e:
        print("fx grid failed:", e, flush=True)
    timings["total"] = round(time.time() - t_all, 2)
    info = {"id": job, "prompt": prompt, "effective_prompt": eff, "edit_provider": edit_provider, "bright": bright,
            "transcription": asr, "input_image_url": f"/files/{job}_input.jpg",
            "edited_image_url": f"/files/{job}_edited.png", **res,
            "ambient_url": amb["ambient_url"] if amb else None, "ambient": amb, "timings_s": timings,
            "intrinsics": intrinsics(ed, f), "frame": frame, "coordinates": COORDS, "torch_peak_vram_gb": peak}
    if ambient_bg and not amb and (prompt or "").strip():
        # after the response: loopable mono wav at /files/{job}_ambient.wav (404 until ready, ~6-10 s)
        info["ambient_wav_url"] = f"/files/{job}_ambient.wav"
        info["ambient_pending"] = True
        threading.Thread(target=_ambient_bg, args=(job, prompt, min(12.0, ambient_seconds)), daemon=True).start()
    (OUT / f"{job}.json").write_text(json.dumps(info, indent=1))
    S["jobs"] += 1
    S["last"] = {k: info[k] for k in ("id", "splat_count", "timings_s")}
    print("PATCH", S["last"], flush=True)
    return JSONResponse(info)
