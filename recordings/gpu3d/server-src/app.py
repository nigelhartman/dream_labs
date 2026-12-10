"""
SPECS 3D-gen service: text/image -> textured, decimated GLB.
Pipeline: SDXL-Turbo (text->image) -> rembg -> Hunyuan3D-2mini-Turbo (shape)
          -> cleanup + decimation -> Hunyuan3D-Paint-v2-0-Turbo (texture, 1024px) -> GLB
Runs inside the specs-3dgen docker container, bound to 127.0.0.1:8188 (host).
"""
import io
import os
import threading
import time
import traceback
import uuid

import torch
import trimesh
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from PIL import Image
from pydantic import BaseModel

from hy3dgen.rembg import BackgroundRemover
from hy3dgen.shapegen import (DegenerateFaceRemover, FaceReducer, FloaterRemover,
                              Hunyuan3DDiTFlowMatchingPipeline)
from hy3dgen.texgen import Hunyuan3DPaintPipeline
from hy3dgen.texgen.differentiable_renderer.mesh_render import MeshRender

OUT_DIR = os.environ.get("OUT_DIR", "/outputs")
os.makedirs(OUT_DIR, exist_ok=True)
DEFAULT_FACES = int(os.environ.get("DEFAULT_FACES", "10000"))
TEXTURE_SIZE = int(os.environ.get("TEXTURE_SIZE", "1024"))
ENABLE_TEX = os.environ.get("ENABLE_TEX", "1") == "1"

PROMPT_SUFFIX = (", single object, centered, full object in view, isolated on a plain white background, "
                 "3D render, game asset, soft studio lighting, high detail")
NEG = "multiple objects, text, watermark, cropped, cut off, busy background, shadow, floor, scene"

_lock = threading.Lock()
_state = {"loaded": False, "jobs": 0, "last_timings": None, "load_seconds": None}
M = {}


def load_models():
    t0 = time.time()
    from diffusers import AutoPipelineForText2Image
    M["t2i"] = AutoPipelineForText2Image.from_pretrained(
        "stabilityai/sdxl-turbo", torch_dtype=torch.float16, variant="fp16").to("cpu")
    M["rembg"] = BackgroundRemover()
    shape = Hunyuan3DDiTFlowMatchingPipeline.from_pretrained(
        "tencent/Hunyuan3D-2mini", subfolder="hunyuan3d-dit-v2-mini-turbo",
        use_safetensors=True, device="cuda")
    shape.enable_flashvdm(mc_algo="mc")
    M["shape"] = shape
    if ENABLE_TEX:
        tex = Hunyuan3DPaintPipeline.from_pretrained("tencent/Hunyuan3D-2", subfolder="hunyuan3d-paint-v2-0-turbo")
        tex.config.texture_size = TEXTURE_SIZE
        tex.render = MeshRender(default_resolution=tex.config.render_size, texture_size=TEXTURE_SIZE)
        if os.environ.get("LOW_VRAM", "1") == "1":
            tex.enable_model_cpu_offload()  # keeps ~8 GB of paint weights in RAM between jobs
        M["tex"] = tex
    _state["loaded"] = True
    _state["load_seconds"] = round(time.time() - t0, 1)


def fast_reduce(mesh, faces):
    try:
        import fast_simplification
    except ImportError:
        return FaceReducer()(mesh, max_facenum=faces)
    n = len(mesh.faces)
    if n <= faces:
        return mesh
    v, f = fast_simplification.simplify(mesh.vertices.astype("float32"), mesh.faces.astype("int64"),
                                        target_reduction=1.0 - faces / n)
    return trimesh.Trimesh(v, f, process=True)


def text_to_image(prompt, seed, object_style=True, size=512):
    pipe = M["t2i"]
    pipe.to("cuda")
    try:
        g = torch.Generator("cuda").manual_seed(seed)
        img = pipe(prompt=prompt + (PROMPT_SUFFIX if object_style else ""),
                   negative_prompt=NEG if object_style else None, num_inference_steps=2,
                   guidance_scale=0.0, width=size, height=size, generator=g).images[0]
    finally:
        pipe.to("cpu")
        torch.cuda.empty_cache()
    return img


