import "server-only";

/**
 * Search by photo — server settings (env; see services/image-search/README.md).
 * The inference service URL and key never reach the browser.
 */
export const imageSearchConfig = {
  /** Kill switch for the upload API and the indexer. */
  enabled: process.env.IMAGE_SEARCH_ENABLED === "1",
  serviceUrl: (process.env.IMAGE_SEARCH_SERVICE_URL ?? "").replace(/\/$/, ""),
  apiKey: process.env.IMAGE_SEARCH_API_KEY ?? "",
  /** Must equal the service's MODEL_VERSION; every embedding is tagged with it. */
  modelVersion: process.env.IMAGE_SEARCH_MODEL_VERSION ?? "siglip2_b16_224_r75de2d5",
  /**
   * Optional floor on cosine similarity. Unset = no cutoff (results are always
   * labelled "Similar products"). Set it only from a calibration run on real
   * Tweekart photos: `node scripts/image-search-calibrate.mjs`.
   */
  minSimilarity: process.env.IMAGE_SEARCH_MIN_SIMILARITY ? Number(process.env.IMAGE_SEARCH_MIN_SIMILARITY) : null,
  /** Catalogue images are fetched only from these hosts (https). Default: the public R2 bucket. */
  allowedImageHosts: (process.env.IMAGE_SEARCH_ALLOWED_IMAGE_HOSTS ?? hostOf(process.env.R2_PUBLIC_BASE_URL))
    .split(",")
    .map(h => h.trim().toLowerCase())
    .filter(Boolean),
  maxUploadBytes: 6 * 1024 * 1024,
  queryTimeoutMs: 20_000,
  batchTimeoutMs: 110_000,
  /** Uploads per window: guests by hashed IP, signed-in customers by account. */
  rateLimit: { windowS: 600, guest: 10, user: 30 }
};

function hostOf(url: string | undefined): string {
  try {
    return url ? new URL(url).hostname : "";
  } catch {
    return "";
  }
}

export function isImageSearchConfigured(): boolean {
  return imageSearchConfig.enabled && !!imageSearchConfig.serviceUrl && !!imageSearchConfig.apiKey;
}
