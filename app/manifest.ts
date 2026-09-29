import type { MetadataRoute } from "next";
import { SITE_NAME } from "@/lib/seo";

// Drives the "Add to Home Screen" / installability prompt for the customer
// storefront. Next.js serves this at /manifest.webmanifest and auto-links it
// from the root layout. There's no clean way to scope the manifest link to
// only the storefront route groups (customer pages like /products, /category,
// /checkout live as top-level app/ folders, not all under one shared layout —
// see CLAUDE.md), so this applies site-wide; what actually keeps PWA behavior
// storefront-only is the service worker's runtime caching rules (app/sw.ts),
// which explicitly pass through /admin, /seller, /agent, /b2b uncached.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${SITE_NAME} — Online Shopping Platform`,
    short_name: SITE_NAME,
    description: "India's online shopping platform — get all your favorite products in one place, from sellers across India, with tracked delivery and easy returns.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait-primary",
    background_color: "#F7F8FA",
    theme_color: "#0E2131",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }
    ]
  };
}
