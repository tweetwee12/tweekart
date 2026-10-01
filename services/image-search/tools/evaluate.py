"""Relevance, latency and threshold calibration for search by photo.

Takes real catalogue photos of indexed products, makes "customer-style"
versions (crop, lighting, tilt, busy background, blur, heavy JPEG), embeds them
through the running inference service, searches the live index the same way
the website does (match_product_images, grouped by product) and reports:

  * recall@1/5/10 — is the photographed product among the top results?
  * similarity of the correct product vs the best *wrong* product, and a
    suggested IMAGE_SEARCH_MIN_SIMILARITY that would keep a chosen share of
    correct matches (only meaningful with real customer photos — see README)
  * latency of embedding and of the vector search

Synthetic perturbations are NOT real customer photos. Re-run with --photos DIR
of real photos named <product-id>[_anything].jpg before trusting the numbers.

  python tools/evaluate.py --conn ../../_dbtools/conn.json --service http://127.0.0.1:8100 --key-file D:/tweekart-image-search/.env.local --n 60
"""

from __future__ import annotations

import argparse
import io
import json
import random
import statistics
import sys
import time
from pathlib import Path

import httpx
import psycopg
from PIL import Image, ImageEnhance, ImageFilter, ImageOps

PERTURB = {
    "original": lambda im, r: im,
    "crop_centre_70": lambda im, r: im.crop((int(im.width * 0.15), int(im.height * 0.15), int(im.width * 0.85), int(im.height * 0.85))),
    "darker_0.55": lambda im, r: ImageEnhance.Brightness(im).enhance(0.55),
    "brighter_1.4": lambda im, r: ImageEnhance.Brightness(im).enhance(1.4),
    "warm_light": lambda im, r: Image.merge("RGB", [c.point(lambda v, f=f: min(255, int(v * f))) for c, f in zip(im.split(), (1.12, 1.0, 0.82))]),
    "tilt_12deg": lambda im, r: im.rotate(12, expand=True, fillcolor=(205, 200, 190)),
    "busy_background": lambda im, r: _on_background(im, r),
    "blur_2px": lambda im, r: im.filter(ImageFilter.GaussianBlur(2)),
    "jpeg_q20_small": lambda im, r: _jpeg(im.resize((max(1, im.width // 3), max(1, im.height // 3))), 20),
}


def _jpeg(im: Image.Image, q: int) -> Image.Image:
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=q)
    return Image.open(io.BytesIO(buf.getvalue())).convert("RGB")


def _on_background(im: Image.Image, r: random.Random) -> Image.Image:
    """The item smaller, off-centre, on a noisy 'table' background."""
    W, H = int(im.width * 1.8), int(im.height * 1.8)
    bg = Image.effect_noise((W, H), 60).convert("RGB")
    bg = ImageOps.colorize(bg.convert("L"), (90, 70, 50), (200, 180, 150))
    small = im.resize((int(im.width * 0.8), int(im.height * 0.8)))
    bg.paste(small, (r.randint(0, W - small.width), r.randint(0, H - small.height)))
    return bg


def jpeg_bytes(im: Image.Image) -> bytes:
    buf = io.BytesIO()
    im.convert("RGB").save(buf, "JPEG", quality=88)
    return buf.getvalue()


def pct(xs, p):
    if not xs:
        return None
    xs = sorted(xs)
    return xs[min(len(xs) - 1, int(p * len(xs)))]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--conn", required=True, help="path to _dbtools/conn.json")
    ap.add_argument("--service", default="http://127.0.0.1:8100")
    ap.add_argument("--key-file", required=True, help="file containing INFERENCE_API_KEY=...")
    ap.add_argument("--version", default="siglip2_b16_224_r75de2d5")
    ap.add_argument("--n", type=int, default=60, help="products to sample")
    ap.add_argument("--keep", type=float, default=0.95, help="share of correct matches a suggested threshold keeps")
    ap.add_argument("--photos", help="directory of REAL photos named <product-id>[_x].jpg (replaces synthetic perturbations)")
    ap.add_argument("--out", help="write the full JSON report here")
    ap.add_argument("--seed", type=int, default=7)
    a = ap.parse_args()

    key = Path(a.key_file).read_text(encoding="utf-8-sig").strip().split("=", 1)[1]
    c = json.loads(Path(a.conn).read_text())

    def connect():
        return psycopg.connect(host=c["host"], port=c["port"], dbname=c["database"], user=c["user"], password=c["password"], sslmode="require", autocommit=True)

    conn = connect()
    http = httpx.Client(timeout=60, headers={"authorization": f"Bearer {key}"})
    rnd = random.Random(a.seed)

    service_errors: dict[str, int] = {}

    def embed(img: Image.Image) -> tuple[list[float] | None, float]:
        data = jpeg_bytes(img)
        for attempt in range(3):  # bounded retries on transient service errors
            t = time.perf_counter()
            r = http.post(f"{a.service}/v1/embed/query", content=data, headers={"content-type": "image/jpeg"})
            if r.status_code == 200:
                return r.json()["embedding"], (time.perf_counter() - t) * 1000
            code = (r.json().get("error") or {}).get("code", str(r.status_code)) if r.headers.get("content-type", "").startswith("application/json") else str(r.status_code)
            service_errors[code] = service_errors.get(code, 0) + 1
            time.sleep(1 + attempt)
        return None, 0.0

    def search(vec: list[float], k: int = 300) -> tuple[list[tuple[str, float]], float]:
        nonlocal conn
        for attempt in range(3):
            t = time.perf_counter()
            try:
                with conn.cursor() as cur:
                    cur.execute("select product_id::text, similarity from match_product_images(%s, %s::float4[], %s)", (a.version, vec, k))
                    rows = cur.fetchall()
                break
            except psycopg.OperationalError:
                # The pooler drops idle connections; reconnect (bounded).
                if attempt == 2:
                    raise
                conn = connect()
        took = (time.perf_counter() - t) * 1000
        best: dict[str, float] = {}
        for pid, sim in rows:
            if pid not in best:
                best[pid] = float(sim)
        return sorted(best.items(), key=lambda x: -x[1]), took

    # Cases: (product_id, label, PIL image)
    cases: list[tuple[str, str, Image.Image]] = []
    if a.photos:
        for f in sorted(Path(a.photos).iterdir()):
            if f.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp"):
                cases.append((f.stem.split("_")[0], "real:" + f.name, Image.open(f).convert("RGB")))
    else:
        with conn.cursor() as cur:
            cur.execute(
                """select distinct on (e.product_id) e.product_id::text, e.image_url
                     from product_image_embeddings e join products p on p.id = e.product_id
                    where e.model_version = %s and e.status = 'indexed' and e.variant_id is null and e.image_position = 0
                      and p.approval_status = 'approved' and p.visible and p.b2c_available and p.stock > 0
                    order by e.product_id""",
                (a.version,),
            )
            pool = cur.fetchall()
        rnd.shuffle(pool)
        for pid, url in pool[: a.n]:
            try:
                img = Image.open(io.BytesIO(httpx.get(url, timeout=30).content)).convert("RGB")
            except Exception:
                continue
            img.thumbnail((1024, 1024))
            for name, fn in PERTURB.items():
                cases.append((pid, name, fn(img, rnd)))

    by_label: dict[str, list[int | None]] = {}
    correct_sims, wrong_sims, embed_ms, search_ms = [], [], [], []
    skipped = 0
    for pid, label, img in cases:
        vec, ems = embed(img)
        if vec is None:
            skipped += 1
            continue
        ranked, sms = search(vec)
        embed_ms.append(ems)
        search_ms.append(sms)
        ids = [p for p, _ in ranked]
        rank = ids.index(pid) + 1 if pid in ids else None
        by_label.setdefault(label.split(":")[0] if a.photos else label, []).append(rank)
        sims = dict(ranked)
        if pid in sims:
            correct_sims.append(sims[pid])
        wrong = [s for p, s in ranked if p != pid]
        if wrong:
            wrong_sims.append(wrong[0])

    def recall(ranks, k):
        return round(sum(1 for r in ranks if r is not None and r <= k) / max(1, len(ranks)), 3)

    all_ranks = [r for rs in by_label.values() for r in rs]
    report = {
        "cases": len(cases),
        "skipped_after_service_errors": skipped,
        "service_errors_seen": service_errors,
        "products": len({c[0] for c in cases}),
        "source": "real photos" if a.photos else "synthetic perturbations of catalogue photos",
        "recall": {"@1": recall(all_ranks, 1), "@5": recall(all_ranks, 5), "@10": recall(all_ranks, 10)},
        "by_condition": {k: {"@1": recall(v, 1), "@5": recall(v, 5), "@10": recall(v, 10), "n": len(v)} for k, v in by_label.items()},
        "similarity": {
            "correct_product": {"p05": pct(correct_sims, 0.05), "p50": pct(correct_sims, 0.5), "p95": pct(correct_sims, 0.95)},
            "best_wrong_product": {"p05": pct(wrong_sims, 0.05), "p50": pct(wrong_sims, 0.5), "p95": pct(wrong_sims, 0.95)},
            "threshold_keeping_%d%%_of_correct" % int(a.keep * 100): pct(correct_sims, 1 - a.keep),
        },
        "latency_ms": {
            "embed": {"p50": pct(embed_ms, 0.5), "p95": pct(embed_ms, 0.95)},
            "vector_search_300": {"p50": pct(search_ms, 0.5), "p95": pct(search_ms, 0.95)},
        },
    }
    if a.out:
        Path(a.out).write_text(json.dumps(report, indent=2))
    print(json.dumps(report, indent=2, default=lambda x: round(x, 4) if isinstance(x, float) else x))
    return 0


if __name__ == "__main__":
    sys.exit(main())
