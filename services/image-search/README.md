# Search by photo — inference service and operations

Customers take or upload a photo; Tweekart shows **similar products** from the
live catalogue. Matching is done with image embeddings from Google's
**SigLIP 2** (`google/siglip2-base-patch16-224`, Apache-2.0), pinned to revision
`75de2d55ec2d0b4efc50b3e9ad70dba96a7b2fa2`. No paid API is used. There is no
text description of the photo anywhere in the pipeline: results come only from
comparing the photo with catalogue photos.

```
 browser / app ──photo──▶ Next.js  POST /api/search/photo ──bytes──▶ this service  /v1/embed/query
   (crop, re-encode,         │  rate limit, size/type checks              (decode, strip metadata,
    EXIF removed)            │                                             SigLIP 2, L2-normalise)
                             ▼                                                     │ 768-d vector
                   Supabase  match_product_images()  ◀──────────────────────────────┘
                   (pgvector HNSW, cosine)  → group by product → live / in-stock / filters / PIN code
```

| Piece | Where |
|---|---|
| Inference service (FastAPI, PyTorch, Transformers) | `services/image-search/app` |
| Database: pgvector, embeddings, queue, search + rate-limit functions | `lib/supabase/migrations/095_image_search.sql`, `096_…` |
| Indexer (queue → rows → embeddings, retries, de-dup by image hash) | `features/image-search/indexer.ts` |
| Upload/search API | `app/api/search/photo/route.ts`, `features/image-search/search.ts` |
| Paging (shared with the personalised feed) | `POST /api/feed/products` |
| Website UI | camera button in `components/SearchBox.tsx`, `features/image-search/components/*`, `/search/photo` |
| Admin | `/admin/image-search` (status, run, retry, re-queue, activate) |
| Backfill / worker CLI | `scripts/image-index.mjs` |
| Daily job | `/api/cron/image-index` in `vercel.json` (22:00 UTC) |
| Evaluation / calibration | `services/image-search/tools/evaluate.py` |

## How it behaves

* **Embedding space.** `MODEL_NAME` + `MODEL_REVISION` + preprocessing (SigLIP image
  processor, `use_fast=False`, 224×224, mean/std 0.5; images first EXIF-rotated,
  RGB, longest side ≤ 1024) define `MODEL_VERSION`. Every embedding row carries
  it; the vector size (768) is read from the model's output and stored in
  `image_index_models.dims`, and the database rejects any vector of another size.
* **Index.** Up to 4 photos per product and 2 per variant (variant matches open the
  product on that variant via `?variant=`). Indexed while the product is approved
  for B2C; stock, visibility and delivery are checked at search time, so a restock
  never waits for re-indexing. Identical image bytes (sha256) are embedded once.
* **Changes.** Triggers queue a product whenever its photos, approval, visibility,
  B2C flag or in-stock state change, and when its variants change. The indexer
  turns the queue into exact rows (new photos → pending, removed photos → rows
  deleted; deleted products/variants cascade). Failed images retry with backoff
  (5, 10, 20, 40, 80 min…) up to 5 attempts, then show under "Gave up" in admin.
* **Search.** The photo is embedded, the 300 nearest catalogue images are fetched
  (1 200 if filters leave fewer than one page), grouped by product (best image
  wins), filtered to live in-stock products and the chosen category/price, then
  the saved PIN code is applied with the existing Ekart route check. The result
  is a fixed ranked list; "Load more" pages through it, so ordering is stable and
  no product repeats. Similarity is never shown as a percentage. There is **no
  similarity cutoff** unless `IMAGE_SEARCH_MIN_SIMILARITY` is set from a
  calibration run (below).
* **Privacy.** The browser re-encodes the cropped photo (EXIF/GPS gone) before
  upload; the server and the service hold it in memory only, never write it to
  disk, R2 or the database, never log it, and never use it for training. The
  cropped photo is kept in the customer's own browser tab (sessionStorage) for
  filters and "Crop again", and is gone when the tab closes. Guests are rate
  limited by a one-way hash of their IP, signed-in customers by account.

