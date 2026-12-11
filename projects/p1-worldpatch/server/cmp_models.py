# Compare OpenRouter image-edit models on the same photos (hard cap: 8 calls). Never prints the key.
import sys, time, io, json, base64
sys.path.insert(0, "/app")
import numpy as np, requests
from PIL import Image
import worldpatch_app as W
MODELS = ["google/gemini-2.5-flash-image", "google/gemini-3.1-flash-image", "google/gemini-nano-banana-2.1", "google/gemini-nano-banana-3"]
JOBS = [("A", "/outputs/wpmxi80gz2-6pnohm_input.jpg", "a summer garden with a fountain and flower beds"),
        ("B", "/outputs/wpmxia77j2-19jwi_input.jpg", "add a small red bicycle leaning on the left")]
out = "/outputs/exp/models"
import os; os.makedirs(out, exist_ok=True)
res = []
for tag, path, prompt in JOBS:
    img = Image.open(path).convert("RGB")
    img.save(f"{out}/{tag}_input.jpg", quality=90)
    eff = W.brighten_prompt(prompt)
    for m in MODELS:
        W.OPENROUTER_EDIT_MODEL = m
        t = time.time()
        try:
            ed = W.edit_openrouter(img, eff)
            dt = time.time() - t
            al, inl = W.align_to_input(img, ed)
            a = np.asarray(img.resize(al.size)).astype(np.float32) / 255
            b = np.asarray(al).astype(np.float32) / 255
            changed = float((np.abs(a - b).max(2) > 0.12).mean())
            name = m.split("/")[1]
            al.save(f"{out}/{tag}_{name}.jpg", quality=88)
            r = {"job": tag, "model": m, "seconds": round(dt, 1), "align_inliers": inl, "changed_frac": round(changed, 3), "size": ed.size}
        except Exception as e:
            r = {"job": tag, "model": m, "error": str(e)[:200]}
        print(json.dumps(r), flush=True)
        res.append(r)
json.dump(res, open(f"{out}/results.json", "w"), indent=1)
