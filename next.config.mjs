import withSerwist from "@serwist/next";

/** @type {import('next').NextConfig} */

// Public product images / banners are served from the R2 public bucket's
// public base URL (r2.dev or a custom domain) — allow next/image to optimize
// from that host.
const publicAssetHost = (() => {
  try {
    return process.env.R2_PUBLIC_BASE_URL ? new URL(process.env.R2_PUBLIC_BASE_URL).hostname : null;
  } catch {
    return null;
  }
})();

const nextConfig = {
  // firebase-admin (via jwks-rsa → jose) is ESM-incompatible when webpack bundles
  // it — bundling emits a require() of jose's ESM build and crashes with
  // ERR_REQUIRE_ESM at runtime. Externalizing it makes Node load it from
  // node_modules with correct CJS/ESM resolution. Only the phone-verify route
  // uses it (lazily); see features/checkout/phone.ts.
  serverExternalPackages: ["firebase-admin"],
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "**.r2.cloudflarestorage.com" },
      { protocol: "https", hostname: "**.r2.dev" },
      { protocol: "https", hostname: "**.supabase.co" },
      { protocol: "https", hostname: "**.unsplash.com" },
      { protocol: "https", hostname: "picsum.photos" },
      { protocol: "https", hostname: "upload.wikimedia.org" },
      ...(publicAssetHost ? [{ protocol: "https", hostname: publicAssetHost }] : [])
    ]
  }
};

// PWA service worker (app/sw.ts -> public/sw.js). Disabled outside
// production: the webpack InjectManifest plugin doesn't support Turbopack,
// which `npm run dev` uses (see @serwist/next's own dev warning) — `npm run
// build && npm start` is how to actually exercise the service worker locally.
const withPWA = withSerwist({
  swSrc: "app/sw.ts",
  swDest: "public/sw.js",
  disable: process.env.NODE_ENV !== "production"
});

export default withPWA(nextConfig);
