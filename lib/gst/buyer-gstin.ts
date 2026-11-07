/**
 * A customer's own GSTIN at checkout, for a GST invoice they can claim input
 * tax credit on (rule 46(e): the recipient's name, address and GSTIN).
 *
 * Optional — most customers are consumers. When given, it travels in the
 * order's address snapshot (`gstin`, `business_name`), which `place_order`
 * stores as-is and nothing ever rewrites: the order and the GSTIN are saved in
 * one step and frozen together. Invoices print it under "Bill to", and GSTR-8
 * reports that order's value in the "registered persons" columns.
 *
 * Checked for shape AND its check digit, so a typo is caught at checkout. Not
 * looked up on the GST register: each lookup is paid, and an open checkout
 * field is not a place to spend credits. Shared by the checkout page (as you
 * type) and the server (before the order is placed). Unit-tested in
 * tests/e2e/buyer-gstin.spec.ts.
 */

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** The 15th character is a mod-36 check digit over the first 14 (GSTN's algorithm). */
export function gstinCheckDigitOk(gstin: string): boolean {
  if (gstin.length !== 15) return false;
  let factor = 1;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const code = CHARS.indexOf(gstin[i]);
    if (code < 0) return false;
    const product = code * factor;
    sum += Math.floor(product / 36) + (product % 36);
    factor = factor === 2 ? 1 : 2;
  }
  return CHARS[(36 - (sum % 36)) % 36] === gstin[14];
}

export function normaliseGstin(raw: unknown): string {
  return String(raw ?? "").toUpperCase().replace(/[\s-]+/g, "");
}

export type BuyerGst = { gstin: string; business_name: string };

export type BuyerGstError = "gstin_required" | "gstin_format" | "gstin_check_digit" | "business_name_required" | "business_name_too_long";

export const BUYER_GST_MESSAGE: Record<BuyerGstError, string> = {
  gstin_required: "Enter your GSTIN, or untick \"Need a GST invoice\".",
  gstin_format: "A GSTIN is 15 characters, like 19ABCDE1234F1Z5.",
  gstin_check_digit: "That GSTIN doesn't add up — check for a mistyped character.",
  business_name_required: "Enter the business name as registered for GST.",
  business_name_too_long: "Keep the business name under 100 characters."
};

/**
 * `null` input (or both fields blank) = no GST invoice, which is fine.
 * Anything half-filled is an error, so a customer never thinks they asked for
 * a GST invoice and quietly gets a plain one.
 */
export function parseBuyerGst(input: unknown): { ok: true; value: BuyerGst | null } | { ok: false; error: BuyerGstError } {
  if (input == null || typeof input !== "object") return { ok: true, value: null };
  const o = input as { gstin?: unknown; business_name?: unknown };
  const gstin = normaliseGstin(o.gstin);
  const name = String(o.business_name ?? "").trim().replace(/\s+/g, " ");
  if (!gstin && !name) return { ok: true, value: null };
  if (!gstin) return { ok: false, error: "gstin_required" };
  if (!GSTIN_RE.test(gstin)) return { ok: false, error: "gstin_format" };
  if (!gstinCheckDigitOk(gstin)) return { ok: false, error: "gstin_check_digit" };
  if (name.length < 2) return { ok: false, error: "business_name_required" };
  if (name.length > 100) return { ok: false, error: "business_name_too_long" };
  return { ok: true, value: { gstin, business_name: name } };
}

/** A snapshot's buyer GSTIN when it is a well-formed one, else null — for readers of old or odd data. */
export function snapshotGstin(snapshot: unknown): string | null {
  const g = normaliseGstin((snapshot as { gstin?: unknown } | null)?.gstin);
  return g && GSTIN_RE.test(g) ? g : null;
}
