import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";

/** Shown under the HSN field when a saved code is not a real one. */
export const HSN_NOT_IN_MASTER =
  "This HSN code is not in the government's HSN list. Search by what you sell and pick a code from the list.";

/**
 * The field error for an HSN code that is not in the CBIC master (migration
 * 076), or null when it is — or when there is no code (the draft validators
 * decide whether one is required).
 *
 * validateProductDraft() only checks "4–8 digits", and it is shared with the
 * browser, so it cannot look the code up. That is how 22 live listings came to
 * carry numbers that are not HSN codes at all (62089100 where 620891 exists),
 * which then print on tax invoices. Every route that saves a listing's code
 * runs this after the draft validator, the same rule Admin → HSN manager's
 * fixer (setListingHsn) already applies.
 *
 * Our own outage never blocks a save: an unreadable master answers null.
 */
export async function hsnMasterError(code: string | null | undefined): Promise<string | null> {
  const trimmed = (code ?? "").trim();
  if (!trimmed) return null;
  if (!/^\d{2,8}$/.test(trimmed)) return HSN_NOT_IN_MASTER;
  const { data, error } = await supabaseAdmin().from("hsn_codes").select("code").eq("code", trimmed).maybeSingle();
  if (error) {
    console.error("[hsn] master lookup failed, not blocking the save:", error.message);
    return null;
  }
  return data ? null : HSN_NOT_IN_MASTER;
}
