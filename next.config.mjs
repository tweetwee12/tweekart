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
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "**.r2.cloudflarestorage.com" },
      { protocol: "https", hostname: "**.r2.dev" },
      { protocol: "https", hostname: "**.supabase.co" },
      { protocol: "https", hostname: "**.unsplash.com" },
      { protocol: "https", hostname: "picsum.photos" },
      ...(publicAssetHost ? [{ protocol: "https", hostname: publicAssetHost }] : [])
    ]
  }
};

export default nextConfig;
