// "Show all products on the home page" — one switch in the admin CMS.
//
// When it is on, the homepage drops the curated middle of the page (category
// strip, product rails, flash sale, brand spotlight, testimonials, service
// highlights) and renders its BANNER sections followed by a single
// infinite-scroll grid of every live product. Nothing is deleted: the hidden
// sections stay in cms_sections exactly as they were, so turning the switch
// off brings the curated homepage back untouched.
//
// The switch is stored as a config row in cms_sections (surface 'home',
// kind 'home_mode') rather than a settings table so it travels with the rest
// of the CMS and is audit-logged by the same routes. It is NOT a rendered
// section — getHomePage() filters this kind out of the section list.
//
// No "server-only" here: the admin editor and the feed are client components.

import type { HomeModePayload } from "./types";

export const HOME_MODE_KIND = "home_mode";
export const HOME_MODE_SLOT = "home_mode";

// The kinds that survive the switch: the banners and the category tiles.
//
// The tiles stay because they are how a shopper gets *out* of the feed — with
// the rails gone they are the only way to reach a category from the home page.
// What the switch replaces is the curated merchandising: the per-category
// product rails, flash sale, brands, testimonials and the service strip.
export const KEPT_KINDS: readonly string[] = ["hero", "dual_banner", "category_strip"];

export function isKeptKind(kind: string): boolean {
  return KEPT_KINDS.includes(kind);
}

// Products per scroll: 50 rendered with the page, then 50 more each time the
// shopper reaches the end of the grid.
export const ALL_PRODUCTS_PAGE_SIZE = 50;

export const DEFAULT_ALL_PRODUCTS_TITLE = "All products";

// Newest first by default. Ordered by rating ("relevance") the feed reads as an
// arbitrary mix — nothing on screen explains why a plant sits above a phone —
// whereas newest-first makes the home page a feed of what just arrived, and
// gives a new listing its turn at the top.
export const HOME_MODE_DEFAULT: HomeModePayload = {
  enabled: false,
  title: DEFAULT_ALL_PRODUCTS_TITLE,
  sort: "newest"
};

// A payload read back from the DB is untrusted JSON — normalise it so both the
// storefront and the admin editor read the same defaults from a partial,
// legacy or missing row.
export function normalizeHomeMode(payload: unknown): HomeModePayload {
  const p = (payload ?? {}) as Partial<HomeModePayload>;
  const title = typeof p.title === "string" ? p.title.trim() : "";
  return {
    enabled: p.enabled === true,
    title: title || DEFAULT_ALL_PRODUCTS_TITLE,
    // Anything but an explicit "relevance" reads as newest — including the
    // rows seeded before newest became the default.
    sort: p.sort === "relevance" ? "relevance" : "newest"
  };
}