def image_to_glb(image: Image.Image, faces: int, texture: bool, seed: int, job_id: str, timings: dict,
                 octree_resolution: int = 256, steps: int = 5):
    t = time.time()
    image = image.convert("RGBA")
    # Remove background unless the image already has real transparency
    alpha = image.getchannel("A")
    if alpha.getextrema()[0] == 255:
        image = M["rembg"](image.convert("RGB"))
    image.save(os.path.join(OUT_DIR, f"{job_id}_input.png"))
    timings["rembg"] = round(time.time() - t, 2)

    t = time.time()
    with torch.inference_mode():
        mesh = M["shape"](image=image, num_inference_steps=steps, octree_resolution=octree_resolution,
                          num_chunks=20000, guidance_scale=5.0, mc_algo="mc",
                          generator=torch.Generator("cuda").manual_seed(seed), output_type="trimesh")[0]
    timings["shape"] = round(time.time() - t, 2)
    torch.cuda.empty_cache()

    t = time.time()
    mesh = fast_reduce(mesh, faces)            # fast quadric decimation of the ~0.5M-face marching-cubes mesh
    mesh = FloaterRemover()(mesh)              # then cheap cleanup on the small mesh
    mesh = DegenerateFaceRemover()(mesh)
    if len(mesh.faces) > faces:
        mesh = FaceReducer()(mesh, max_facenum=faces)
    timings["decimate"] = round(time.time() - t, 2)

    if texture and "tex" in M:
        t = time.time()
        with torch.inference_mode():
            mesh = M["tex"](mesh, image)
        timings["texture"] = round(time.time() - t, 2)
        torch.cuda.empty_cache()

    path = os.path.join(OUT_DIR, f"{job_id}.glb")
    mesh.export(path)
    return path, mesh


def run_job(image=None, prompt=None, faces=DEFAULT_FACES, texture=True, seed=1234):
    job_id = time.strftime("%Y%m%d-%H%M%S") + "-" + uuid.uuid4().hex[:6]
    timings = {}
    t_all = time.time()
    with _lock:
        torch.cuda.reset_peak_memory_stats()
        if image is None:
            t = time.time()
            image = text_to_image(prompt, seed)
            timings["text2image"] = round(time.time() - t, 2)
            image.save(os.path.join(OUT_DIR, f"{job_id}_t2i.png"))
        path, mesh = image_to_glb(image, faces, texture, seed, job_id, timings)
        timings["total"] = round(time.time() - t_all, 2)
        peak = round(torch.cuda.max_memory_allocated() / 2**30, 2)
    n_faces = int(len(mesh.faces)) if hasattr(mesh, "faces") else -1
    info = {"job_id": job_id, "prompt": prompt, "faces": n_faces, "timings_s": timings,
            "torch_peak_vram_gb": peak, "bytes": os.path.getsize(path)}
    _state["jobs"] += 1
    _state["last_timings"] = info
    print("JOB", info, flush=True)
    return path, info


def glb_response(path, info):
    headers = {"X-Job-Id": info["job_id"], "X-Faces": str(info["faces"]),
               "X-Total-Seconds": str(info["timings_s"]["total"])}
    return FileResponse(path, media_type="model/gltf-binary", filename=os.path.basename(path), headers=headers)


app = FastAPI(title="SPECS 3D-gen (Hunyuan3D-2mini-Turbo + Paint-Turbo + SDXL-Turbo)")

# Optional shared-secret auth for when the service is put behind a public tunnel/proxy.
# Set API_TOKEN in the environment (NOT in a file); clients send header "X-API-Key: <token>" or ?key=<token>.
API_TOKEN = os.environ.get("API_TOKEN", "")


@app.middleware("http")
async def _auth(request, call_next):
    if API_TOKEN and request.url.path != "/health":
        if request.headers.get("x-api-key") != API_TOKEN and request.query_params.get("key") != API_TOKEN:
            return JSONResponse({"detail": "missing/invalid API key"}, status_code=401)
    return await call_next(request)


@app.on_event("startup")
def _startup():
    threading.Thread(target=_load_safe, daemon=True).start()


def _load_safe():
    try:
        load_models()
    except Exception:
        traceback.print_exc()
        _state["load_error"] = traceback.format_exc()


class TextReq(BaseModel):
    prompt: str
    faces: int = DEFAULT_FACES
    texture: bool = True
    seed: int = 1234


