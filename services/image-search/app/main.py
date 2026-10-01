"""Tweekart image-search inference service (FastAPI).

Embeds images with SigLIP 2. It never fetches URLs, never stores images and
never logs image bytes or metadata; the website sends bytes, gets vectors.

  GET  /health            liveness/readiness (public, no details)
  GET  /v1/info           model, revision, version, dims, preprocessing   (auth)
  GET  /v1/metrics        counters and latency percentiles                 (auth)
  POST /v1/embed/query    one customer photo (raw image body) -> embedding (auth)
  POST /v1/embed/batch    catalogue images (JSON, base64) -> embeddings   (auth)

Errors are JSON: {"error": {"code": "...", "message": "..."}}.
"""

from __future__ import annotations

import asyncio
import base64
import binascii
import hmac
import logging
import os
import time
from collections import deque
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from .config import settings
from .images import ImageError, decode_image

log = logging.getLogger("image_search")
logging.basicConfig(level=os.environ.get("LOG_LEVEL", "INFO"), format='{"level":"%(levelname)s","msg":%(message)s}')


def _jlog(level: int, event: str, **fields: Any) -> None:
    import json

    log.log(level, json.dumps({"event": event, **fields}))


class Metrics:
    def __init__(self) -> None:
        self.counts: dict[str, int] = {}
        self.latency: dict[str, deque[float]] = {}
        self.inflight = 0

    def count(self, key: str) -> None:
        self.counts[key] = self.counts.get(key, 0) + 1

    def observe(self, key: str, seconds: float) -> None:
        self.latency.setdefault(key, deque(maxlen=500)).append(seconds)

    def snapshot(self) -> dict[str, Any]:
        def pct(xs: list[float], p: float) -> float | None:
            if not xs:
                return None
            xs = sorted(xs)
            return round(xs[min(len(xs) - 1, int(p * len(xs)))] * 1000, 1)

        return {
            "counts": dict(self.counts),
            "inflight": self.inflight,
            "latency_ms": {k: {"p50": pct(list(v), 0.5), "p95": pct(list(v), 0.95), "n": len(v)} for k, v in self.latency.items()},
        }


metrics = Metrics()
state: dict[str, Any] = {"embedder": None, "error": None}
_slots: asyncio.Semaphore | None = None


def _error(status: int, code: str, message: str) -> JSONResponse:
    metrics.count(f"error.{code}")
    return JSONResponse({"error": {"code": code, "message": message}}, status_code=status)


@asynccontextmanager
async def lifespan(app: FastAPI):
    global _slots
    _slots = asyncio.Semaphore(settings.max_concurrency)
    if not settings.api_key:
        _jlog(logging.WARNING, "no_api_key", note="INFERENCE_API_KEY is empty: every authenticated call is refused")
    if os.environ.get("SKIP_MODEL_LOAD") != "1":  # tests inject a fake embedder
        try:
            from .model import Embedder

            state["embedder"] = Embedder(settings.model_name, settings.model_revision, settings.device, settings.torch_threads)
            e = state["embedder"]
            _jlog(logging.INFO, "model_loaded", model=e.model_name, revision=e.revision, dims=e.dims, device=str(e.device), seconds=round(e.load_seconds, 1))
        except Exception as exc:  # stay up and report unhealthy instead of crash-looping
            state["error"] = type(exc).__name__
            _jlog(logging.ERROR, "model_load_failed", error=type(exc).__name__)
    yield


