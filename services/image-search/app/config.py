"""Settings, all from environment variables (see .env.example). No secrets in code."""

from __future__ import annotations

import os
from dataclasses import dataclass


def _int(name: str, default: int) -> int:
    raw = os.environ.get(name)
    return int(raw) if raw not in (None, "") else default


def _float(name: str, default: float) -> float:
    raw = os.environ.get(name)
    return float(raw) if raw not in (None, "") else default


@dataclass(frozen=True)
class Settings:
    # The embedding space. Catalogue and customer photos MUST use the same
    # model + revision + preprocessing; the version tag is what the database
    # stores next to every embedding (image_index_models.version).
    model_name: str = os.environ.get("MODEL_NAME", "google/siglip2-base-patch16-224")
    model_revision: str = os.environ.get("MODEL_REVISION", "75de2d55ec2d0b4efc50b3e9ad70dba96a7b2fa2")
    model_version: str = os.environ.get("MODEL_VERSION", "siglip2_b16_224_r75de2d5")
    # "cpu" for development, "cuda" (or "cuda:0") on a GPU host, "auto" = cuda if available.
    device: str = os.environ.get("DEVICE", "cpu")

    # Service-to-service authentication: Bearer token shared with the website.
    api_key: str = os.environ.get("INFERENCE_API_KEY", "")

    # Input limits.
    max_upload_bytes: int = _int("MAX_UPLOAD_BYTES", 8 * 1024 * 1024)
    max_decoded_pixels: int = _int("MAX_DECODED_PIXELS", 40_000_000)
    # Catalogue images come only from our own storage (the website fetches them
    # from allow-listed hosts), and some seller photos are very large.
    max_catalog_decoded_pixels: int = _int("MAX_CATALOG_DECODED_PIXELS", 100_000_000)
    max_catalog_bytes: int = _int("MAX_CATALOG_BYTES", 12 * 1024 * 1024)
    # Photos are shrunk to this longest side before preprocessing (the model
    # itself sees 224x224); keeps memory bounded for huge camera images.
    max_side: int = _int("MAX_SIDE", 1024)
    max_batch: int = _int("MAX_BATCH", 32)
    max_batch_bytes: int = _int("MAX_BATCH_BYTES", 48 * 1024 * 1024)

    # Concurrency and time limits.
    max_concurrency: int = _int("MAX_CONCURRENCY", 2)
    queue_wait_s: float = _float("QUEUE_WAIT_S", 5.0)
    inference_timeout_s: float = _float("INFERENCE_TIMEOUT_S", 20.0)
    batch_timeout_s: float = _float("BATCH_TIMEOUT_S", 120.0)
    torch_threads: int = _int("TORCH_THREADS", 0)  # 0 = PyTorch default


settings = Settings()
