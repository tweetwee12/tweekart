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
  versionCode: 10,
  apkKey: "app/tweekart-1.0.0-10.apk",
  sizeBytes: 62413501,
  sha256: "5a6314ff84acea1a17fb4d70dd2ad91608c7c6d1182cfa25673ceef7a100b4f8",
  minAndroid: "Android 8.0"
} as const;
