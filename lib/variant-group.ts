/**
 * Variant groups — families of sibling product LISTINGS that are the same
 * item in a different variation — size, capacity, pack, finish, whatever
 * that product happens to vary by (migration 051).
 *
 * Not to be confused with `product_variants` (migration 046), which swaps
 * options inside a single listing. See the migration header for why both
 * exist.
 *
 * Shared by the seller form, the seller API route and the storefront strip,
 * so the cap is stated once.
 */

/**
 * How many listings one family may hold, counting the original. A seller
 * starting from a standalone product can therefore add four variations
 * before the action is refused.
 *
 * Also the cap on how many thumbnails the PDP strip renders — the two are the
 * same number by design, so a seller never creates a sibling that the
 * storefront then declines to show.
 */
export const MAX_VARIANT_GROUP_SIZE = 5;

/** Longest a `variant_label` may be. It renders under an 88px thumbnail. */
export const MAX_VARIANT_LABEL_LENGTH = 24;
