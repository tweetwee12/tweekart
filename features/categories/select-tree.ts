// Two-level option tree for the product-form category selects.
//
// There are two taxonomies in this app and they are NOT the same thing:
//   * the real `categories` table — what products.category_id, commission and
//     category_attributes key off, and what admin Category Management writes;
//   * the CMS taxonomy JSON (features/categories/taxonomy.ts) — display-only
//     grouping for the /categories mobile browse page.
//
// The product forms used to drive their "Parent category" select purely off the
// CMS taxonomy, so a category an admin created in Category Management was
// unreachable unless its slug happened to collide with a hardcoded taxonomy sub
// (everything else was swallowed by the Electronics catch-all). This builder
// makes the real table the source of truth and keeps the taxonomy only as a
// grouping hint, guaranteeing every category row is selectable exactly once.

import type { MainCategory } from "./taxonomy";

export type CategoryOption = { slug: string; name: string; parent_slug?: string | null };
export type CategoryGroup = { slug: string; name: string; subs: { slug: string; name: string }[] };

/** Group slug for real categories no parent claims. Never a real category slug. */
export const OTHER_PARENT_SLUG = "__other__";

/**
 * Build the parent → sub option tree.
 *
 * Order of claim (a category appears under exactly one parent):
 *  1. A top-level row that has children of its own is a real admin-made parent;
 *     it lists its children plus itself (products can sit on the parent row).
 *  2. A CMS taxonomy main claims the still-unclaimed top-level rows whose slug
 *     it lists as a sub — this is what keeps Electronics, Fashion & Lifestyle,
 *     etc. looking the way they do today.
 *  3. Whatever is left lands in "Other categories" so nothing is unreachable.
 *
 * Display order is taxonomy mains first (the familiar list), then admin-made
 * parents A-Z, then "Other categories" last.
 */
export function buildCategoryGroups(categories: CategoryOption[], taxonomy: MainCategory[]): CategoryGroup[] {
  const childrenOf = new Map<string, CategoryOption[]>();
  for (const c of categories) {
    if (!c.parent_slug) continue;
    childrenOf.set(c.parent_slug, [...(childrenOf.get(c.parent_slug) ?? []), c]);
  }
  const topLevel = categories.filter(c => !c.parent_slug);
  const bySlug = new Map(topLevel.map(c => [c.slug, c]));
  const claimed = new Set<string>();

  // Claim in precedence order — a real parent/child link beats a taxonomy hint.
  const adminGroups: CategoryGroup[] = [];
  for (const parent of topLevel) {
    const kids = childrenOf.get(parent.slug) ?? [];
    if (kids.length === 0) continue;
    adminGroups.push({
      slug: parent.slug,
      name: parent.name,
      subs: [{ slug: parent.slug, name: `${parent.name} (all)` }, ...kids.map(k => ({ slug: k.slug, name: k.name }))]
    });
    claimed.add(parent.slug);
    for (const k of kids) claimed.add(k.slug);
  }
  adminGroups.sort((a, b) => a.name.localeCompare(b.name));

  const taxonomyGroups: CategoryGroup[] = [];
  for (const main of taxonomy) {
    const subs = main.subs
      .map(s => bySlug.get(s.slug))
      .filter((c): c is CategoryOption => !!c && !claimed.has(c.slug))
      .map(c => ({ slug: c.slug, name: c.name }));
    if (subs.length === 0) continue;
    taxonomyGroups.push({ slug: main.slug, name: main.name, subs });
    for (const s of subs) claimed.add(s.slug);
  }

  const rest = topLevel.filter(c => !claimed.has(c.slug)).map(c => ({ slug: c.slug, name: c.name }));
  const otherGroups: CategoryGroup[] =
    rest.length > 0 ? [{ slug: OTHER_PARENT_SLUG, name: "Other categories", subs: rest }] : [];

  return [...taxonomyGroups, ...adminGroups, ...otherGroups];
}

/** Which group holds `categorySlug` — "" when it's empty or no longer exists. */
export function parentGroupOf(groups: CategoryGroup[], categorySlug: string): string {
  if (!categorySlug) return "";
  for (const g of groups) if (g.subs.some(s => s.slug === categorySlug)) return g.slug;
  return "";
}
