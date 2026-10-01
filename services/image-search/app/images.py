"""Safe image decoding for customer photos and catalogue images.

Only JPEG, PNG and WebP are accepted, recognised by their leading bytes (the
declared content type is not trusted). The decoded size is capped before any
pixels are loaded, the EXIF orientation is applied, and the result is a plain
RGB pixel buffer: EXIF, GPS/location and every other piece of metadata are
dropped with the original bytes and never written anywhere.
"""

from __future__ import annotations

import io
import warnings

from PIL import Image, ImageOps

# Pillow's own decompression-bomb guard, as a hard error rather than a warning.
warnings.simplefilter("error", Image.DecompressionBombWarning)


class ImageError(Exception):
    """A client-side problem with the image; `code` goes back in the response."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


def sniff_format(data: bytes) -> str | None:
    if data[:3] == b"\xff\xd8\xff":
        return "JPEG"
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "PNG"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "WEBP"
    return None


def decode_image(data: bytes, *, max_bytes: int, max_pixels: int, max_side: int) -> Image.Image:
    if not data:
        raise ImageError("empty", "No image data.")
    if len(data) > max_bytes:
        raise ImageError("payload_too_large", f"Image is larger than {max_bytes // (1024 * 1024)} MB.")
    fmt = sniff_format(data)
    if fmt is None:
        raise ImageError("unsupported_type", "Only JPEG, PNG and WebP images are supported.")

    Image.MAX_IMAGE_PIXELS = max_pixels
    try:
        # 1. Header only: format and dimensions, before any pixel is decoded.
        with Image.open(io.BytesIO(data)) as probe:
            if probe.format != fmt:
                raise ImageError("unsupported_type", "The file contents do not match a supported image type.")
            w, h = probe.size
            if w <= 0 or h <= 0:
                raise ImageError("malformed_image", "The image has no pixels.")
            if w * h > max_pixels:
                raise ImageError("too_many_pixels", "The image has too many pixels.")
            probe.verify()  # structural check; the object is unusable afterwards
        # 2. Decode for real (verify() requires a fresh open).
        with Image.open(io.BytesIO(data)) as img:
            img.seek(0)  # animated WebP/PNG: first frame only
            img.load()
            img = ImageOps.exif_transpose(img)  # honour camera orientation, then forget EXIF
            if img.mode != "RGB":
                img = img.convert("RGBA").convert("RGB") if img.mode in ("P", "LA", "RGBA") else img.convert("RGB")
            img.thumbnail((max_side, max_side), Image.Resampling.BILINEAR)
            # A fresh image with pixels only: no info dict, no EXIF, no ICC.
            clean = Image.new("RGB", img.size)
            clean.paste(img)
            return clean
    except ImageError:
        raise
    except (Image.DecompressionBombError, Image.DecompressionBombWarning):
        raise ImageError("too_many_pixels", "The image has too many pixels.")
    except Exception:
        # Truncated or corrupt data, unsupported sub-format, etc. The details
        # can contain parts of the file, so they are not echoed back or logged.
        raise ImageError("malformed_image", "The image could not be read.")
