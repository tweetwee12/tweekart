/**
 * The Android app offered on /download. Update these when a new build is
 * uploaded (`node _dbtools/upload-apk.mjs <apk> <version> <code>`) and
 * redeploy; /download/android always redirects to `apkKey` in the public R2
 * bucket, so links and QR codes printed elsewhere never change.
 *
 * Once the app is live on Google Play, replace this APK with Play's "signed,
 * universal APK" (Play Console → App bundle explorer → Downloads): it carries
 * Play's signature, so Play Protect recognises it and people who install from
 * the website can later update through Play.
 */
export const ANDROID_APP = {
  packageName: "com.tweekart.customer",
  playStoreUrl: "https://play.google.com/store/apps/details?id=com.tweekart.customer",
  /** False until the listing is approved and public — hides the Play button. */
  onPlayStore: false,
  version: "1.0.0",
  versionCode: 9,
  apkKey: "app/tweekart-1.0.0-9.apk",
  sizeBytes: 62413497,
  sha256: "0cba1674d0ddc9da1a83756375f2f53c8fae4a0e2eff4ff06f5e730f940aa97b",
  minAndroid: "Android 8.0"
} as const;
