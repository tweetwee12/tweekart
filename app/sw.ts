import { defaultCache } from "@serwist/next/worker";
import { NetworkOnly, Serwist } from "serwist";
import type { PrecacheEntry, RuntimeCaching, SerwistGlobalConfig } from "serwist";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}
declare const self: ServiceWorkerGlobalScope;

// Internal staff panels (admin/seller/agent/b2b) are never intercepted or
// cached — they're auth-gated dashboards where stale data would actively
// mislead someone, unlike the public storefront. This rule runs first;
// Serwist uses the first matching route, so everything under these prefixes
// always goes straight to the network regardless of what defaultCache below
// would otherwise do with it.
const INTERNAL_PANEL_PREFIXES = ["/admin", "/seller", "/agent", "/b2b"];

const runtimeCaching: RuntimeCaching[] = [
  {
    matcher: ({ url, sameOrigin }) => sameOrigin && INTERNAL_PANEL_PREFIXES.some((p) => url.pathname.startsWith(p)),
    handler: new NetworkOnly()
  },
  // defaultCache is @serwist/next's Next.js-tuned strategy set: RSC/HTML
  // pages get NetworkFirst (fresh when online, last-seen copy when not),
  // static assets/images get CacheFirst/StaleWhileRevalidate, and GET-only
  // API routes get a 10s-timeout NetworkFirst — mutating requests (POST/PUT
  // add-to-cart, checkout, payments) are method-scoped out of every rule
  // here, so the service worker never intercepts them; they hit the network
  // exactly as if there were no service worker at all.
  ...defaultCache
];

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching,
  fallbacks: {
    entries: [
      {
        url: "/offline",
        matcher: ({ request }) => request.destination === "document"
      }
    ]
  }
});

serwist.addEventListeners();
