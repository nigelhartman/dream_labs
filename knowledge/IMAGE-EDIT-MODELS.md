# Image edit models for "change only what was asked" (research 12-11 night, p1-worldpatch)

Current: `google/gemini-2.5-flash-image` via OpenRouter (~$0.039/image, ~20 s incl. queue). Judged most realistic by the team.

| Option | Price (in/out per token) | Notes |
|---|---|---|
| gemini-2.5-flash-image (current) | 3e-7 / 2.5e-6 | proven in our pipeline |
| gemini-3.1-flash-image | 5e-7 / 3e-6 | newer flash, ~same cost: best candidate to A/B |
| gemini-3.1-flash-lite-image | 2.5e-7 / 1.5e-6 | cheaper/faster, likely weaker realism |
| gemini-nano-banana-2.1 / -3 | 1.5e-6 / 7.5e-6 | ~3x cost, top edit-consistency benchmarks |
| gemini-3-pro-image | 2e-6 / 1.2e-5 | expensive, slow |
| openai/gpt-5.4-image-2 | 8e-6 / 1.5e-5 | expensive; GPT-Image family weak at keeping the rest unchanged (EdiVal-Bench) |
| Qwen-Image-Edit-2509/2511 (local, already wired: `edit_provider=qwen`, nunchaku fp4 4-step) | free | strongest open model for consistency; not loaded now (GPU memory) |
| FLUX.2 klein / FLUX.1 Kontext dev, Step1X-Edit, Boogu Edit Turbo, FireRed Edit | free (local) | lag Qwen/Gemini on realism or consistency |

Sources: EdiVal-Bench (arXiv 2602.13344), arXiv 2606.15570, openrouter.ai image-model comparison blog, stepfun-ai/Step1X-Edit, HF Boogu-Image-0.1-Edit-Turbo.

**Recommendation for the demo:** keep gemini-2.5-flash-image (known good). After the hackathon, A/B `gemini-3.1-flash-image`
with `server/../outputs/exp/cmp_models.py` (2 photos x 4 models, ~$0.40; it measures latency and changed-pixel fraction
after alignment). A planned A/B tonight was blocked by the OpenRouter key limit (see LEARNINGS).
