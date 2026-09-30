// Return terms per listing (migration 093). One source for the labels, so the
// product page, the seller form and the order page describe a listing's
// returns in the same words. No "server-only": the seller form uses it too.

import { RETURN_WINDOW_DAYS } from "./policies";

export type ReturnPolicy = "returnable" | "replacement" | "non_returnable";

export const RETURN_POLICIES: ReturnPolicy[] = ["returnable", "replacement", "non_returnable"];

/** Windows a seller can pick. The platform default stays RETURN_WINDOW_DAYS. */
export const RETURN_WINDOW_OPTIONS = [7, 10, 15, 30] as const;

export const DEFAULT_RETURN_POLICY: ReturnPolicy = "returnable";
export const DEFAULT_RETURN_WINDOW_DAYS = RETURN_WINDOW_DAYS;

export function isReturnPolicy(v: unknown): v is ReturnPolicy {
  return typeof v === "string" && (RETURN_POLICIES as string[]).includes(v);
}

/** Short badge text, e.g. "7-day return". */
export function returnBadge(policy: ReturnPolicy, days: number): string {
  if (policy === "non_returnable") return "Not returnable";
  return policy === "replacement" ? `${days}-day replacement` : `${days}-day return`;
}

/** One sentence a buyer can rely on. */
export function returnSummary(policy: ReturnPolicy, days: number): string {
  if (policy === "non_returnable") {
    return "This item can't be returned or replaced, except if it arrives damaged, defective or different from what you ordered.";
  }
  return policy === "replacement"
    ? `Replacement within ${days} days of delivery if the item is damaged, defective, the wrong size or different from what you ordered.`
    : `Return within ${days} days of delivery for a refund or replacement.`;
}

/** Seller-form option labels. */
export const RETURN_POLICY_LABEL: Record<ReturnPolicy, string> = {
  returnable: "Returnable — refund or replacement",
  replacement: "Replacement only",
  non_returnable: "Not returnable"
};
