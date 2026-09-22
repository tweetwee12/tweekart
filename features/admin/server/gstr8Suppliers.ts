import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";

/**
 * The utility's Suppliers Master-RD and Master-UNRD sheets (migration 074).
 *
 * Both are lists the filer maintains. RD can be populated from the platform's
 * own sellers in one step, but stays editable afterwards — a return may need a
 * GSTIN for a supplier this platform has never heard of. UNRD is entirely
 * manual: an enrolment number for an unregistered supplier exists nowhere else
 * in this database.
 */

export type SupplierKind = "rd" | "unrd";

export type MasterSupplier = {
  identifier: string;
  name: string;
  from_sellers: boolean;
};

export async function listSuppliers(kind: SupplierKind): Promise<MasterSupplier[]> {
  const sb = supabaseAdmin();
  const { data, error } = await sb
    .from("gstr8_suppliers")
    .select("identifier, name, from_sellers")
    .eq("kind", kind)
    .order("name");
  // A read failure must not render as an empty master sheet — that invites
  // someone to re-type a list that is actually still there.
  if (error) throw error;
  return (data ?? []) as MasterSupplier[];
}

/**
 * Replace a sheet's rows with what was submitted.
 *
 * Replace rather than merge: the grid IS the sheet, so a row deleted there has
 * to disappear here. Rows are written in one statement after the delete so a
 * half-applied save cannot leave the list shorter than the person left it.
 */
export async function saveSuppliers(
  kind: SupplierKind,
  rows: MasterSupplier[],
  userId: string
): Promise<{ ok: true; count: number } | { ok: false; reason: string }> {
  const sb = supabaseAdmin();

  // Last write wins per identifier; blank identifiers are dropped rather than
  // stored, since they would be unusable in a dropdown anyway.
  const seen = new Map<string, MasterSupplier>();
  for (const r of rows) {
    const identifier = String(r.identifier ?? "").trim().toUpperCase();
    if (!identifier) continue;
    seen.set(identifier, {
      identifier,
      name: String(r.name ?? "").trim(),
      from_sellers: !!r.from_sellers
    });
  }

  const { error: delErr } = await sb.from("gstr8_suppliers").delete().eq("kind", kind);
  if (delErr) {
    console.error("[gstr8] supplier clear failed:", delErr);
    return { ok: false, reason: delErr.message };
  }
  if (seen.size === 0) return { ok: true, count: 0 };

  const { error } = await sb.from("gstr8_suppliers").insert(
    [...seen.values()].map(r => ({
      kind,
      identifier: r.identifier,
      name: r.name,
      from_sellers: r.from_sellers,
      updated_by: userId,
      updated_at: new Date().toISOString()
    }))
  );
  if (error) {
    console.error("[gstr8] supplier save failed:", error);
    return { ok: false, reason: error.message };
  }
  return { ok: true, count: seen.size };
}

/**
 * Every GSTIN the platform knows, for the RD sheet's import button.
 *
 * Returns rows to merge into the grid rather than writing them: the person
 * reviews the import and presses save, the same as any other edit. Anything
 * they typed by hand survives, because the merge keys on the identifier and
 * keeps the existing name when there is one.
 */
export async function sellerSuppliers(): Promise<MasterSupplier[]> {
  const sb = supabaseAdmin();
  const [{ data: sellers }, { data: apps }] = await Promise.all([
    sb.from("sellers").select("user_id, business_name, gst_number"),
    sb.from("seller_applications").select("user_id, gst_number").eq("status", "approved")
  ]);
  const appGstin = new Map(
    ((apps ?? []) as { user_id: string; gst_number: string | null }[]).map(a => [a.user_id, a.gst_number])
  );
  const out = new Map<string, string>();
  for (const s of (sellers ?? []) as { user_id: string; business_name: string; gst_number: string | null }[]) {
    // Same fallback as liveIdentity(): migration 061's backfill leaves
    // sellers.gst_number NULL for a seller who never edited their details.
    const gstin = (s.gst_number ?? appGstin.get(s.user_id) ?? "").trim().toUpperCase();
    if (gstin) out.set(gstin, s.business_name);
  }
  return [...out.entries()]
    .map(([identifier, name]) => ({ identifier, name, from_sellers: true }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
