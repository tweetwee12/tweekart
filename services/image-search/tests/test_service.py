"""Service tests. A fake embedder by default (fast, offline); `pytest -m model`
also runs the real SigLIP 2 model (downloads ~375 MB on first use)."""

from __future__ import annotations

import base64
import io
import os

import pytest

os.environ["SKIP_MODEL_LOAD"] = "1"
os.environ["INFERENCE_API_KEY"] = "test-key"
os.environ["MAX_UPLOAD_BYTES"] = str(2 * 1024 * 1024)
os.environ["MAX_DECODED_PIXELS"] = str(4_000_000)

from fastapi.testclient import TestClient  # noqa: E402
from PIL import Image  # noqa: E402

from app import main  # noqa: E402
from app.images import ImageError, decode_image  # noqa: E402

AUTH = {"authorization": "Bearer test-key"}


class FakeEmbedder:
    model_name = "fake"
    revision = "0"
    dims = 4
    device = "cpu"

    def __init__(self):
        self.seen_sizes = []

    def preprocessing(self):
        return {}

    def embed(self, images):
        self.seen_sizes += [im.size for im in images]
        return [[0.5, 0.5, 0.5, 0.5] for _ in images]


def jpeg(w=100, h=80, color=(200, 30, 30), exif=False) -> bytes:
    img = Image.new("RGB", (w, h), color)
    buf = io.BytesIO()
    if exif:
        ex = Image.Exif()
        ex[0x0112] = 6  # orientation: rotate 90
        ex[0x8825] = {2: (22, 30, 0), 4: (88, 20, 0)}  # GPS lat/long
        img.save(buf, "JPEG", exif=ex)
    else:
        img.save(buf, "JPEG")
    return buf.getvalue()


@pytest.fixture()
def client():
    with TestClient(main.app) as c:
        main.state["embedder"] = FakeEmbedder()
        yield c


def test_health_reports_ready(client):
    assert client.get("/health").json() == {"status": "ok"}


def test_auth_required(client):
    assert client.post("/v1/embed/query", content=jpeg()).status_code == 401
    r = client.post("/v1/embed/query", content=jpeg(), headers={"authorization": "Bearer wrong"})
    assert r.status_code == 401 and r.json()["error"]["code"] == "unauthorized"
    assert client.get("/v1/info").status_code == 401


def test_query_embeds_a_jpeg(client):
    r = client.post("/v1/embed/query", content=jpeg(), headers=AUTH)
    assert r.status_code == 200
    body = r.json()
    assert body["dims"] == 4 and len(body["embedding"]) == 4


def test_rejects_non_images(client):
    r = client.post("/v1/embed/query", content=b"%PDF-1.7 not an image", headers=AUTH)
    assert r.status_code == 415 and r.json()["error"]["code"] == "unsupported_type"


def test_rejects_corrupt_jpeg(client):
    data = jpeg()[:200]  # truncated
    r = client.post("/v1/embed/query", content=data, headers=AUTH)
    assert r.status_code == 422 and r.json()["error"]["code"] == "malformed_image"


def test_rejects_oversized_upload(client):
    r = client.post("/v1/embed/query", content=b"\xff\xd8\xff" + b"0" * (3 * 1024 * 1024), headers=AUTH)
    assert r.status_code == 413 and r.json()["error"]["code"] == "payload_too_large"


def test_rejects_too_many_pixels(client):
    big = Image.new("RGB", (2500, 2500))  # 6.25 MP > 4 MP cap, small file
    buf = io.BytesIO()
    big.save(buf, "PNG")
    r = client.post("/v1/embed/query", content=buf.getvalue(), headers=AUTH)
    assert r.status_code == 413 and r.json()["error"]["code"] == "too_many_pixels"


def test_exif_orientation_applied_and_metadata_dropped():
    img = decode_image(jpeg(100, 80, exif=True), max_bytes=10**7, max_pixels=10**7, max_side=1024)
    assert img.size == (80, 100)  # rotated per EXIF
    assert not img.info and not img.getexif()  # no EXIF/GPS left


