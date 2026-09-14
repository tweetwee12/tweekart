/**
 * Clothing, footwear and accessory size scales for the product form.
 *
 * A garment's sizes are not one list. A t-shirt is S/M/L, a formal shirt is a
 * chest measurement in inches, jeans are a waist, kids' clothes are an age, a
 * bra is a band and a cup, and a saree has no size at all. Offering one flat
 * list is how "Size: 40" ends up on a t-shirt — so the seller picks the
 * GARMENT TYPE first and the size chips follow from it. Same ordering, and for
 * the same reason, as the package presets in `lib/shipping-package.ts`: the
 * scale is the thing sellers get wrong, so the form picks it for them.
 *
 * These are built in rather than admin-configured. Admin can still add
 * category attributes (`features/admin/server/categoryAttributes.ts`) — a
 * Colour list, say — and those keep working alongside these; what this removes
 * is the requirement that somebody configure Size by hand for every apparel
 * category before any seller can list a t-shirt in more than one size.
 *
 * Sizes become ordinary `product_variants` rows (migration 046) under the
 * attribute name `Size`, so the storefront picker, cart, checkout and stock
 * ledger need no special case for apparel.
 *
 * Client-safe (no `server-only`): the product form imports it directly.
 */

/** The variant attribute name every scale below writes to. */
export const SIZE_ATTRIBUTE_NAME = "Size";

/** The escape-hatch garment type: the seller types their own size values. */
export const CUSTOM_GARMENT_ID = "custom";

/** How many custom size values a seller may add — the longest built-in scale, rounded up. */
export const MAX_CUSTOM_SIZES = 40;

export type GarmentType = {
  /** Stable id — stored in form state only, never persisted. */
  id: string;
  /** Tab label the seller reads, e.g. "Pant / Trousers". */
  label: string;
  /** What the numbers mean, shown under the chips. Empty for self-evident scales. */
  hint: string;
  /** The chips offered, in the order they render. Empty for the custom type. */
  sizes: readonly string[];
};

export type ApparelSizeGroup = {
  id: string;
  /** Names the tab strip, e.g. "Men's clothing". */
  label: string;
  types: readonly GarmentType[];
};

// ---------------------------------------------------------------------------
// Scales. Shared between garment types so "Jeans" and "Trousers" can't drift
// into two different waist ladders.
// ---------------------------------------------------------------------------

/** Standard Indian apparel letter sizes, smallest first. */
const ALPHA = ["XS", "S", "M", "L", "XL", "XXL", "3XL", "4XL", "5XL"] as const;
/** Letter sizes without the long tail — accessories and innerwear rarely go past XL. */
const ALPHA_SHORT = ["S", "M", "L", "XL", "XXL"] as const;
/** Chest, in inches: formal shirts, blazers, suits. */
const CHEST_IN = ["36", "38", "40", "42", "44", "46", "48"] as const;
/** Bust, in inches: blouses and stitched ethnic wear. */
const BUST_IN = ["30", "32", "34", "36", "38", "40", "42", "44", "46"] as const;
/** Waist, in inches: trousers, jeans, shorts, belts. */
const WAIST_IN = ["26", "28", "30", "32", "34", "36", "38", "40", "42", "44"] as const;
/** Age bands, birth to sixteen — how kidswear is actually sold in India. */
const KIDS_AGE = [
  "0-3 M", "3-6 M", "6-12 M", "12-18 M", "18-24 M",
  "2-3 Y", "3-4 Y", "4-5 Y", "5-6 Y", "6-7 Y", "7-8 Y", "8-9 Y",
  "9-10 Y", "10-11 Y", "11-12 Y", "12-13 Y", "13-14 Y", "14-15 Y", "15-16 Y"
] as const;
/** The first two years only, for newborn and infant lines. */
const INFANT_AGE = ["New Born", "0-3 M", "3-6 M", "6-9 M", "9-12 M", "12-18 M", "18-24 M"] as const;
const KIDS_ALPHA = ["XS", "S", "M", "L", "XL", "XXL"] as const;
/** UK/India shoe sizes — the scale Indian footwear is labelled in. */
const MEN_SHOE = ["5", "6", "7", "8", "9", "10", "11", "12", "13"] as const;
const WOMEN_SHOE = ["3", "4", "5", "6", "7", "8", "9", "10"] as const;
const KIDS_SHOE = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13"] as const;
const SOCK = ["Free Size", "S", "M", "L", "XL"] as const;
const CAP = ["Free Size", "S", "M", "L", "XL"] as const;
const FREE = ["Free Size"] as const;

