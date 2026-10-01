"""SigLIP 2 image embeddings.

The model and its image processor are loaded once per worker process, pinned
to `model_revision`, put in eval mode and run under torch.inference_mode().
Features come from the model's image-feature interface (get_image_features),
are L2-normalised, and so compare by cosine similarity == dot product. The
vector size is read from the model's actual output at startup, never assumed.
"""

from __future__ import annotations

import threading
import time

import torch
from PIL import Image
from transformers import AutoImageProcessor, AutoModel


class Embedder:
    def __init__(self, model_name: str, revision: str, device: str = "cpu", torch_threads: int = 0):
        if torch_threads > 0:
            torch.set_num_threads(torch_threads)
        if device == "auto":
            device = "cuda" if torch.cuda.is_available() else "cpu"
        self.device = torch.device(device)
        self.model_name = model_name
        self.revision = revision

        t0 = time.perf_counter()
        # use_fast=False pinned: the "fast" processor resizes slightly
        # differently, and catalogue and query embeddings must come from the
        # exact same preprocessing. Changing this needs a new MODEL_VERSION.
        self.processor = AutoImageProcessor.from_pretrained(model_name, revision=revision, use_fast=False)
        self.model = AutoModel.from_pretrained(model_name, revision=revision)
        self.model.eval()
        self.model.to(self.device)
        # Half precision only on GPU; CPU stays float32.
        if self.device.type == "cuda":
            self.model.half()
        self._lock = threading.Lock()

        # Probe: the embedding size is whatever the model actually outputs.
        probe = self.embed([Image.new("RGB", (64, 64), (127, 127, 127))])
        self.dims = len(probe[0])
        self.load_seconds = time.perf_counter() - t0

    def preprocessing(self) -> dict:
        p = self.processor
        return {
            "processor": type(p).__name__,
            "use_fast": False,
            "size": getattr(p, "size", None),
            "resample": int(getattr(p, "resample", -1)) if getattr(p, "resample", None) is not None else None,
            "image_mean": list(getattr(p, "image_mean", []) or []),
            "image_std": list(getattr(p, "image_std", []) or []),
            "do_rescale": getattr(p, "do_rescale", None),
            "do_normalize": getattr(p, "do_normalize", None),
            "client_side": "RGB, EXIF orientation applied, longest side <= MAX_SIDE",
            "normalized": "l2",
        }

    @torch.inference_mode()
    def embed(self, images: list[Image.Image]) -> list[list[float]]:
        if not images:
            return []
        inputs = self.processor(images=images, return_tensors="pt")
        pixel_values = inputs["pixel_values"].to(self.device)
        if self.device.type == "cuda":
            pixel_values = pixel_values.half()
        # One forward pass at a time per worker: PyTorch already parallelises
        # inside an op, and interleaving requests only adds memory pressure.
        with self._lock:
            feats = self.model.get_image_features(pixel_values=pixel_values)
        feats = feats.float()
        feats = torch.nn.functional.normalize(feats, p=2, dim=-1)
        return feats.cpu().tolist()
