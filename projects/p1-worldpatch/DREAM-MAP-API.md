# Dream map: server routes

The lens pins a finished dream to a GPS spot ("Save here"). Anyone who comes near later, on any glasses,
sees a marker and can open it. The lens side is done (`WPDreamMap.ts`, `WPPatchClient.ts`). The server
needs two new routes.

- Auth: the same `X-API-Key` header as `/patch`.
- Files: no new files. `/patch` already writes `/files/<job>.spz` and `/files/<job>_edited.jpg`; a saved
  dream only points at them. **Don't delete saved jobs' files** in any cleanup.
- Storage: one small table or JSON file is enough (SQLite: one `dreams` table with the fields below).

## POST /dreams

Body (JSON) that the lens sends:

```json
{
  "job_id": "wpm4k2…",
  "lat": 48.85661, "lon": 2.35222, "accuracy_m": 8.0,
  "prompt": "a lantern festival under a starry night",
  "spz_url": "/files/wpm4k2….spz",
  "image_url": "/files/wpm4k2…_edited.jpg",
  "kx": 1.0, "ky": 1.0, "depth_cm": 250
}
```

Reply `200` with the stored record, adding `id` (any unique string), `created_at` (ISO time) and
`distance_m: 0`. Saving the same `job_id` twice should update it, not duplicate it.

## GET /dreams/near?lat=…&lon=…&radius_m=60

Reply `200`:

```json
{ "dreams": [ { …same fields as above…, "id": "…", "created_at": "2026-12-11T10:12:00Z", "distance_m": 12.4 } ] }
```

- Only dreams within `radius_m` (haversine distance), nearest first, at most 20.
- The lens asks every 20 s while running, so keep it cheap (a bounding-box pre-filter on lat/lon is plenty).

## Notes

- **Privacy:** only dreams someone chose to save are listed (the lens never saves automatically). Saved
  pictures start from a photo of a real place, so keep the list behind the API key, never public.
- GPS on Specs is outdoor-grade (about 5–10 m, worse indoors). The lens treats anything within 12 m as "here".
- Quick test once deployed:
  `curl -H "X-API-Key: $KEY" "$URL/dreams/near?lat=48.8566&lon=2.3522&radius_m=60"` should give `{"dreams": []}`.