app = FastAPI(title="Tweekart image search", version="1.0.0", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


def _authorized(request: Request) -> bool:
    if not settings.api_key:
        return False
    header = request.headers.get("authorization", "")
    token = header[7:] if header.lower().startswith("bearer ") else ""
    return hmac.compare_digest(token.encode(), settings.api_key.encode())


async def _run(fn, *args, timeout: float):
    """Run blocking inference in a worker thread, bounded by a concurrency slot and a timeout."""
    assert _slots is not None
    try:
        await asyncio.wait_for(_slots.acquire(), timeout=settings.queue_wait_s)
    except asyncio.TimeoutError:
        raise _Busy()
    metrics.inflight += 1
    try:
        return await asyncio.wait_for(run_in_threadpool(fn, *args), timeout=timeout)
    finally:
        metrics.inflight -= 1
        _slots.release()


class _Busy(Exception):
    pass


@app.get("/health")
async def health() -> JSONResponse:
    ok = state["embedder"] is not None
    return JSONResponse({"status": "ok" if ok else "unavailable"}, status_code=200 if ok else 503)


@app.get("/v1/info")
async def info(request: Request) -> JSONResponse:
    if not _authorized(request):
        return _error(401, "unauthorized", "Missing or wrong service token.")
    e = state["embedder"]
    if e is None:
        return _error(503, "model_unavailable", "The model is not loaded.")
    return JSONResponse(
        {
            "model_name": e.model_name,
            "revision": e.revision,
            "version": settings.model_version,
            "dims": e.dims,
            "device": str(e.device),
            "preprocessing": e.preprocessing(),
            "limits": {
                "max_upload_bytes": settings.max_upload_bytes,
                "max_decoded_pixels": settings.max_decoded_pixels,
                "max_batch": settings.max_batch,
            },
        }
    )


@app.get("/v1/metrics")
async def get_metrics(request: Request) -> JSONResponse:
    if not _authorized(request):
        return _error(401, "unauthorized", "Missing or wrong service token.")
    return JSONResponse(metrics.snapshot())


@app.post("/v1/embed/query")
async def embed_query(request: Request) -> JSONResponse:
    t0 = time.perf_counter()
    metrics.count("query.requests")
    if not _authorized(request):
        return _error(401, "unauthorized", "Missing or wrong service token.")
    e = state["embedder"]
    if e is None:
        return _error(503, "model_unavailable", "The model is not loaded.")
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > settings.max_upload_bytes:
        return _error(413, "payload_too_large", "Image is too large.")

    # Read with a hard cap, whatever Content-Length said.
    body = bytearray()
    async for chunk in request.stream():
        body.extend(chunk)
        if len(body) > settings.max_upload_bytes:
            return _error(413, "payload_too_large", "Image is too large.")

    try:
        img = await run_in_threadpool(
            decode_image, bytes(body), max_bytes=settings.max_upload_bytes, max_pixels=settings.max_decoded_pixels, max_side=settings.max_side
        )
    except ImageError as err:
        return _error(415 if err.code == "unsupported_type" else 413 if err.code in ("payload_too_large", "too_many_pixels") else 422, err.code, err.message)
    finally:
        body.clear()  # drop the raw bytes (and any metadata in them) immediately

    try:
        vec = (await _run(e.embed, [img], timeout=settings.inference_timeout_s))[0]
    except _Busy:
        return _error(503, "busy", "The service is busy; try again shortly.")
    except asyncio.TimeoutError:
        return _error(504, "timeout", "Embedding took too long.")
    except Exception as exc:
        # Exception type and image size only — never the image or its metadata.
        _jlog(logging.ERROR, "query_failed", error=type(exc).__name__, size=list(img.size))
        return _error(500, "internal", "Embedding failed.")
    finally:
        del img

    took = time.perf_counter() - t0
    metrics.observe("query", took)
    metrics.count("query.ok")
    return JSONResponse({"version": settings.model_version, "dims": len(vec), "embedding": vec, "took_ms": round(took * 1000, 1)})


class BatchItem(BaseModel):
    id: str = Field(min_length=1, max_length=200)
    data_b64: str


class BatchRequest(BaseModel):
    items: list[BatchItem]


@app.post("/v1/embed/batch")
async def embed_batch(request: Request, payload: BatchRequest) -> JSONResponse:
    t0 = time.perf_counter()
    metrics.count("batch.requests")
    if not _authorized(request):
        return _error(401, "unauthorized", "Missing or wrong service token.")
    e = state["embedder"]
    if e is None:
        return _error(503, "model_unavailable", "The model is not loaded.")
    if not payload.items or len(payload.items) > settings.max_batch:
        return _error(400, "bad_batch", f"Send between 1 and {settings.max_batch} images.")

    results: dict[str, dict[str, Any]] = {}
    images, ids = [], []
    total = 0
    for item in payload.items:
        try:
            data = base64.b64decode(item.data_b64, validate=True)
        except (binascii.Error, ValueError):
            results[item.id] = {"id": item.id, "error": {"code": "bad_base64", "message": "Not valid base64."}}
            continue
        total += len(data)
        if total > settings.max_batch_bytes:
            return _error(413, "payload_too_large", "Batch is too large.")
        try:
            img = await run_in_threadpool(
                decode_image, data, max_bytes=settings.max_catalog_bytes, max_pixels=settings.max_catalog_decoded_pixels, max_side=settings.max_side
            )
        except ImageError as err:
            results[item.id] = {"id": item.id, "error": {"code": err.code, "message": err.message}}
            continue
        images.append(img)
        ids.append(item.id)

    if images:
        try:
            vecs = await _run(e.embed, images, timeout=settings.batch_timeout_s)
        except _Busy:
            return _error(503, "busy", "The service is busy; try again shortly.")
        except asyncio.TimeoutError:
            return _error(504, "timeout", "Embedding took too long.")
        except Exception as exc:
            _jlog(logging.ERROR, "batch_failed", error=type(exc).__name__, size=len(images))
            return _error(500, "internal", "Embedding failed.")
        for i, v in zip(ids, vecs):
            results[i] = {"id": i, "embedding": v}

    took = time.perf_counter() - t0
    metrics.observe("batch", took)
    metrics.count("batch.ok")
    return JSONResponse({"version": settings.model_version, "dims": e.dims, "items": [results[i.id] for i in payload.items if i.id in results], "took_ms": round(took * 1000, 1)})
