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

## A/B result (12-11 03:00, 2 photos x 4 models, total cost $0.22)
| Model | Small edit "add a red bicycle": time / pixels changed outside | Big edit "summer garden" over a bedroom |
|---|---|---|
| gemini-2.5-flash-image (current) | 8.1 s / 1.2 % | half edit: bed stays on the left, garden on the right |
| gemini-3.1-flash-image | 8.9 s / 0.9 % | full realistic garden, new framing |
| nano-banana-2.1 | 6.7 s / 1.8 % | full garden, very realistic |
| nano-banana-3 | **5.0 s / 0.5 %** | full garden, very realistic, natural light |
All four keep the rest of the image untouched for small edits. Images: `outputs/exp/models/` on the gpu host.

## Trailer-prompt test (12-11 04:40, outdoor-like street photo, 4 prompts x 2 models, $0.30) - `docs/pitch/prompt_test_grid.jpg`
Columns: input | 2.5 | nano-banana-3.
- flower park: both good (nb3 adds lawn + paths).
- "snow with fairy lights": 2.5 looks like sand; nb3 snowier but subtle -> say "fresh white snow".
- beach: **2.5 keeps the place** (night, same street, sea at the end); nb3 swaps in an unrelated daytime beach photo.
- cherry blossoms: 2.5 clearly stronger.

**Recommendation (revised):** keep gemini-2.5-flash-image (`EDIT_MODEL = ""`) for filming and judges: it keeps the real
place recognisable, which is the story. nano-banana-3 is ~35 % faster (5-6 s vs 8-9 s edit) and better for full
indoor scene swaps; use it only if the wait feels too long.
