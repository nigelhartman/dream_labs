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


def importance(xyz, rot, ls, op, K, scale=0.5, fill=None):
    W, H, fx, fy, cx, cy = [float(v) for v in K]
    w, h = int(W * scale), int(H * scale)
    Km = torch.tensor([[fx * scale, 0, cx * scale], [0, fy * scale, cy * scale], [0, 0, 1]], dtype=torch.float32, device=DEV)
    t = lambda a: torch.from_numpy(np.ascontiguousarray(a, dtype=np.float32)).to(DEV)
    means, quats, scales = t(xyz), t(rot), torch.exp(t(ls))
    ops = torch.sigmoid(t(op))
    vms = []
    for (x, y, z, wv) in VIEWS:
        vm = torch.eye(4, device=DEV)
        vm[0, 3], vm[1, 3], vm[2, 3] = -x, -y, -z
        vms.append(vm)

    def weights(sc, op_, masks=None):
        """max over views of (view weight x blend weight), optionally only on masked pixels"""
        out = torch.zeros(len(op_), device=DEV)
        for i, (x, y, z, wv) in enumerate(VIEWS):
            ones = torch.ones(len(op_), 1, device=DEV, requires_grad=True)
            col, _, _ = rasterization(means, quats, sc, op_, ones, vms[i][None], Km[None], w, h, packed=True)
            (col.sum() if masks is None else (col[0, :, :, 0] * masks[i]).sum()).backward()
            out = torch.maximum(out, ones.grad[:, 0] * wv)
        return out

    best = weights(scales, ops)
    if fill is None:
        return best.cpu().numpy().astype(np.float32)
    # hole filling (12-11 eval: +0.1..0.9 dB, fewer walking holes): select like the app does, find pixels the full
    # dream covers but the selection leaves see-through, and raise the importance of splats that cover them.
    budget, base, lam = [float(v) for v in fill["budget"]]
    cost, wt = t(fill["cost"]).double(), t(fill["wt"]).double()
    sc_f, op_f = torch.exp(t(fill["lsf"])), torch.sigmoid(t(fill["opf"]))

    def select(imp):
        e = imp.double() * wt
        e[wt < 0.05] = 0
        o = torch.argsort(-(e / cost))
        o = o[e[o] > 0]
        n = int(torch.searchsorted(base + torch.cumsum(cost[o], 0), torch.tensor([budget], device=DEV, dtype=torch.float64))[0])
        return o[:max(n, 1)]

    def alphas(sel):
        out = []
        with torch.no_grad():
            for i in range(len(VIEWS)):
                _, a, _ = rasterization(means[sel], quats[sel], sc_f[sel], op_f[sel], torch.ones(len(sel), 1, device=DEV),
                                        vms[i][None], Km[None], w, h, packed=True)
                out.append(a[0, :, :, 0])
        return out

    a_full = alphas(torch.arange(len(ops), device=DEV))
    imp = best
    for _ in range(2):
        a_sel = alphas(select(imp))
        holes = [((af > 0.8) & (as_ < 0.6)).float() for af, as_ in zip(a_full, a_sel)]
        imp = best + lam * weights(sc_f, op_f, holes)
    return imp.cpu().numpy().astype(np.float32)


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
                fill = {k: z[k] for k in ("opf", "lsf", "cost", "wt", "budget")} if "budget" in z else None
                try:
                    imp = importance(z["xyz"], z["rot"], z["ls"], z["op"], z["K"], fill=fill)
                except Exception as e:  # hole filling must never cost a dream: fall back to plain importance
                    print("fill failed, plain importance:", e, flush=True)
                    torch.cuda.empty_cache()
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
