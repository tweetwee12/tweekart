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
  // The GSTR-8 workbook route fills the GST portal's own .xlsm template, read
  // from disk at runtime; this makes sure the file ships with that function.
  outputFileTracingIncludes: {
    "/api/admin/gst/workbook": ["./lib/gstr8/template/*.xlsm"]
  },
  // /api/v1/* is the versioned contract the Flutter app calls. It maps onto
  // today's /api/* routes; a real file under app/api/v1/ wins over this
  // rewrite (afterFiles), so when an /api route has to change incompatibly,
  // pin the old behaviour for installed apps by adding its v1 file first.
  async rewrites() {
    return { beforeFiles: [], afterFiles: [{ source: "/api/v1/:path*", destination: "/api/:path*" }], fallback: [] };
  },
  images: {
    // Vercel's Image Optimization API is metered and the account has exhausted
    // its included quota (requests now 402 "OPTIMIZED_IMAGE_REQUEST_PAYMENT_REQUIRED"),
    // which was breaking every product image sitewide — including real seller
    // uploads that are valid, reachable URLs. Bypassing the optimizer serves
    // images unresized/unconverted directly from their origin (R2/Unsplash/etc)
    // instead of failing outright. Revisit (remove this line) once the Vercel
    // plan/quota is sorted out, to restore automatic resize + WebP/AVIF.
    unoptimized: true,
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

export default nextConfig;
