# WorldPatch server snapshot

Copy of the GPU server code (`gpu:/root/experiments/specs-3dgen/worldpatch/`), saved with the client tag `good-v3.11`.
Keys come only from the environment (OPENROUTER_API_KEY etc.); the tunnel adds X-API-Key auth. Never commit keys here.
Restore: `scp server/worldpatch_app.py gpu:/root/experiments/specs-3dgen/worldpatch/app/ && ssh gpu docker restart specs-worldpatch`

## Splat budget (12-11 night)
- `imp_service.py` runs as container `wp-imp` (image `wp-imp:latest` = specs-3dgen + gsplat 1.5.3 compiled for sm_120),
  on docker network `specs-net`, `--restart unless-stopped`, port 8190. The app calls `http://wp-imp:8190/importance`.
  If it is down, `/patch` falls back to the old grid thinning (prune_stats.budget_fallback).
- `/patch perf_budget_ms=65`: picks splats by blend weight (5 viewpoints around the capture pose) per predicted device ms.
- `exp_prune.py`: the offline experiment (PSNR / holes from 5 viewpoints vs. the full splat set) behind the choice.
