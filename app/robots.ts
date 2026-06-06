import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo";

// Role-gated panels, account, checkout, and API are kept out of every index —
// they're private or have no standalone search value.
const DISALLOW = ["/admin", "/seller", "/agent", "/b2b", "/account", "/checkout", "/api", "/login"];

// AI answer-engine crawlers (Generative Engine Optimization). Explicitly
// welcomed so Tweekart's catalog and policies can be cited by ChatGPT,
// Perplexity, Google AI Overviews, Claude, etc. Same access as normal bots.
const AI_BOTS = [
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "PerplexityBot",
  "Perplexity-User",
  "ClaudeBot",
  "anthropic-ai",
  "Claude-Web",
  "Google-Extended",
  "Applebot-Extended",
  "CCBot",
  "Bytespider",
  "Amazonbot",
  "Meta-ExternalAgent"
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: "*", allow: "/", disallow: DISALLOW },
      ...AI_BOTS.map(userAgent => ({ userAgent, allow: "/", disallow: DISALLOW }))
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL
  };
}