## Local development (Windows, as set up on the dev PC)

```powershell
# one-time: Python 3.12, venv and model cache on D: (C: is small)
D:\Python312\python.exe -m venv D:\tweekart-image-search\venv
D:\tweekart-image-search\venv\Scripts\pip install torch --index-url https://download.pytorch.org/whl/cpu
D:\tweekart-image-search\venv\Scripts\pip install -r services/image-search/requirements.txt
# (PyTorch on Windows needs the Microsoft Visual C++ runtime: winget install Microsoft.VCRedist.2015+.x64)

# run the service
cd services/image-search
$env:HF_HOME="D:\tweekart-image-search\hf-cache"; $env:INFERENCE_API_KEY="<key>"
D:\tweekart-image-search\venv\Scripts\python -m uvicorn app.main:app --host 127.0.0.1 --port 8100

# website (.env.local)
IMAGE_SEARCH_ENABLED=1
NEXT_PUBLIC_IMAGE_SEARCH_ENABLED=1
IMAGE_SEARCH_SERVICE_URL=http://127.0.0.1:8100
IMAGE_SEARCH_API_KEY=<same key>
IMAGE_SEARCH_MODEL_VERSION=siglip2_b16_224_r75de2d5
# optional: IMAGE_SEARCH_ALLOWED_IMAGE_HOSTS (default: host of R2_PUBLIC_BASE_URL)
# optional, only after calibration: IMAGE_SEARCH_MIN_SIMILARITY

# backfill the index (resumable; stop and re-run any time)
node scripts/image-index.mjs --base http://localhost:3000 --all
```

Tests: `pytest` (fast, fake model) and `pytest -m model` (real model).

## Deployment

The website stays on Vercel. The inference service needs a long-running host
that can hold the model in memory (~1.5 GB RSS on CPU) — it cannot run inside a
Vercel function. Steps:

