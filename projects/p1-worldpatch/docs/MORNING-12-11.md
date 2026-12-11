# Morning checklist, Fri 11 Dec (written overnight)

## 0. BLOCKER: fix the OpenRouter key limit first (2 min, only you can do it)
Every Gemini edit currently fails with `402 ... requires at least $1.00`: the **API key** has a $5 limit with $0.80 left
(the account itself still has ~$14). OpenRouter > Keys > raise or remove that key's limit. Without this, every dream fails.

## 1. What changed overnight (all committed + pushed)
- **Splat performance (server, live):** new `perf_budget_ms` mode. The server ranks splats by how much they contribute
  to the picture per millisecond of SPECS frame time (on-device cost model from the 02:15 benchmark) and keeps the best
  ones up to a 65 ms predicted frame (about 15 fps), then raises opacity slightly to close see-through holes.
  Old method: ~285-420 ms predicted (3-5 fps). The lens now sends `perf_budget_ms=65`, cap 600k splats.
  Comparison renders: `docs/perf/viz_garden.jpg` (rows: full / old / new; columns: 3 viewpoints).
  If the helper container `wp-imp` is down, the server silently falls back to the old method.
- **Intro:** windows and doors on all houses, street trees, benches and lanterns in the park; hint now "pinch & hold to skip".
- **Marketing:** `docs/pitch/` = PITCH-SCRIPT.md, TRAILER.md (with filming shot list), DEVPOST.md, deck source.
  Deck artifact: https://claude.ai/artifact/F4LZ1q7iWARvuqYmTFS5ZN (check slides 3 + 5 for text fit; add MaryAnn's art).
- **Research:** `knowledge/IMAGE-EDIT-MODELS.md`: keep gemini-2.5-flash-image for the demo.

## 2. Device test (one push, ~5 min, glasses on head)
1. Normal run: say a dream. Does it feel smoother than yesterday? Any new holes or a "cut-out" look at the edges?
2. Optional benchmark: set `BENCH_MODE = true` in WPController.ts, push, stand still 60 s, then read the Logger lines
   `BENCH step=...`. Steps: empty / OLD 182k / NEW 50 / 65 / 80 ms / two dreams. Expect OLD ~285 ms, NEW65 ~65 ms.
   **Set BENCH_MODE back to false before filming.**
3. If 65 ms looks too sparse, raise `PERF_BUDGET_MS` to 80 (sharper, ~12 fps); if it's laggy, use 50.

## 3. Then film (see docs/pitch/TRAILER.md) and submit by 12:30.