@app.get("/health")
def health():
    free, total = torch.cuda.mem_get_info()
    return {"ok": _state["loaded"], "busy": _lock.locked(), **_state,
            "texture_enabled": "tex" in M, "gpu_free_gb": round(free / 2**30, 2), "gpu_total_gb": round(total / 2**30, 2)}


def _check():
    if not _state["loaded"]:
        raise HTTPException(503, "models still loading, see GET /health")


@app.post("/text-to-3d")
def text_to_3d(req: TextReq):
    _check()
    path, info = run_job(prompt=req.prompt, faces=max(500, req.faces), texture=req.texture, seed=req.seed)
    return glb_response(path, info)


class T2IReq(BaseModel):
    prompt: str
    object_style: bool = True   # False = plain prompt (e.g. a photo-like scene for /image-to-splat)
    seed: int = 1234
    size: int = 512


@app.post("/text-to-image")
def text_to_image_ep(req: T2IReq):
    from fastapi.responses import Response
    _check()
    with _lock:
        img = text_to_image(req.prompt, req.seed, req.object_style, max(256, min(1024, req.size)))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return Response(buf.getvalue(), media_type="image/png")


@app.post("/image-to-3d")
def image_to_3d(image: UploadFile = File(...), faces: int = Form(DEFAULT_FACES),
                texture: bool = Form(True), seed: int = Form(1234)):
    _check()
    img = Image.open(io.BytesIO(image.file.read()))
    path, info = run_job(image=img, faces=max(500, faces), texture=texture, seed=seed)
    return glb_response(path, info)


@app.get("/result/{job_id}")
def result(job_id: str):
    job_id = os.path.basename(job_id)
    path = os.path.join(OUT_DIR, f"{job_id}.glb")
    if not os.path.exists(path):
        raise HTTPException(404, "unknown job id")
    return FileResponse(path, media_type="model/gltf-binary", filename=f"{job_id}.glb")


@app.get("/jobs")
def jobs():
    files = sorted(f for f in os.listdir(OUT_DIR) if f.endswith(".glb"))
    return JSONResponse({"jobs": [f[:-4] for f in files][-50:], "last": _state["last_timings"]})


# ---- Proxy to the WorldPatch service (container "specs-worldpatch", alias "specs-sharp", on docker network specs-net)
# so a single tunnel to :8188 reaches everything. Bodies are forwarded verbatim.
SHARP_URL = os.environ.get("SHARP_URL", "http://specs-sharp:8189")
from fastapi import Request
from fastapi.responses import Response as _Resp
from starlette.concurrency import run_in_threadpool

_KEEP = ("content-type", "content-disposition", "x-job-id", "x-splats", "x-edit-seconds")


async def _forward(request: Request, path: str, method="POST"):
    import requests
    body = await request.body()
    hdr = {"content-type": request.headers.get("content-type", "application/octet-stream")}
    try:
        r = await run_in_threadpool(requests.request, method, f"{SHARP_URL}{path}", data=body if method == "POST" else None,
                                    headers=hdr if method == "POST" else None, timeout=900)
    except requests.RequestException as e:
        raise HTTPException(502, f"worldpatch service unreachable ({e}); start it with worldpatch/start_worldpatch.sh")
    return _Resp(r.content, status_code=r.status_code, headers={k: v for k, v in r.headers.items() if k.lower() in _KEEP})


@app.post("/image-to-splat")
async def image_to_splat(request: Request):
    return await _forward(request, "/image-to-splat")


@app.post("/patch")
async def patch(request: Request):
    return await _forward(request, "/patch")


@app.post("/edit-image")
async def edit_image_qwen(request: Request):
    return await _forward(request, "/edit-image")


@app.get("/files/{name}")
async def files(name: str, request: Request):
    return await _forward(request, f"/files/{os.path.basename(name)}", method="GET")


@app.post("/transcribe")
async def transcribe(request: Request):
    return await _forward(request, "/transcribe")


@app.post("/ambient")
async def ambient(request: Request):
    return await _forward(request, "/ambient")


@app.post("/scene-plan")
async def scene_plan(request: Request):
    return await _forward(request, "/scene-plan")


@app.get("/worldpatch/health")
async def wp_health(request: Request):
    return await _forward(request, "/health", method="GET")


