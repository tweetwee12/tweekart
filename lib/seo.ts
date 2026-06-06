// Canonical site origin for absolute URLs in metadata, sitemap, and JSON-LD.
// NEXT_PUBLIC_SITE_URL is set in Vercel; fall back to the prod domain.
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://tweekart.com").replace(/\/$/, "");
export const SITE_NAME = "Tweekart";

export function absoluteUrl(path = "/"): string {
  return `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}

// Title-cases a slug for human-readable fallbacks ("gaming-laptops" -> "Gaming Laptops").
export function titleizeSlug(slug: string): string {
  return slug
    .split("-")
    .filter(Boolean)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}