/** Band × cup, in the order a seller reads a size label: 32B, not B32. */
const BRA = (["28", "30", "32", "34", "36", "38", "40", "42"] as const).flatMap(band =>
  (["A", "B", "C", "D", "DD"] as const).map(cup => `${band}${cup}`)
);

/** Present on every group: nothing here covers every garment ever made. */
const CUSTOM: GarmentType = {
  id: CUSTOM_GARMENT_ID,
  label: "Other / custom sizes",
  hint: "Type your own size labels — use what is printed on the garment's own tag.",
  sizes: []
};

// ---------------------------------------------------------------------------
// Garment types per apparel group.
// ---------------------------------------------------------------------------

const MEN: ApparelSizeGroup = {
  id: "men",
  label: "Men's clothing",
  types: [
    { id: "tshirt", label: "T-shirt", hint: "Letter sizes. Put your own measurements in the description if yours run small.", sizes: ALPHA },
    { id: "casual-shirt", label: "Casual shirt", hint: "Letter sizes.", sizes: ALPHA },
    { id: "formal-shirt", label: "Formal shirt", hint: "Chest, in inches.", sizes: CHEST_IN },
    { id: "trousers", label: "Pant / Trousers", hint: "Waist, in inches.", sizes: WAIST_IN },
    { id: "jeans", label: "Jeans", hint: "Waist, in inches.", sizes: WAIST_IN },
    { id: "shorts", label: "Shorts", hint: "Waist, in inches.", sizes: WAIST_IN },
    { id: "track-pants", label: "Track pants / Joggers", hint: "Letter sizes.", sizes: ALPHA },
    { id: "kurta", label: "Kurta / Ethnic wear", hint: "Letter sizes.", sizes: ALPHA },
    { id: "blazer", label: "Blazer / Suit", hint: "Chest, in inches.", sizes: CHEST_IN },
    { id: "jacket", label: "Jacket / Sweater / Hoodie", hint: "Letter sizes.", sizes: ALPHA },
    { id: "innerwear", label: "Innerwear / Vest", hint: "Letter sizes.", sizes: ALPHA_SHORT },
    { id: "socks", label: "Socks", hint: "", sizes: SOCK },
    CUSTOM
  ]
};

const WOMEN: ApparelSizeGroup = {
  id: "women",
  label: "Women's clothing",
  types: [
    { id: "top", label: "Top / T-shirt", hint: "Letter sizes.", sizes: ALPHA },
    { id: "kurti", label: "Kurti / Kurta", hint: "Letter sizes.", sizes: ALPHA },
    { id: "dress", label: "Dress / Gown", hint: "Letter sizes.", sizes: ALPHA },
    { id: "jeans", label: "Jeans / Trousers", hint: "Waist, in inches.", sizes: WAIST_IN },
    { id: "leggings", label: "Leggings / Jeggings", hint: "Letter sizes.", sizes: ALPHA },
    { id: "skirt", label: "Skirt / Palazzo", hint: "Letter sizes.", sizes: ALPHA },
    { id: "saree", label: "Saree", hint: "A saree comes unstitched, so it has one size.", sizes: FREE },
    { id: "blouse", label: "Blouse", hint: "Bust, in inches.", sizes: BUST_IN },
    { id: "lehenga", label: "Lehenga / Ethnic set", hint: "Letter sizes.", sizes: ALPHA },
    { id: "nightwear", label: "Nightwear", hint: "Letter sizes.", sizes: ALPHA },
    { id: "bra", label: "Bra / Lingerie", hint: "Band and cup, e.g. 34B.", sizes: BRA },
    { id: "innerwear", label: "Innerwear", hint: "Letter sizes.", sizes: ALPHA_SHORT },
    { id: "dupatta", label: "Dupatta / Stole / Scarf", hint: "One size.", sizes: FREE },
    CUSTOM
  ]
};