# ---- Instruction-based image edit: InstructPix2Pix (SD1.5-based, non-gated, ~2.5 GB fp16) ----
# Lazy-loaded on first call, kept in CPU RAM and moved to the GPU only while editing.
@app.post("/edit-image-fast")
def edit_image(image: UploadFile = File(...), prompt: str = Form(...), steps: int = Form(20),
               image_guidance: float = Form(1.5), guidance: float = Form(7.0), seed: int = Form(1234)):
    from fastapi.responses import Response
    img = Image.open(io.BytesIO(image.file.read())).convert("RGB")
    w, h = img.size
    s = 768 / max(w, h)
    img = img.resize((max(64, int(w * s) // 8 * 8), max(64, int(h * s) // 8 * 8)))
    with _lock:
        if "p2p" not in M:
            from diffusers import StableDiffusionInstructPix2PixPipeline
            M["p2p"] = StableDiffusionInstructPix2PixPipeline.from_pretrained(
                "timbrooks/instruct-pix2pix", torch_dtype=torch.float16, safety_checker=None)
        pipe = M["p2p"].to("cuda")
        try:
            out = pipe(prompt, image=img, num_inference_steps=max(1, min(50, steps)),
                       image_guidance_scale=image_guidance, guidance_scale=guidance,
                       generator=torch.Generator("cuda").manual_seed(seed)).images[0]
        finally:
            pipe.to("cpu")
            torch.cuda.empty_cache()
    buf = io.BytesIO()
    out.save(buf, format="PNG")
    return Response(buf.getvalue(), media_type="image/png")


# ---- Scene agent: LLM plan (WorldPatch /scene-plan) + low-poly creature GLBs from this service, cached by mesh_prompt
class SceneAgentReq(BaseModel):
    prompt: str
    generate_meshes: bool = True
    faces: int = 3000
    texture: bool = True
    llm_provider: str = "local"   # local | openrouter


@app.post("/scene-agent")
def scene_agent(req: SceneAgentReq):
    import hashlib
    import shutil
    import requests
    _check()
    t0 = time.time()
    try:
        r = requests.post(f"{SHARP_URL}/scene-plan", data={"prompt": req.prompt, "llm_provider": req.llm_provider},
                          timeout=600)
    except requests.RequestException as e:
        raise HTTPException(502, f"worldpatch service unreachable ({e})")
    if r.status_code != 200:
        raise HTTPException(r.status_code, r.text[:500])
    plan = r.json()
    timings = {"plan": round(time.time() - t0, 2), "meshes": {}}
    faces = max(500, min(20000, req.faces))
    for c in plan["creatures"]:
        key = "creature-" + hashlib.sha1(f"{c['mesh_prompt']}|{faces}|{req.texture}".encode()).hexdigest()[:12]
        path = os.path.join(OUT_DIR, f"{key}.glb")
        c["glb_url"] = f"/result/{key}" if req.generate_meshes or os.path.exists(path) else None
        c["cached"] = os.path.exists(path)
        if req.generate_meshes and not c["cached"]:
            t = time.time()
            for seed in (1234, 7, 42):  # an empty/failed shape (e.g. rembg removed everything) -> retry another seed
                try:
                    src, info = run_job(prompt=c["mesh_prompt"] + ", one single creature/object only", faces=faces, texture=req.texture, seed=seed)
                    shutil.copyfile(src, path)
                    c["faces"] = info["faces"]
                    c.pop("error", None)
                    break
                except Exception as e:
                    torch.cuda.empty_cache()
                    c["error"] = f"{type(e).__name__}: {e}"[:200]
            if not os.path.exists(path):
                c["glb_url"] = None
            timings["meshes"][c["name"]] = round(time.time() - t, 2)
        if os.path.exists(path):
            c["glb_bytes"] = os.path.getsize(path)
    timings["total"] = round(time.time() - t0, 2)
    plan["timings_s"] = timings
    plan["behaviors"] = {
        "flutter_wander": "random 3D wander inside radius around the anchor, sinusoidal vertical flutter, face velocity",
        "swim_school": "boids-like school: follow a slow circle of `radius`, small per-member offsets, face velocity",
        "orbit": "circle the anchor at `radius`, height in height_range, constant angular speed = speed/radius",
        "hover_bob": "hold position near anchor, bob up/down (amplitude ~0.1 m), slow yaw",
        "drift_float": "slow drift with noise + gentle sink/rise, respawn at top when below height_range[0]",
        "hop": "ground-bound (y=height_range[0]) parabolic hops of ~0.3 m toward random targets inside radius"}
    return plan
