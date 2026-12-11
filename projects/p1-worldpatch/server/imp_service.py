# Splat importance sidecar (runs in the wp-exp container, which has a CUDA compiler for gsplat).
# POST /importance  body = npz(xyz f32 Nx3, rot f32 Nx4 wxyz, ls f32 Nx3 log-scales, op f32 N logit, K f32 [W,H,fx,fy,cx,cy])
# -> raw float32 N: total blend weight (T*alpha summed over pixels) per splat, max over 5 viewpoints near the capture pose.
import io, time, json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import threading
import numpy as np
import torch
from gsplat import rasterization

DEV = "cuda"
# (x, y, z, weight): capture pose + 4 near views at full weight, 5 "walking inside the circle" views at half weight
# (12-11 eval, 3 scenes, 65 ms: walking holes 5.8-6.6 % -> 3.9-5.5 %, capture view -0.3..-0.6 dB)
VIEWS = [(0, 0, 0, 1), (-0.25, 0, 0, 1), (0.25, 0, 0, 1), (0, 0, 0.25, 1), (0, -0.15, 0, 1),
         (-0.5, 0, 0, 0.5), (0.5, 0, 0, 0.5), (0, 0, 0.5, 0.5), (0.35, 0, 0.35, 0.5), (-0.35, 0, 0.35, 0.5)]
LOCK = threading.Lock()


def importance(xyz, rot, ls, op, K, scale=0.5):
    W, H, fx, fy, cx, cy = [float(v) for v in K]
    w, h = int(W * scale), int(H * scale)
    Km = torch.tensor([[fx * scale, 0, cx * scale], [0, fy * scale, cy * scale], [0, 0, 1]], dtype=torch.float32, device=DEV)
    t = lambda a: torch.from_numpy(np.ascontiguousarray(a, dtype=np.float32)).to(DEV)
    means, quats, scales = t(xyz), t(rot), torch.exp(t(ls))
    ops = torch.sigmoid(t(op))
    best = torch.zeros(len(ops), device=DEV)
    for (x, y, z, wv) in VIEWS:
        vm = torch.eye(4, device=DEV)
        vm[0, 3], vm[1, 3], vm[2, 3] = -x, -y, -z
        ones = torch.ones(len(ops), 1, device=DEV, requires_grad=True)
        col, _, _ = rasterization(means, quats, scales, ops, ones, vm[None], Km[None], w, h, packed=True)
        col.sum().backward()
        best = torch.maximum(best, ones.grad[:, 0] * wv)
    return best.cpu().numpy().astype(np.float32)


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b'{"ok": true}')

    def do_POST(self):
        t0 = time.time()
        try:
            n = int(self.headers.get("Content-Length", "0"))
            z = np.load(io.BytesIO(self.rfile.read(n)))
            with LOCK:
                imp = importance(z["xyz"], z["rot"], z["ls"], z["op"], z["K"])
                torch.cuda.empty_cache()
            body = imp.tobytes()
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("X-Seconds", f"{time.time() - t0:.2f}")
            self.end_headers()
            self.wfile.write(body)
            print("importance", len(imp), round(time.time() - t0, 2), "s", flush=True)
        except Exception as e:
            self.send_response(500)
            self.end_headers()
            self.wfile.write(json.dumps({"error": str(e)}).encode())
            print("error", e, flush=True)


if __name__ == "__main__":
    # warm-up: compile/load the CUDA extension before serving
    importance(np.array([[0, 0, 2]], np.float32), np.array([[1, 0, 0, 0]], np.float32), np.full((1, 3), -3, np.float32),
               np.zeros(1, np.float32), np.array([64, 64, 50, 50, 32, 32], np.float32))
    print("imp_service ready on :8190", flush=True)
    ThreadingHTTPServer(("0.0.0.0", 8190), H).serve_forever()
