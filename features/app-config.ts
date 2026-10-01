/**
 * Remote configuration for the Flutter app (GET /api/v1/app/config): update
 * prompts and feature flags. Changing a value here and deploying reaches every
 * installed app on its next launch — no app release.
 *
 * Versions are Android versionCodes (tweekart-flutter/pubspec.yaml `+N`).
 */
export const APP_CONFIG = {
  android: {
    /** Newest build on Google Play — older builds see a dismissible "Update available". */
    latest_version_code: 3,
    /**
     * Oldest build still allowed to run. Raise it only when older builds would
     * do real harm (e.g. a broken payment flow): they get a blocking "Update
     * required" screen.
     */
    min_supported_version_code: 3,
    store_url: "https://play.google.com/store/apps/details?id=com.tweekart.customer",
    update_message: "A new version of Tweekart is available with fixes and improvements."
  },
  /** Gradual switches for app features; the app treats a missing flag as false. */
  flags: {
    enable_cod: true,
    enable_reviews: true,
    enable_wishlist: true,
    enable_coupons: true,
    // Search by photo (features/image-search): on only where the server has
    // the inference service configured, so the app never shows a dead button.
    image_search: process.env.IMAGE_SEARCH_ENABLED === "1" && !!process.env.IMAGE_SEARCH_SERVICE_URL
  } as Record<string, boolean>
} as const;
