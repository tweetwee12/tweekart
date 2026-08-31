// Shared limits for product image/video uploads — seller, agent, and admin
// surfaces all funnel through these (see ProductForm and the three
// products/upload-url routes).
export const MAX_PRODUCT_IMAGES = 10;
export const MAX_PRODUCT_VIDEOS = 2;
export const MAX_PRODUCT_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_PRODUCT_VIDEO_BYTES = 5 * 1024 * 1024; // 5 MB

export const PRODUCT_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const PRODUCT_VIDEO_TYPES = ["video/mp4", "video/webm", "video/quicktime"];

export type ProductMediaKind = "image" | "video";

// Classifies an upload by content-type and checks it against that kind's size
// cap. Images and videos share one upload endpoint per surface, so this is
// the single place both branches agree on limits.
export function classifyProductMedia(
  contentType: string,
  size: number
): { ok: true; kind: ProductMediaKind } | { ok: false; reason: "unsupported_type" | "too_large" } {
  if (PRODUCT_IMAGE_TYPES.includes(contentType)) {
    if (!Number.isFinite(size) || size <= 0 || size > MAX_PRODUCT_IMAGE_BYTES) return { ok: false, reason: "too_large" };
    return { ok: true, kind: "image" };
  }
  if (PRODUCT_VIDEO_TYPES.includes(contentType)) {
    if (!Number.isFinite(size) || size <= 0 || size > MAX_PRODUCT_VIDEO_BYTES) return { ok: false, reason: "too_large" };
    return { ok: true, kind: "video" };
  }
  return { ok: false, reason: "unsupported_type" };
}
