# HOWTO: GPU 3D generation, image edit, splats and speech on our GPU server

2026-12-10 · server `ssh gpu` (root@<gpu-host, see ~/.ssh/config>, RTX PRO 4000 Blackwell 24 GB, sm_120, driver 595 / CUDA 13.2)
Everything runs in Docker and lives in `/root/experiments/specs-3dgen/` on the server. It is bound to **127.0.0.1 only**.
You reach it through an SSH tunnel. Local copies of all server sources: `recordings/gpu3d/server-src/`.

## TL;DR

```bash
# 1. Tunnel (Mac). One port is enough: :8188 proxies all WorldPatch endpoints too
ssh -N -L 8188:127.0.0.1:8188 -L 8189:127.0.0.1:8189 gpu
# 2. Health
curl localhost:8188/health ; curl localhost:8188/worldpatch/health
# 3. Text -> textured GLB (~18-23 s warm)
curl -o apple.glb -X POST localhost:8188/text-to-3d -H 'Content-Type: application/json' -d '{"prompt":"a green apple"}'
# 4. Photo + prompt -> edited photo -> optimised splat (~17 s warm)
curl -X POST localhost:8188/patch -F image=@room.jpg -F "prompt=turn this wall into a jungle" -F max_splats=150000
```

| Service | Port (127.0.0.1) | tmux session | Container | Start | Stop |
|---|---|---|---|---|---|
| 3D gen + text→image + proxy | 8188 | `specs3d` | `specs-3dgen` | `/root/experiments/specs-3dgen/start.sh` | `/root/experiments/specs-3dgen/stop.sh` |
| WorldPatch (edit + SHARP + ASR) | 8189 | `worldpatch` | `specs-worldpatch` (network alias `specs-sharp`) | `/root/experiments/specs-3dgen/worldpatch/start_worldpatch.sh` | `docker rm -f specs-worldpatch; tmux kill-session -t worldpatch` |