def test_large_photo_is_downscaled(client):
    fake = main.state["embedder"]
    client.post("/v1/embed/query", content=jpeg(1800, 1200), headers=AUTH)
    assert max(fake.seen_sizes[-1]) <= 1024


def test_batch_mixes_good_and_bad_items(client):
    good = base64.b64encode(jpeg()).decode()
    r = client.post(
        "/v1/embed/batch",
        json={"items": [{"id": "a", "data_b64": good}, {"id": "b", "data_b64": "!!!"}, {"id": "c", "data_b64": base64.b64encode(b"GIF89a").decode()}]},
        headers=AUTH,
    )
    assert r.status_code == 200
    items = {i["id"]: i for i in r.json()["items"]}
    assert "embedding" in items["a"]
    assert items["b"]["error"]["code"] == "bad_base64"
    assert items["c"]["error"]["code"] == "unsupported_type"


def test_model_unavailable_is_503(client):
    main.state["embedder"] = None
    assert client.get("/health").status_code == 503
    r = client.post("/v1/embed/query", content=jpeg(), headers=AUTH)
    assert r.status_code == 503 and r.json()["error"]["code"] == "model_unavailable"


class SlowEmbedder(FakeEmbedder):
    def __init__(self, seconds):
        super().__init__()
        self.seconds = seconds

    def embed(self, images):
        import time

        time.sleep(self.seconds)
        return super().embed(images)


def _override(name, value):
    """Settings is a frozen dataclass; tests swap one value and put it back."""
    old = getattr(main.settings, name)
    object.__setattr__(main.settings, name, value)
    return lambda: object.__setattr__(main.settings, name, old)


def test_inference_timeout_is_504(client):
    main.state["embedder"] = SlowEmbedder(1.0)
    restore = _override("inference_timeout_s", 0.2)
    try:
        r = client.post("/v1/embed/query", content=jpeg(), headers=AUTH)
    finally:
        restore()
    assert r.status_code == 504 and r.json()["error"]["code"] == "timeout"


def test_busy_when_every_slot_is_taken(client):
    restore = _override("queue_wait_s", 0.1)
    slots = main._slots
    # Hold every concurrency slot, as if other requests were mid-inference.
    held = slots._value
    slots._value = 0
    try:
        r = client.post("/v1/embed/query", content=jpeg(), headers=AUTH)
    finally:
        slots._value = held
        restore()
    assert r.status_code == 503 and r.json()["error"]["code"] == "busy"


def test_decode_rejects_mismatched_header():
    with pytest.raises(ImageError) as e:
        decode_image(b"\x89PNG\r\n\x1a\n" + b"garbage" * 10, max_bytes=10**6, max_pixels=10**6, max_side=512)
    assert e.value.code == "malformed_image"


@pytest.mark.model
def test_real_model_same_product_closer_than_different():
    """SigLIP 2 itself: a re-photographed (cropped, darker) copy of an image
    must be nearer to its original than an unrelated image is."""
    from PIL import ImageDraw, ImageEnhance

    from app.model import Embedder

    e = Embedder("google/siglip2-base-patch16-224", "75de2d55ec2d0b4efc50b3e9ad70dba96a7b2fa2")
    assert e.dims > 0

    def scene(seed: int) -> Image.Image:
        im = Image.new("RGB", (400, 400), (240, 240, 235))
        d = ImageDraw.Draw(im)
        if seed == 0:  # red mug-like shape
            d.rectangle((120, 120, 260, 300), fill=(200, 30, 30))
            d.ellipse((250, 160, 320, 240), outline=(200, 30, 30), width=18)
        else:  # green plant-like shape
            d.rectangle((170, 260, 230, 340), fill=(120, 70, 40))
            d.ellipse((110, 90, 290, 270), fill=(30, 140, 50))
        return im

    a, b = scene(0), scene(1)
    a_photo = ImageEnhance.Brightness(a.crop((60, 60, 360, 360))).enhance(0.7)
    va, vb, vq = e.embed([a, b, a_photo])
    dot = lambda x, y: sum(i * j for i, j in zip(x, y))
    assert abs(dot(va, va) - 1) < 1e-3  # normalised
    assert dot(vq, va) > dot(vq, vb)