const KIDS: ApparelSizeGroup = {
  id: "kids",
  label: "Kids' clothing",
  types: [
    { id: "kids-age", label: "By age", hint: "M is months, Y is years — how kidswear is labelled.", sizes: KIDS_AGE },
    { id: "kids-alpha", label: "By letter size", hint: "Letter sizes.", sizes: KIDS_ALPHA },
    { id: "infant", label: "Newborn / Infant", hint: "The first two years.", sizes: INFANT_AGE },
    { id: "school", label: "School uniform", hint: "M is months, Y is years.", sizes: KIDS_AGE },
    { id: "kids-shoe", label: "Kids' footwear", hint: "UK / India sizes.", sizes: KIDS_SHOE },
    CUSTOM
  ]
};

const FOOTWEAR: ApparelSizeGroup = {
  id: "footwear",
  label: "Footwear",
  types: [
    { id: "men-shoe", label: "Men's footwear", hint: "UK / India sizes.", sizes: MEN_SHOE },
    { id: "women-shoe", label: "Women's footwear", hint: "UK / India sizes.", sizes: WOMEN_SHOE },
    { id: "kids-shoe", label: "Kids' footwear", hint: "UK / India sizes.", sizes: KIDS_SHOE },
    { id: "socks", label: "Socks", hint: "", sizes: SOCK },
    CUSTOM
  ]
};

const ACCESSORIES: ApparelSizeGroup = {
  id: "accessories",
  label: "Accessories",
  types: [
    { id: "belt", label: "Belt", hint: "Waist, in inches.", sizes: WAIST_IN },
    { id: "cap", label: "Cap / Hat", hint: "", sizes: CAP },
    { id: "gloves", label: "Gloves", hint: "Letter sizes.", sizes: ALPHA_SHORT },
    { id: "one-size", label: "One size", hint: "Fits everyone — no size to pick.", sizes: FREE },
    CUSTOM
  ]
};

/** Clothing with no gender in the category name — the common garments only. */
const UNISEX: ApparelSizeGroup = {
  id: "unisex",
  label: "Clothing",
  types: [
    { id: "tshirt", label: "T-shirt / Top", hint: "Letter sizes.", sizes: ALPHA },
    { id: "shirt", label: "Shirt", hint: "Letter sizes.", sizes: ALPHA },
    { id: "formal-shirt", label: "Formal shirt", hint: "Chest, in inches.", sizes: CHEST_IN },
    { id: "trousers", label: "Pant / Trousers", hint: "Waist, in inches.", sizes: WAIST_IN },
    { id: "jeans", label: "Jeans", hint: "Waist, in inches.", sizes: WAIST_IN },
    { id: "shorts", label: "Shorts", hint: "Waist, in inches.", sizes: WAIST_IN },
    { id: "jacket", label: "Jacket / Sweater / Hoodie", hint: "Letter sizes.", sizes: ALPHA },
    { id: "ethnic", label: "Kurta / Ethnic wear", hint: "Letter sizes.", sizes: ALPHA },
    { id: "free", label: "Free size", hint: "One size, e.g. a saree or a stole.", sizes: FREE },
    CUSTOM
  ]
};

const GROUPS: Record<string, ApparelSizeGroup> = {
  [MEN.id]: MEN,
  [WOMEN.id]: WOMEN,
  [KIDS.id]: KIDS,
  [FOOTWEAR.id]: FOOTWEAR,
  [ACCESSORIES.id]: ACCESSORIES,
  [UNISEX.id]: UNISEX
};

// ---------------------------------------------------------------------------
// Resolving a category to its group.
// ---------------------------------------------------------------------------

/**
 * The seeded apparel sub-categories (migration 035). Exact slugs win over the
 * keyword rules below — `fashion-accessories` in particular must not be
 * confused with the electronics `accessories` row from migration 021.
 */
const BY_SLUG: Record<string, string> = {
  "mens-apparel": MEN.id,
  "womens-apparel": WOMEN.id,
  "kids-fashion": KIDS.id,
  footwear: FOOTWEAR.id,
  "fashion-accessories": ACCESSORIES.id
};

/**
 * Keyword fallback, so a sub-category an admin adds later ("Men's T-Shirts",
 * "Sarees", "Boys Clothing") gets the right scale without a code change.
 *
 * Order is load-bearing: footwear before clothing (a "Women's Shoes" row is
 * footwear, not womenswear), kids before either gender (a "Girls Dresses" row
 * is kidswear), women before men (so "womens" is not read as "mens"). The
 * words are deliberately apparel-specific — nothing here may match an
 * electronics, grocery or pet row.
 */