Logs: `tail -f /root/experiments/specs-3dgen/service.log` and `.../worldpatch/service.log`, or `tmux attach -t specs3d` (detach with Ctrl-b d).
Model load takes ~40 s (3D) and ~25 s (WorldPatch) after a start. Watch `/health` until `"ok":true` (and `"edit_loaded":true`).
Both containers use `--rm`. **They don't come back after a server reboot.** Run the two start scripts again.
(`sharp/start_sharp.sh` is the obsolete SHARP-only service and is replaced by WorldPatch. Don't start both: same port.)

## What's installed (server)

| Path | What |
|---|---|
| `Dockerfile`, image `specs-3dgen:latest` (30 GB) | CUDA 12.8.1 devel + Ubuntu 22.04 + Python 3.10 + torch 2.7.1 cu128. Hunyuan3D-2 (git clone in `Hunyuan3D-2/`) with `custom_rasterizer` + `differentiable_renderer` built for sm_120 |
| `app/app.py` | FastAPI: `/text-to-3d`, `/image-to-3d`, `/text-to-image`, `/scene-agent`, `/edit-image-fast` (InstructPix2Pix), `/result/{id}`, `/jobs`, `/health` + proxies `/patch`, `/edit-image`, `/image-to-splat`, `/transcribe`, `/files/*`, `/worldpatch/health` |
| `worldpatch/Dockerfile`, image `specs-worldpatch:latest` | built FROM `specs-sharp` (Python 3.13, torch 2.8 cu128, apple/ml-sharp in `sharp/ml-sharp/`) + diffusers **0.36.0** (pinned, 0.39 breaks nunchaku) + nunchaku 1.3.0dev (cu12.8/torch2.8 wheel) + faster-whisper + TangoFlux (`--no-deps`, torchaudio 2.8, datasets<4, hub<1.0) |
| `kcurl.sh` | `curl` against :8188 with the API key read from the running container's env (`./kcurl.sh -X POST 127.0.0.1:8188/…`). Never prints or stores it |
| `worldpatch/app/worldpatch_app.py` | FastAPI: `/edit-image`, `/image-to-splat`, `/patch`, `/transcribe`, `/ambient`, `/scene-plan`, `/files/{name}`, `/health` (:8188 proxies all of them, with the API key) |
| `hf_cache/` (~60 GB) | HF models: tencent/Hunyuan3D-2mini (dit-v2-mini-turbo + vae), tencent/Hunyuan3D-2 (paint-v2-0-turbo + delight), stabilityai/sdxl-turbo (fp16), timbrooks/instruct-pix2pix, Qwen/Qwen-Image-Edit-2509 (no transformer), nunchaku-ai/nunchaku-qwen-image-edit-2509 (fp4 r32 lightning 4-step), faster-whisper large-v3-turbo |
| `sharp/torch_cache/sharp_2572gikvuh.pt` | SHARP checkpoint (2.8 GB, from Apple's CDN) |
| `outputs/`, `worldpatch/outputs/` | every generated file (GLB, t2i PNG, edited PNG, PLY/SPZ, JSON). **Not cleaned automatically.** |

All models are non-gated. No tokens or secrets are stored. FLUX.1 Kontext [dev] is **gated** (`gated: auto` on HF), so we skipped it.
Disk: only **~18 GB free** on `/` (other projects' images are big). Delete `outputs/` from time to time if you generate a lot.

---

## 3D generation (text/image → GLB)

Pipeline: SDXL-Turbo (2 steps, 512², prompt + suffix ", single object, centered, … plain white background, 3D render, game asset")
→ rembg (u2net) → **Hunyuan3D-2mini-Turbo** shape (5 steps, octree 256, FlashVDM) → fast quadric decimation to `faces`
→ floater/degenerate cleanup → **Hunyuan3D-Paint-v2-0-Turbo** texture (UV via xatlas, **1024² texture**) → GLB.

```bash
# text -> GLB (sync; headers X-Job-Id, X-Faces, X-Total-Seconds)
curl -o hat.glb -X POST localhost:8188/text-to-3d -H 'Content-Type: application/json' \
  -d '{"prompt":"a black bowler hat", "faces":10000, "texture":true, "seed":1234}'
# image -> GLB (background is removed automatically unless the PNG already has alpha)
curl -o thing.glb -X POST localhost:8188/image-to-3d -F image=@thing.png -F faces=5000
# just the image (object_style=false = plain prompt, e.g. a photo-like scene)
curl -o img.png -X POST localhost:8188/text-to-image -H 'Content-Type: application/json' -d '{"prompt":"…","object_style":true}'
# fetch a GLB again / list jobs
curl -o x.glb localhost:8188/result/<job_id> ; curl localhost:8188/jobs
```

- `faces` default 10 000 (min 500). `texture:false` gives a shape-only GLB, ~5 s faster.
- Requests are **serialised** (one GPU job at a time). Parallel requests wait.
- Results: `recordings/gpu3d/green_apple.glb` (9 996 faces, 1.04 MB), `black_bowler_hat.glb` (9 996 faces, 0.85 MB), Blender previews `*_preview.png`, input images `*_t2i.png`. Both validated in Blender: 1 mesh, 1024² texture.
- **Quality:** clean, watertight-looking game props with plausible colours (apple + stalk, hat with band). Back sides are guessed. Fine detail and text get lost at 10k faces. Single objects only. Scenes come out badly.

### Lens Studio import
1. Drag the `.glb` into the Asset Browser (or copy it into `<project>/Assets/`). LS creates a mesh + material + texture. Drag the mesh into the scene.
2. **Scale:** the meshes are normalised to a ~2-unit cube (±1), and LS units are cm, so the asset shows up as **2 cm**. Scale it to ×10–×25 (20–50 cm).
3. Hunyuan bakes lighting partly into the texture. If it looks too dark on SPECS, use an unlit/flat material or raise the emissive. Remember: black = invisible on SPECS.
4. 10k tris + 1 × 1024² texture per prop is a sane budget. Use `faces: 3000–5000` for things that appear many times.

---

## Edit (instruction-based image edit)

Main model: **Qwen-Image-Edit-2509**, nunchaku SVDQuant **FP4** (Blackwell-native), rank 32, **Lightning 4-step** distilled
(`nunchaku-ai/nunchaku-qwen-image-edit-2509/lightning-251115/svdq-fp4_r32-…-4steps-251115.safetensors`). Apache-2.0, not gated.
VRAM strategy: the transformer streams blocks from CPU RAM (`EDIT_BLOCKS_ON_GPU=1`, ~0.65 GB resident). The 7B Qwen2.5-VL text encoder
is offloaded sequentially. So the edit model costs almost no idle VRAM and can sit next to the 3D service.
(`EDIT_BLOCKS_ON_GPU=30` was not faster and starved SHARP: cuSOLVER init failed. Keep 1.)

```bash
curl -o edited.png -X POST localhost:8188/edit-image -F image=@photo.jpg -F "prompt=make this room cyberpunk with neon lights" [-F seed=0 -F steps=4]
curl -o edited_fast.png -X POST localhost:8188/edit-image-fast -F image=@photo.jpg -F "prompt=…"   # InstructPix2Pix fallback
```
Output is ~1 MP (1024² for square input) and keeps the aspect ratio. Prompts can be in German/French too (Qwen understands them).

## Splats (SHARP)

Apple **ml-sharp** (single image → 3D Gaussians, metric scale, one forward pass at 1536²) always outputs **1 179 648 Gaussians**.
That's 66 MB as a raw PLY, far too big for glasses, so `/image-to-splat` and `/patch` optimise by default.

```bash
# JSON with urls + stats (default); fmt=ply / fmt=spz return the file directly
curl -X POST localhost:8188/image-to-splat -F image=@photo.jpg -F max_splats=150000 [-F focal_px=1450 -F max_depth_m=6 -F frame=opencv|opengl -F normals=true]
curl -o s.spz -X POST localhost:8188/image-to-splat -F image=@photo.jpg -F fmt=spz
curl -X POST localhost:8188/image-to-splat -F image=@photo.jpg -F optimize=false     # raw 1.18 M splats
curl -o s.ply localhost:8188/files/<id>.ply
```

### Splat optimisation
In this order (`worldpatch_app.py: optimize()`):
1. drop `z ≤ 0.05 m` and **`z > max_depth_m`** (default **6 m**: removes sky/far background. For streets use 15–25 m. `0` = off)
2. drop **opacity < `min_opacity`** (default 0.05)
3. drop tiny (`max scale < 0.1 mm`) and **huge** (`max scale > 0.5 m`) Gaussians
4. **cap to `max_splats`** (default 150 000) by importance = opacity × volume^(2/3) (≈ opacity × projected area. Plain volume favours big blurry background splats)
5. SH degree 0 only (SHARP only predicts DC colour anyway), then write:
   - **PLY**: standard 3DGS binary little-endian, `x y z nx ny nz f_dc_0..2 opacity scale_0..2 rot_0..3` (normals = 0, `normals=false` drops them). opacity = logit, scale = ln(σ), rot = (w,x,y,z) normalised, f_dc = SH-DC of **sRGB**. 68 B/splat (56 without normals).
   - **SPZ v2** (gzip, SH0, 12 fractional bits), a numpy port of `Pico_OpenDream/backend/server/ply-to-spz.js`. Checked against the Node original: 230 of 2.85 M bytes differ (±1 rounding).

## /patch API (WorldPatch pipeline)

`POST /patch` (multipart) → edit → SHARP → optimise → JSON. Fields: `image` (required), `prompt` **or** `audio` (spoken prompt,
transcribed with Whisper. `prompt` wins if both are given), `max_splats`=150000, `focal_px` (0 = EXIF 35 mm-equiv. focal or 30 mm default),
`max_depth_m`=6, `min_opacity`=0.05, `frame`=`opencv`|`opengl`, `normals`=true, `seed`=0, `steps`=4, `language` (ASR hint). An empty prompt skips the edit.
New (round 2): `bright`=true (see **Bright**), `edit_provider`=`qwen`|`openrouter`|`none`, `min_luminance`=0.1, `brightness`=1, `gamma`=1
(see **Dark-splat pruning**), `ambient`=false, `ambient_seconds`=15 (see **Ambient**). The response also contains `effective_prompt`, `ambient_url`, `ambient`.

```bash
curl -X POST localhost:8188/patch -F image=@capture.jpg -F "prompt=flood the street with water like Venice" -F max_depth_m=20 -F focal_px=<fx of the capture>
curl -X POST localhost:8188/patch -F image=@capture.jpg -F audio=@prompt.m4a          # spoken prompt
```
Response (example `recordings/worldpatch/patch_room_jungle.json`):
```json
{"id":"20261210-003500-88f80c","prompt":"turn this wall into a jungle","transcription":null,
 "input_image_url":"/files/<id>_input.jpg","edited_image_url":"/files/<id>_edited.png",
 "ply_url":"/files/<id>.ply","spz_url":"/files/<id>.spz","ply_bytes":10200416,"spz_bytes":1800848,
 "splat_count":150000,"prune_stats":{"input":1179648,"after_depth_opacity_scale_filter":1088394,"output":150000},
 "bounds_m":{"min":[-3.31,-3.16,2.46],"max":[3.91,2.95,6.0]},
 "timings_s":{"edit":11.93,"sharp":4.43,"optimize_and_write":0.24,"total":16.87},
 "intrinsics":{"width":1024,"height":1024,"fx":1004.11,"fy":1004.11,"cx":512,"cy":512},
 "frame":"opencv","coordinates":{…see below…},"torch_peak_vram_gb":7.54}
```
Fetch files via `GET /files/<name>` (same port). `POST /transcribe` (`audio`=wav/webm/m4a/mp3/ogg, optional `language`) →
`{"text","language","language_probability","audio_seconds","seconds"}`.

## Coordinate conventions

- **Frame (`frame=opencv`, default, = SHARP native):** camera frame of the photo, **+x right, +y down, +z forward** (into the scene).
  The camera centre is the origin. The scene sits roughly at (0, 0, +z), with z ≈ 2–6 m indoors.
- **Units: metres**, metric scale estimated from one image. Scale depends on the focal length: SHARP uses `disparity_factor = f_px / width`.
  **Pass the real capture focal length in pixels (`focal_px`)** for correct scale. Otherwise EXIF `FocalLengthIn35mmFilm` is used, else 30 mm-equivalent
  (f_px = 30 × diag_px / 43.27). After the edit, `focal_px` is rescaled to the edited image width automatically. `intrinsics` in the response are the values used.
- **`frame=opengl`** (y up, camera looks down −z, like Lens Studio): p' = (x, −y, −z). Quaternion (w,x,y,z) → (−x, w, −z, y) (180° about x). Already applied to PLY+SPZ.
- **Lens Studio:** LS is right-handed, y-up, −z forward, **cm**. With `frame=opengl`: make the splat a child of a SceneObject whose world transform =
  the **capture camera pose** (camera world transform at the shutter moment), local scale ×100 (m → cm). Then splat pixels line up with the real
  view from the capture pose. Alignment quality depends on the depth estimate (±10–20 % scale is typical for monocular) and on the edit keeping the geometry (see benchmarks).
- Colour: f_dc is SH-DC of sRGB values (SHARP converts its linear output on export), so standard 3DGS renderers show the right colours.

## How the glasses can reach the service tomorrow (nothing is exposed tonight)

The glasses can't use an SSH tunnel. Options, best first:
1. **Laptop relay on the venue Wi-Fi:** on the Mac, `ssh -N -g -L 0.0.0.0:8188:127.0.0.1:8188 gpu`, then the Lens calls `http://<mac-LAN-IP>:8188/patch`.
   Nothing on the server is public. Downsides: plain HTTP needs the Experimental API (unpublishable), and the guest Wi-Fi may isolate clients (test early). Phone-hotspot fallback.
2. **Cloudflare quick tunnel + token:** on the server, `API_TOKEN=<random> /root/experiments/specs-3dgen/start.sh`
   (token only in the environment, never in a file. The middleware checks `X-API-Key` / `?key=`), then
   `docker run --rm --network host cloudflare/cloudflared tunnel --url http://127.0.0.1:8188` gives `https://<random>.trycloudflare.com`.
   HTTPS is what Specs `InternetModule` wants. The URL changes on every restart, there's no SLA, and uploads are limited to ~100 MB (fine).
3. **Caddy reverse proxy with HTTPS + token** on a real domain (the server already has a `caddy:2-alpine` image). That opens a public port, so only with the owner's OK.

Whatever you choose: always set `API_TOKEN`. Without a token, anyone with the URL can use the GPU. And `/files/` would serve everyone's captures.


## Bright (prompting for an additive display)

SPECS can't draw black: black = transparent, dark = faint. So `/edit-image` and `/patch` default to **`bright=true`**.
The server rewrites the prompt (`worldpatch_app.py: brighten_prompt`) before the edit:
- dark words are rewritten: `dark/darkness` → "brightly lit". `spooky/creepy/scary/horror/haunted` → "whimsical-mysterious (pastel, glowing, not scary)".
  `gloomy/shadowy/moody/noir` → "airy, luminous". `night/at night/midnight` → "glowing golden-hour". `black` → "white". `dim/unlit` → "brightly lit".
- `cyberpunk` → "bright daytime cyberpunk (white and pastel walls, sunlit)". `neon (lights)` → "pastel neon accents on light surfaces". We added this
  because the plain suffix was *not* enough here: "neon" pulls Qwen into night scenes. The first A/B run even came out darker with bright=true.
- then this is appended: *"Style for an additive AR display: bright high-key lighting, luminous, light and saturated colors, glowing elements, no dark areas,
  no black, no night, daylight ambience. Keep the original room/street geometry, camera viewpoint and framing unchanged."*
- The prompt that was actually used is returned (`effective_prompt` in /patch, header `X-Effective-Prompt` in /edit-image). `bright=false` disables all of this.
Bonus: the "keep geometry/framing" sentence visibly reduced re-framing (the sci-fi corridor keeps the sofa, plant and window in place).

## Dark-splat pruning

In `optimize()`, **after** the depth/opacity/scale filters and **before** the importance cap:
drop Gaussians whose DC colour luminance (Rec.709 on the sRGB DC colour, 0..1) is `< min_luminance` (**default 0.1** for `/patch` and `/image-to-splat`. `0` = off).
Optional colour lift on the survivors: `rgb' = clip(brightness · rgb^(1/gamma))` (`brightness`=1, `gamma`=1 by default. E.g. `gamma=1.3` lifts the shadows).
Stats are returned in `prune_stats` (`dark_pruned`, `after_dark_prune`).
Because the cap runs after pruning, a 150 k budget is spent on visible splats. In the jungle room this made the 150 k result look *better*
(the foliage detail shows instead of dark filler, see `recordings/worldpatch/darkprune/jungle_darkprune_compare.png`, rendered on black like the display).

## Ambient (loopable background sound)

`POST /ambient` (multipart: `prompt` = scene/edit prompt, or `audio_prompt` = a literal text-to-audio prompt, `duration`=15 (5–28), `steps`=25, `seed`)
→ `{"ambient_url": "/files/<id>_ambient.ogg", "ambient_wav_url": …wav, "audio_prompt", "loop_seconds", "seconds", …}`.
- Model: **TangoFlux** (`declare-lab/TangoFlux`, 515 M + flan-t5-large, 44.1 kHz stereo, not gated. Stability AI *community* licence for the VAE weights: fine for a hackathon).
  It's kept in CPU RAM and moved to the GPU per call (~3 GB peak).
- Loop: we generate duration + 1.5 s and crossfade the last 1.5 s into the start (equal-power), then normalise to −1 dBFS. Measured seam jump ≈ the typical
  sample-to-sample step (0.0–2.0×), so no click.
- Audio prompt: a template from the scene prompt ("Ambient background soundscape of <scene>: continuous natural environmental sounds, steady, immersive, no music, no speech …").
  The scene agent also returns an LLM-written `ambient_prompt` that you can pass as `audio_prompt` (more specific: "lush jungle sounds, rustling leaves, chirping birds, distant waterfall").
  The `image` field is accepted but **not used yet**: no captioner is installed. MMAudio could condition on the image, but it's CC-BY-NC and wasn't tried.
- `/patch` with **`ambient=true`** (+ `ambient_seconds`) adds `ambient_url` to the response (+5–6 s). It uses the *original* prompt, so "spooky" audio stays spooky even when the image is brightened.
- Lens Studio: import the `.ogg`/`.wav` as an Audio asset → AudioComponent with loops = −1 (`play(-1)`). Download it at runtime via `RemoteMediaModule` / `InternetModule` (`?key=` auth).

## Scene agent (animated creatures)

`POST /scene-agent` (:8188, JSON) `{"prompt": "turn this wall into a jungle", "generate_meshes": true, "faces": 3000, "texture": true, "llm_provider": "local"}` →
```json
{"creatures":[{"name":"parrot","count":2,"mesh_prompt":"a small colorful parrot, … low poly game asset","behavior":"flutter_wander",
  "behavior_llm":"flutter_wander","speed":0.8,"height_range":[1.5,2.0],"radius":0.5,"color":"#FFA07A","scale":0.2,
  "glb_url":"/result/creature-7aabeda1c919","cached":false,"faces":2968,"glb_bytes":1100232}, …],
 "ambient_prompt":"…","llm_provider":"local","llm_model":"Qwen/Qwen2.5-3B-Instruct","llm_seconds":11.7,"attempts":1,
 "timings_s":{"plan":11.7,"meshes":{"monkey":24.6,"parrot":15.4,"frog":14.8},"total":66.5},
 "behaviors":{"flutter_wander":"…how to animate…", …}}
```
- The LLM is **Qwen2.5-3B-Instruct** (bf16, not gated, in CPU RAM, moved to the GPU per call, ~6 GB peak) with a strict schema prompt + one example. The server **validates**
  it: 1–3 creatures, count 1–12, speed 0.05–2 m/s, height 0–3 m, radius 0.2–5 m, scale 0.03–1 m, `#RRGGBB`, behaviour from the fixed list. Up to 3 retries on bad JSON.
- Fixed behaviours: `flutter_wander`, `swim_school`, `orbit`, `hover_bob`, `drift_float`, `hop` (meaning: see `behaviors` in the response). The 3B model sometimes picks
  odd pairs ("monkey → swim_school", "canal → flutter_wander"), so a **keyword sanity map** overrides obvious mismatches (fish/duck/swan/mermaid → swim_school,
  bird/butterfly → flutter_wander, frog/rabbit/monkey → hop, bubble/leaf/lantern/lily → drift_float, drone/orb/firefly → hover_bob, planet/fairy → orbit).
  `behavior_llm` keeps what the LLM said.
- Meshes: each `mesh_prompt` (+ ", one single creature/object only") goes through the normal text→3D pipeline at `faces` (default 3000) and is **cached**
  as `outputs/creature-<sha1(mesh_prompt|faces|texture)>.glb`. Repeated prompts cost only the LLM call. Fetch with `GET /result/creature-…` (key needed).
- Positions/units: metres, relative to the patch anchor (camera pose). `height_range` is above the floor, `radius` is the wander/orbit radius. Spawn `count` instances.

### Pluggable providers (OpenRouter ready, untested)
- `edit_provider`: `qwen` (default, local) | `openrouter` (Gemini image edit, model `OPENROUTER_EDIT_MODEL`, default `google/gemini-2.5-flash-image`) | `none` (skip the edit).
  It works on `/edit-image` and `/patch`.
- `llm_provider`: `local` (Qwen2.5-3B) | `openrouter` (`OPENROUTER_LLM_MODEL`, default `google/gemini-2.5-flash`, `response_format=json_object`). It works on `/scene-agent` and `/scene-plan`.
- The key comes **only from the environment**: `export OPENROUTER_API_KEY=… ; /root/experiments/specs-3dgen/worldpatch/start_worldpatch.sh`
  (it's passed to tmux/docker via env, never written to a file). Without the key, openrouter requests return HTTP 400 "OPENROUTER_API_KEY is not set".
  Neither OpenRouter path has run yet: no key was available tonight. Check the response parsing (`message.images[0].image_url.url`) tomorrow.

---

## Benchmarks (2026-12-10, RTX PRO 4000 Blackwell 24 GB, with qemu holding 1.6 GB)

Timings are server-side unless marked "rt" (round-trip via SSH tunnel from Brussels).

### Image → 3D (Hunyuan3D-2mini-Turbo + Paint-Turbo, 10k faces, 1024² tex)
| Case | t2i | rembg | shape | decimate | texture | total | VRAM peak |
|---|---|---|---|---|---|---|---|
| first job after start ("green apple") | 4.4 | 1.7 | 2.1 | 0.5 | 12.5 | **21.5 s** (rt 22.8) | 11.4 GB |
| warm ("black bowler hat") | 1.9 | 0.35 | 1.9 | 0.5 | 12.0 | **16.8 s** (rt 17.8) | 11.6 GB |
| image-to-3d, 3k faces | – | | | | | **14.9 s** (rt 16.2) | |
| first job after ~10 min idle with WorldPatch loaded | 19.4 | 0.7 | 2.5 | 0.7 | 36.6 | **60 s** (RAM swapped out) | |

Idle VRAM ~4.4–5.7 GB (shape model resident. Paint + SDXL offloaded to CPU RAM). Start-up load 36–51 s. GLB 0.85–1.5 MB.
(The old pymeshlab decimation took 8–10 s. It was replaced by fast-simplification, now 0.5 s.)

### Image edit: Qwen-Image-Edit-2509 (nunchaku FP4, 4 steps) vs InstructPix2Pix (SD 1.5, 20 steps)
Side-by-sides: `recordings/worldpatch/compare/*_side_by_side.png` (input | Qwen | Pix2Pix).
| | Qwen-Image-Edit-2509 FP4 | InstructPix2Pix |
|---|---|---|
| cold (first call after container start) | 20–65 s (rt) | 10 s (46 s incl. first download) |
| warm | **11–12 s** server / 14 s rt | **6–8 s** rt |
| VRAM | ~0.7 GB idle, ~5 GB peak (block offload) | ~3–4 GB while running (moved to CPU afterwards) |
| output | ~1 MP | 768 px long side |
| jungle wall | ✅ convincing wall of monstera, sofa/floor kept. Framing shifted a bit (window moved, scene slightly zoomed) | weak/blotchy |
| cyberpunk room | ✅ excellent neon room, **layout preserved** (sofa, plant, window, floor at the same place) | ❌ purple colour wash + green blobs |
| Venice street | ✅ water canal + gondola, houses unchanged, **geometry preserved** | ❌ only tints the cobblestones green |
| **verdict** | use this. It keeps the room geometry well enough for splat alignment. Watch for slight reframing on big edits | pixel-aligned but semantically useless for these prompts. Fallback only |

### SHARP (image → splats)
| | value |
|---|---|
| load | 9–13 s (+ warm-up pass at start) |
| predict, cold (first image) | 7.9 s |
| predict, warm | **4.3–4.8 s** (up to 6 s under load) |
| VRAM | 2.6 GB resident, **6.9 GB peak** |
| raw output | 1 179 648 splats: 66 MB PLY (SHARP writer), 80 MB PLY with normals, 14.8–16 MB SPZ |
| optimise + write PLY+SPZ | 0.1–0.4 s (1.2 s for raw) |

Size vs quality (room_jungle edit, `recordings/worldpatch/sizes/room_jungle_sizes_compare.png`, frontal + top-down point-splat renders):
| max_splats | PLY (with normals) | SPZ | quality |
|---|---|---|---|
| 50 k | 3.4 MB | 0.58–0.66 MB | visible holes (floor, sofa, wall gaps). OK for a "magic window" effect |
| **150 k** | 10.2 MB | 1.8–2.0 MB | **recommended**: closed surfaces, window frame and sofa readable |
| 300 k | 20.4 MB | 3.7–4.0 MB | small gain over 150 k |
| raw (1.18 M) | 80 MB | 16 MB | – |

With the 6 m depth cut, a street keeps only ~65 k splats (most of it is far). Use `max_depth_m=20–25` outdoors (≈900 k survive → capped).

### Speech-to-text (faster-whisper large-v3-turbo, fp16, CUDA)
| clip (macOS `say`) | audio | server | rt | transcript |
|---|---|---|---|---|
| EN "Turn this wall into a jungle." (wav) | 1.5 s | 0.27–0.5 s | 0.5–0.7 s | exact (lang en 0.999) |
| EN same (m4a/AAC) | 1.5 s | 0.28 s | 0.48 s | exact |
| DE "Verwandle diese Straße in einen Kanal wie in Venedig." | 3.3 s | 0.31–0.35 s | 0.52 s | exact (de 1.0) |
| FR "Transforme cette pièce en un décor cyberpunk avec des néons." | 3.2 s | 0.33 s | 0.54 s | exact (fr 1.0) |
VRAM ~1.6 GB resident. Load 1.2 s (cached). VAD filter on (prevents "Thank you." hallucinations on silence). 6/6 exact (TTS audio is clean. Expect more errors with glasses-mic audio in a noisy venue).

### WorldPatch end-to-end (`/patch`, 150k splats)
| demo | transcribe | edit | SHARP | optimise | total (server) | rt | PLY / SPZ |
|---|---|---|---|---|---|---|---|
| room: "turn this wall into a jungle" | – | 11.9 | 4.4 | 0.24 | **16.9 s** | 17.8 s | 10.2 MB / 1.8 MB |
| room: "make this room cyberpunk with neon lights" | – | 10.9 | 4.8 | 0.36 | 16.4 s | | 10.2 MB / 1.74 MB |
| street: "flood the street with water like Venice" (6 m cut → 64.8 k splats) | – | 11.5 | 4.5 | 0.11 | 16.3 s | | 4.4 MB / 0.79 MB |
| street, spoken German prompt, 20 m cut | 0.44 | 11.0 | 4.7 | 0.22 | 16.7 s | 18.3 s | 10.2 MB / 2.0 MB |
Peak VRAM (edit + SHARP) 7.5 GB. Outputs in `recordings/worldpatch/` (`*_input.jpg`, `*_edited.png`, `*_150k.ply/.spz`, `patch_*.json`, `street_venice_150k_depth25.*`).
The input "photos" (`room.png`, `street.png`) were generated with SDXL-Turbo. Real glasses captures still need testing.


### Bright A/B (Qwen edit, same seed; `recordings/worldpatch/bright/*_side_by_side.png`, `luminance.json`)
Mean luminance (Rec.709, 0..1) / share of dark pixels (lum < 0.15). Input photo for comparison: room 0.748 / 0.5 %, street 0.418 / 11 %.
| prompt | bright=false | bright=true | notes |
|---|---|---|---|
| "turn this room into a dark spooky sci-fi corridor" | 0.106 / 89 % | **0.749 / 0 %** | white/pastel neon corridor, sofa + plant kept in place |
| "turn this street into a night forest" | 0.050 / 96 % | **0.580 / 2 %** | golden glowing forest, houses kept. Off = black forest (invisible on SPECS) |
| "make this room cyberpunk with neon lights" | 0.193 / 56 % | **0.779 / 0 %** (v1 suffix only: 0.094 / 82 %) | needed the explicit cyberpunk/neon rewrite |
Edit time is unchanged (11–12 s warm. One 17–23 s outlier after restarts).

### Dark-splat pruning (`recordings/worldpatch/darkprune/`, no cap, to show the raw savings)
| image | after depth/opacity/scale | min_lum 0.05 | **0.1** | 0.15 |
|---|---|---|---|---|
| jungle room (Qwen, bright=false era) | 1 088 394 (74.0 MB PLY / 13.2 MB SPZ) | −12 % | **−28 % (53.1 / 9.4 MB)** | −38 % (45.9 / 8.1 MB) |
| cyberpunk, bright=false (dark) | 1 058 474 (72.0 / 12.3 MB) | −17 % | **−45 % (39.9 / 6.9 MB)** | −61 % (28.1 / 4.8 MB) |
| cyberpunk, bright=true | 1 093 610 (74.4 / 12.1 MB) | 0 % | **0 %** | 0.006 % |
| night forest, bright=true (/patch v2) | 1 044 855 | | **−0.09 %** | |
With the 150 k cap the file size stays the same (10.2 MB PLY / ~1.8 MB SPZ), but the budget goes to visible splats (clearly better in the black-background render).
Without a cap you save 28–45 % on dark scenes. With `bright=true` there is almost nothing left to prune: the two features overlap, and bright prompting does most of the work.

### Ambient (TangoFlux, 25 steps, 15 s loop, `recordings/worldpatch/ambient/`)
| scene | gen (server) | first call incl. load | file | loudness | notes |
|---|---|---|---|---|---|
| jungle (template prompt) | 5.5 s | 19.6 s rt (load 13.9 s) | 126 KB ogg / 2.6 MB wav | −16.5 dBFS | |
| jungle (LLM ambient_prompt) | 5.1 s | | 148 KB ogg | −19.2 dBFS | brighter spectrum (centroid 2.8 kHz: birds) |
| cyberpunk | 5.0 s | | 147 KB ogg | −13.1 dBFS | |
| Venice | 5.0 s | | 126 KB ogg | −16.3 dBFS | |
Seam check: jump at the wrap = 0.0–2.0× the typical adjacent-sample step (no click). Peak VRAM in /patch with ambient: 10.25 GB.
**Not judged by ear tonight**: please listen to the `*_loop.ogg` files before the demo. TangoFlux is trained on short effects, so expect "busy" textures rather than calm beds.

### Scene agent (Qwen2.5-3B plan + 3 × 3k-face textured GLBs, `recordings/worldpatch/creatures/`)
| prompt | creatures (count, behaviour) | plan | meshes | total |
|---|---|---|---|---|
| jungle | monkey (4, hop), parrot (2, flutter_wander), frog (3, hop) | 11.7 s | 24.6 / 15.4 / 14.8 s | 66.5 s |
| cyberpunk | neonbug (6, flutter_wander), cyberwing (2, flutter_wander), neonspark (4, hover_bob) | 10.7 s | 15.0 / 14.7 / 15.3 s | 55.7 s |
| Venice (3rd run) | mermaids (2, swim_school), flying lanterns (5, drift_float), water lilies (10, drift_float) | 15.4 s | 17.5 / 15.9 / 17.0 s | 65.8 s |
GLBs: 2 934–3 000 faces, 0.5–1.6 MB (1024² textures dominate. A 512² option would quarter that). Cached prompts: total ≈ plan time (10–15 s).
Quality: the monkey, beetle and mermaid previews (`creatures_preview_strip.png`) are clean, cute low-poly props. The LLM picks are OK but sometimes odd
(first Venice run: "gondolier", "vaporetto", "canal"; that's why the "small animals or floating objects only" rule and the keyword map exist).

### /patch v2 (bright + min_lum 0.1 + ambient, 150 k, `recordings/worldpatch/v2/`)
| prompt | edit | SHARP | ambient | optimise | total | dark_pruned |
|---|---|---|---|---|---|---|
| "turn this street into a night forest" (depth 20 m) | 21.3 s (first after restart) | 4.8 | 5.8 | 0.4 | 39.3 s | 919 |
| "turn this room into a dark spooky sci-fi corridor" | 12.7 | 4.4 | 5.1 | 0.3 | **22.8 s** | 32 |

## Known issues / gotchas
- **VRAM is shared by both services plus qemu** (idle ≈ 1.6 + 5 + 4.4 GB. Peaks of 11.6 GB (3D) + 7.5 GB (patch)). Don't run a 3D job and a patch at the same time. Each service serialises its own jobs but they don't know about each other.
- **RAM:** 62 GB, and the offloaded weights live in RAM. After idle periods the kernel swaps them out, so the first request can take 60 s instead of 17 s. Send a warm-up request before a demo.
- Lightning 4-step edits sometimes reframe or zoom slightly. Check `edited_image_url` before trusting alignment. Use `seed` to retry.
- Monocular depth: walls/floors are good, thin objects and glass/windows are unreliable. Windows become "holes" with the 6 m cut.
- Hunyuan text→3D works for **single objects**. For a multi-object prompt you get one fused blob.
- Hunyuan's README says 16 GB for shape+texture. We use the paint model's CPU offload (`LOW_VRAM=1`, default) to fit next to WorldPatch. `LOW_VRAM=0` keeps the ~8 GB paint weights on the GPU (probably a bit faster, not measured). Only use it with WorldPatch stopped.
- diffusers must stay at **0.36.0** in the WorldPatch image (0.39 → `QwenEmbedRope.forward() got multiple values for argument 'device'`).
- PyAV 19 + faster-whisper's own decoder are incompatible (`metadata_errors`). We decode audio ourselves.
- `/files/` and `outputs/` keep every capture. Clear them after the event (privacy).
- **RAM:** WorldPatch now also holds TangoFlux (~3 GB) and Qwen2.5-3B (~6 GB) in CPU RAM (lazy-loaded on first use). With 62 GB total and other projects
  on the box, swap gets used. The first call after a pause is slow (edit 21 s instead of 12 s, 3D up to 60 s). Warm up before the demo.
- Disk: ~17 GB free. The new models take ~12 GB in `hf_cache/` (TangoFlux, flan-t5-large, Qwen2.5-3B).
- The scene-agent LLM (3B) is small. If plans look silly, set `llm_provider=openrouter` once a key exists, or retry (sampling temperature 0.4).
- `/ambient` ignores `image` for now.

## Public HTTPS tunnel for the glasses (set up 10 Dec ~02:05)
- Cloudflare **quick tunnel** on the GPU server: tmux `wp-tunnel`, `bin/cloudflared tunnel --no-autoupdate --url http://127.0.0.1:8188`,
  log in `/root/experiments/specs-3dgen/tunnel.log`. **The URL changes on every restart** (`*.trycloudflare.com`), so re-read it from the log.
- Auth: every path except `/health` needs `X-API-Key: <token>` or `?key=<token>` (verified publicly: 401 without, 200 with).
  The token lives in `/root/experiments/specs-3dgen/.tunnel.env` (server, chmod 600) and in `.secrets/worldpatch.env` on the Mac
  (gitignored, also contains WORLDPATCH_URL). Never commit it, and never paste it into chat or slides.
- `start.sh` sources `.tunnel.env`. Gotcha: the script also passes `-e API_TOKEN=${API_TOKEN:-}`, which overrides `--env-file`. Restart = `./stop.sh && ./start.sh`.
- In a Lens: `?key=` in the URL works for `RemoteMediaModule`/downloads, where custom headers aren't possible. Don't ship the token in a published Lens.

## Change mask: only splat what the edit changed (Thu 10 Dec 12:50)
- **Why:** device feedback on v1 was "lags and quality looks bad". Re-splatting the whole photo puts a blurry ghost copy of the real room (people, tables) on top of reality, and spreads 150k splats over a whole hall.
- **What `/patch` does now:**
  - New params `only_changed=true` (default) and `change_threshold=0.18`.
  - It computes a pixel diff between the input and the edited image: chroma, plus a luminance term robust to the global "bright" lift. Then it blurs, opens and closes the mask, projects each SHARP splat centre with the edit intrinsics, and keeps only the masked ones. The mask is saved as `<job>_mask.png`.
  - If less than 2% changed, it falls back to the full splat.
  - The response has `changed_fraction` and `prune_stats.after_change_mask`.
- **Hall test** ("paint colorful murals on the walls"):
  - 36.5% changed. 565k candidates → 218k in the mask → 80k output, spz 0.9 MB. Total 25 s (edit 19 s, SHARP 4.7 s, mask 0.8 s).
  - Projected splats sit exactly on the new mural.
  - Far walls beyond `max_depth_m=6` were dropped, so the lens now sends 10.
- Backup of the pre-change server: `worldpatch/app/worldpatch_app.py.bak-1250`.

## Thu 10 Dec 13:20: photoreal by default + colour-balanced change mask
- **The "bright" suffix is now photoreal.** Nigel's feedback: the old "luminous, saturated, glowing" suffix made a requested tree come out as a rainbow neon tree; the team wants it to look real, and dark is OK.
  - New suffix: "Photorealistic, natural true-to-life colors… Change only what was asked; keep everything else exactly the same…".
  - `min_luminance` default is 0.03 (only near-black splats pruned).
  - An ASR fix rewrites a leading "At the/a" to "Add the/a".
- **Change mask v3:**
  - Match the edit's global colour to the input with a per-channel median gain, because edits re-grade white balance.
  - RGB distance > 0.15, opening 5, closing 25, `binary_fill_holes`, keep components ≥0.4% of the image.
  - Tree and mural tests: the whole object, almost no background.
- Backups: `worldpatch_app.py.bak-1250/-1305/-1315/-1320`.

## Thu 10 Dec 13:25: Gemini edit by default
- **Default provider:** `/patch` and `/edit` default to `edit_provider=auto`.
  - With an OpenRouter key: `google/gemini-2.5-flash-image`.
  - If the OpenRouter call fails, it falls back to local Qwen automatically.
- **Key handling:** the key comes from the Mac's `.secrets/openrouter.env` (gitignored) and is piped over ssh stdin into `start_worldpatch.sh`'s env; it is never stored on the server.
  ```
  grep ^OPENROUTER_API_KEY= .secrets/openrouter.env | ssh gpu 'set -a; . /dev/stdin; set +a; cd /root/experiments/specs-3dgen/worldpatch && bash start_worldpatch.sh'
  ```
  A plain restart without this drops the key and falls back to Qwen.
- **Result:** Gemini keeps the photo's colour grading and looks photoreal. Total ~14 s (edit 8.6 s) vs ~20 s with Qwen.
- **Mask weakness:** a thin dark trunk on a grey floor is partly missed.

## Thu 10 Dec 13:35: Gemini alignment + auto-exposure
- **Gemini changes the aspect ratio.** 1008×756 comes back as 1184×864, about 12 px squeeze top and bottom. That broke the change mask (people and laptop edges were flagged) and distorted SHARP depth.
  - Fix: `align_to_input()` uses an ORB+RANSAC homography to warp the edit onto the input geometry, falling back to a resize to the input aspect.
  - OpenCV is pip-installed to `/app/_deps` (the mounted volume, so it survives the `--rm` container).
- **Additive display:** dark patches render as see-through holes (venue photos are dim).
  - The patch now gets an auto gain so the masked splats' median luminance is about 0.5 (×1…2.8, hue kept).
  - `min_luminance` 0.012.
- Grid subsampling now steps the cell size by ×1.04 to land closer to `max_splats`.

## Thu 10 Dec 13:45: biggest quality win, crop-to-object before SHARP
- **Root cause of holes:** SHARP always emits about 1.18M splats per image (a fixed grid), so an object covering 8% of the frame gets only ~80–100k. Raising `max_splats` doesn't help.
- **Fix:** compute the change mask *before* SHARP and crop the edit to the mask bbox (+12% margin). SHARP then spends its whole grid on the object.
  - SHARP assumes a centred principal point, so shift back into the full camera with `x += z*ox/f`, `y += z*oy/f` (ox/oy = crop centre − image centre).
  - Verified: the projection lands exactly on the edited tree.
- **Edit model:** `google/gemini-3-pro-image-preview` with `image_config {image_size: 2K, aspect_ratio: nearest}` gives 2400×1792 in ~20 s, about $0.14/edit (2.5-flash: 1184×864, 8–14 s, $0.08). Set it with the env `OPENROUTER_EDIT_MODEL` / `OPENROUTER_IMAGE_SIZE`.
- **Result:** tree = 206k splats inside the mask, 129k sent (cap 150k), dense with no holes. Total ~29 s.
- **Update 13:55:** SHARP always resizes its input to 1536² and emits a fixed ~1.18M splats. The splats per object depend on the mask/crop ratio.
  - Crop margin 12% → 4% (+8 px) raised the tree from 225k to 407k splats (5 MB SPZ, total 14.7 s with Gemini Flash).
  - Lens cap is now 500k; device smoothness is still to be verified.