1. Build and run the container (`Dockerfile`; model baked in at build time) on a
   host reachable over HTTPS, with `INFERENCE_API_KEY` set. Keep `/v1/*` behind
   the bearer key; only `/health` is unauthenticated. Put it behind TLS
   (Caddy/nginx or the platform's HTTPS). Restrict inbound traffic to Vercel if
   your host supports it.
2. In Vercel (Production): `IMAGE_SEARCH_SERVICE_URL`, `IMAGE_SEARCH_API_KEY`,
   `IMAGE_SEARCH_MODEL_VERSION`, `IMAGE_SEARCH_ENABLED=1`. Leave
   `NEXT_PUBLIC_IMAGE_SEARCH_ENABLED` unset for now.
3. Backfill against production: `node scripts/image-index.mjs --base https://tweekart.com --all`
   (or admin → Search by photo → "Re-queue every product", then "Run indexing" until
   pending is 0). The first complete run marks the version **active**.
4. Check `/admin/image-search`, run `tools/evaluate.py`, try it yourself.
5. Turn the button on: `NEXT_PUBLIC_IMAGE_SEARCH_ENABLED=1` and redeploy (it is a
   build-time value). The app picks up `image_search` from `/api/v1/app/config`
   automatically (it follows `IMAGE_SEARCH_ENABLED` + service URL).

The Vercel cron indexes once a day (Hobby plan limit). For faster pickup of new
products run the CLI next to the service: `node scripts/image-index.mjs --base https://tweekart.com --watch 300`.

### Hosting requirements and cost (estimates, Oct 2026 — check current prices)

| Option | Fits | Latency per photo | Indicative cost |
|---|---|---|---|
| 2 vCPU / 4 GB VM (e.g. Hetzner CPX21/CX32, DigitalOcean 4 GB) | launch traffic, a few searches/min | ~0.4–0.8 s CPU embed + ~0.1 s search | ~₹600–2 500 / month |
| 4 vCPU / 8 GB VM | steady traffic, 2–3 concurrent searches | ~0.3–0.5 s | ~₹2 500–5 000 / month |
| Small GPU (T4/L4, cloud or serverless GPU) | high traffic, fast re-indexing | ~20–40 ms | ~₹15 000+ / month always-on; serverless GPU bills per second but has cold starts of several seconds |

Measured on the dev laptop CPU: model load 2.6 s, one photo ~0.44 s, batch of 8
~2.9 s. The whole current catalogue (~1 200 images) indexes in ~10–15 minutes on CPU.
Storage: 768 floats × 4 bytes ≈ 3 KB per image, plus the HNSW index — a few MB for
the current catalogue. Supabase egress for searches is negligible.

## Changing the model (or its revision / preprocessing)

1. Set a **new** `MODEL_VERSION` on the service and `IMAGE_SEARCH_MODEL_VERSION` on
   a staging deploy of the site.
2. Backfill: rows are created under the new version alongside the old; the old
   version keeps serving.
3. Admin → "Make this version live" (retires the previous active version).
4. Once happy, delete the old version's rows: `delete from image_index_models where version = '<old>'`
   (cascades to its embeddings) and drop its `pie_hnsw_<old>` index.

The database refuses to reuse a version tag for a different model, revision or
vector size.

## Rollback

* **Hide the feature instantly:** unset `NEXT_PUBLIC_IMAGE_SEARCH_ENABLED` (button) and
  `IMAGE_SEARCH_ENABLED` (API, app flag), redeploy. Text search is untouched.
* **Service down:** the API returns "isn't available right now — try searching by
  name"; nothing else on the site depends on it.
* **Remove the data:** `drop table product_image_embeddings, image_index_queue, image_index_models, rate_limit_counters cascade;`
  drop the functions from 095/096 and the two triggers (`image_index_enqueue_product` on
  products, `image_index_enqueue_variant` on product_variants). `drop extension vector`
  only if nothing else uses pgvector.

## Mobile app API contract

The Flutter app authenticates as it does elsewhere (`Authorization: Bearer <Supabase access token>`;
guests may call without it at a lower rate limit). Paths are under `/api/v1/` (rewritten to `/api/`).

**Feature flag** — `GET /api/v1/app/config` → `flags.image_search: boolean`. Hide the camera when false.

**Search** — `POST /api/v1/search/photo`, `multipart/form-data`:

| field | | |
|---|---|---|
| `image` | required | JPEG/PNG/WebP, ≤ 6 MB. Crop and downscale on the device (≤ 1024 px long side, JPEG ~0.9) and drop EXIF — re-encoding does that. |
| `category` | optional | category slug |
| `price_min`, `price_max` | optional | whole rupees |
| `pincode` | optional | 6 digits; products that cannot be delivered there are left out |
| `format` | `cards` | the app's SDUI product cards instead of website rows |

`200` →
```json
{ "ok": true,
  "ids": ["<product uuid>", "..."],          // the full ranked list (stable order, no repeats)
  "items": [ /* first page: up to 50 ProductCard (format=cards) */ ],
  "consumed": 50,                            // next page starts at ids[consumed]
  "variants": { "<product uuid>": "<variant uuid>" },   // open product with ?variant=
  "categories": [{ "slug": "...", "name": "...", "count": 12 }],
  "pincode": "700029" | null,
  "unserviceable": false }
```
**Next page** — `POST /api/v1/feed/products` `{ "ids": ids.slice(consumed, consumed + 150), "pincode": …, "format": "cards" }`
→ `{ ok, items, consumed }`; advance by `consumed` until `consumed >= ids.length`.

**Errors** — `{ ok: false, reason, message }` (show `message`):
`400 bad_request` (no image) · `413 too_large` · `415 bad_image` · `429 rate_limited` ·
`503 disabled | index_not_ready | service_unavailable | busy`.

Label results **"Similar products"**; never show a match percentage. Empty
`items` with `ok: true` → empty state with *Crop again*, *Upload another photo*,
*Search by name*. Request camera permission only when the customer taps *Take
a photo* (image_picker does this).