const KEYWORD_RULES: ReadonlyArray<{ match: RegExp; group: string }> = [
  { match: /footwear|shoe|sneaker|sandal|slipper|flip.?flop|boot|heel|loafer|sports? shoe/, group: FOOTWEAR.id },
  { match: /\bkid|child|boy|girl|infant|newborn|new born|toddler|school uniform/, group: KIDS.id },
  { match: /women|woman|ladies|saree|sari\b|kurti|lehenga|blouse|lingerie|bra\b|salwar|anarkali/, group: WOMEN.id },
  { match: /\bmen\b|\bmens\b|gents|sherwani|dhoti/, group: MEN.id },
  { match: /belt|cap\b|hat\b|glove|muffler|scarf|stole|tie\b/, group: ACCESSORIES.id },
  {
    match: /apparel|clothing|garment|t.?shirt|shirt|jean|trouser|pant\b|short\b|dress|kurta|ethnic|innerwear|nightwear|winterwear|topwear|bottomwear|jacket|sweater|hoodie|sweatshirt|uniform/,
    group: UNISEX.id
  }
];

/**
 * Which size group a category uses, or null when it sells nothing with a size.
 *
 * Pass the category NAME as well as the slug where you have it: an admin-made
 * category's slug can be an abbreviation while its name is not.
 */
export function apparelSizeGroupFor(categorySlug: string, categoryName?: string): ApparelSizeGroup | null {
  const slug = categorySlug.trim().toLowerCase();
  if (!slug) return null;
  const exact = BY_SLUG[slug];
  if (exact) return GROUPS[exact];

  // Hyphens and underscores read as spaces so `\b` anchors behave the same on
  // a slug ("mens-apparel") as on a name ("Men's Apparel").
  const haystack = `${slug} ${(categoryName ?? "").toLowerCase()}`.replace(/[-_'’]/g, " ");
  for (const rule of KEYWORD_RULES) {
    if (rule.match.test(haystack)) return GROUPS[rule.group];
  }
  return null;
}

/** One garment type out of a group, or null when `id` is unset or stale. */
export function garmentTypeOf(group: ApparelSizeGroup | null, id: string | null): GarmentType | null {
  if (!group || !id) return null;
  return group.types.find(t => t.id === id) ?? null;
}

/**
 * Which garment type a set of already-listed sizes came from — used when a
 * seller reopens a listing, so their size chips come back selected instead of
 * the form reverting to "pick a garment type".
 *
 * The first scale that covers every saved size wins. Size runs are ambiguous
 * by nature — S/M/L belongs to half the types in a group — so the tie-break is
 * the order the types are listed in, which is commonest-garment-first. Scoring
 * by tightest fit instead would resolve a t-shirt to Innerwear, whose scale
 * stops at XXL and so "fits better".
 *
 * Returns the custom type when nothing covers the set: those sizes are real
 * and must stay editable even if no built-in scale contains them.
 */
export function inferGarmentType(group: ApparelSizeGroup | null, sizes: string[]): string | null {
  if (!group || sizes.length === 0) return null;
  const match = group.types.find(
    t => t.sizes.length > 0 && sizes.every(s => (t.sizes as readonly string[]).includes(s))
  );
  return match?.id ?? CUSTOM_GARMENT_ID;
}

/** The distinct `Size` values across a set of variants, in the order they appear. */
export function sizeValuesOf(variants: Array<{ attributes: Record<string, string> }>): string[] {
  const seen: string[] = [];
  for (const v of variants) {
    const size = v.attributes?.[SIZE_ATTRIBUTE_NAME];
    if (size && !seen.includes(size)) seen.push(size);
  }
  return seen;
}

/**
 * Merge the chosen size scale into the category's admin-configured attributes.
 *
 * The seller's garment type is the more specific answer, so it replaces an
 * admin-configured `Size` list for the same category; every other attribute
 * (Colour, Material, …) is left exactly as admin set it and still multiplies
 * out against the sizes in the variant builder.
 */
export function withSizeAttribute(
  attributes: Array<{ name: string; values: string[] }>,
  sizes: string[]
): Array<{ name: string; values: string[] }> {
  const others = attributes.filter(a => a.name.trim().toLowerCase() !== SIZE_ATTRIBUTE_NAME.toLowerCase());
  if (sizes.length === 0) return others;
  // Size leads: it is the attribute the seller just chose, and the variant
  // builder renders attributes in this order.
  return [{ name: SIZE_ATTRIBUTE_NAME, values: sizes }, ...others];
}
