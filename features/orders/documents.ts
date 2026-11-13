import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getSellerSupplyScopes } from "@/features/seller/supply-scope";
import { stateCodeFromName } from "@/lib/gst-state-codes";

/**
 * What a seller's GST documents (migration 106) are made of: who the supplier
 * is, each parcel's invoice number, the HSN frozen on each line, credit notes.
 *
 * Every read here is scoped by the caller — an order the caller has already
 * proved is theirs, or a seller id from a guard — and tolerates the 106
 * columns being missing, so a deploy that lands before the migration shows
 * documents without numbers instead of failing.
 */

/** The supplier block of an invoice: rule 46(a) wants name, address and GSTIN. */
export type SellerIdentity = {
  seller_id: string;
  name: string;
  /** The registered business address from the approved application, else the pickup address. */
  address: string | null;
  gstin: string | null;
  composition: boolean;
  /** GST portal enrolment number of a seller with no GSTIN (migration 102). */
  enrolment_id: string | null;
  /** Two-digit GST state code the seller supplies from. */
  state_code: string | null;
  /** May charge GST: has a GSTIN and is not a composition taxpayer. */
  charges_gst: boolean;
};

/** "West Bengal 743222" */
function statePin(state: string | null | undefined, pin: string | null | undefined): string {
  return [state, pin].map(p => (p ?? "").trim()).filter(Boolean).join(" ");
}

type AppAddress = { line1?: string; city?: string; district?: string; state?: string; pincode?: string } | null;

function joinAddress(parts: Array<string | null | undefined>): string | null {
  const s = parts.map(p => (p ?? "").trim()).filter(Boolean).join(", ");
  return s || null;
}

export async function getSellerIdentities(sellerIds: string[]): Promise<Map<string, SellerIdentity>> {
  const out = new Map<string, SellerIdentity>();
  const ids = [...new Set(sellerIds.filter(Boolean))];
  if (ids.length === 0) return out;
  const sb = supabaseAdmin();
  const [scopes, { data: sellers, error }, { data: apps }, { data: enrol, error: enrolErr }] = await Promise.all([
    getSellerSupplyScopes(ids),
    sb.from("sellers").select("user_id, business_name, pickup_line1, pickup_city, pickup_state, pickup_pincode").in("user_id", ids),
    sb
      .from("seller_applications")
      .select("user_id, pickup_address, reviewed_at")
      .in("user_id", ids)
      .eq("status", "approved")
      .order("reviewed_at", { ascending: false }),
    // Separate read: a database without migration 102 still renders documents.
    sb.from("sellers").select("user_id, gst_enrolment_id").in("user_id", ids)
  ]);
  if (error) throw error;

  const appAddress = new Map<string, string | null>();
  for (const a of (apps ?? []) as { user_id: string; pickup_address: AppAddress }[]) {
    if (appAddress.has(a.user_id)) continue;
    const p = a.pickup_address;
    appAddress.set(a.user_id, p ? joinAddress([p.line1, p.city, p.district, statePin(p.state, p.pincode)]) : null);
  }
  const enrolment = new Map<string, string | null>();
  if (!enrolErr) {
    for (const e of (enrol ?? []) as { user_id: string; gst_enrolment_id: string | null }[]) enrolment.set(e.user_id, e.gst_enrolment_id);
  }

  type Row = {
    user_id: string;
    business_name: string;
    pickup_line1: string | null;
    pickup_city: string | null;
    pickup_state: string | null;
    pickup_pincode: string | null;
  };
  for (const s of (sellers ?? []) as Row[]) {
    const scope = scopes.get(s.user_id);
    const gstin = scope?.gstin ?? null;
    const composition = !!scope?.composition;
    out.set(s.user_id, {
      seller_id: s.user_id,
      name: s.business_name,
      address:
        appAddress.get(s.user_id) ??
        joinAddress([s.pickup_line1, s.pickup_city, statePin(s.pickup_state, s.pickup_pincode)]),
      gstin,
      composition,
      enrolment_id: gstin ? null : enrolment.get(s.user_id) ?? null,
      state_code: scope?.state_code ?? null,
      charges_gst: !!gstin && !composition
    });
  }
  return out;
}

/**
 * The supplier block FROZEN on a numbered invoice or credit note (migration
 * 107, `seller_supplier_snapshot()`), so a seller who later renames, moves or
 * registers for GST does not rewrite what they already issued.
 */
export type SupplierSnapshot = {
  name: string | null;
  address: string | null;
  gstin: string | null;
  composition: boolean | null;
  enrolment_id: string | null;
  pickup_state: string | null;
};

/** The identity an issued document prints: its frozen block, same rules as getSellerIdentities(). */
export function identityFromSnapshot(sellerId: string, s: SupplierSnapshot): SellerIdentity {
  const gstin = s.gstin?.trim().toUpperCase() || null;
  const composition = !!gstin && !!s.composition;
  return {
    seller_id: sellerId,
    name: s.name?.trim() || "Seller",
    address: s.address?.trim() || null,
    gstin,
    composition,
    enrolment_id: gstin ? null : s.enrolment_id?.trim() || null,
    state_code: gstin ? gstin.slice(0, 2) : stateCodeFromName(s.pickup_state),
    charges_gst: !!gstin && !composition
  };
}

/**
 * Who supplied a document: the block frozen on it when there is one, else the
 * seller as they are now (a parcel not yet accepted has no number to freeze).
 */
export async function documentSupplier(
  sellerId: string,
  frozen: SupplierSnapshot | null | undefined
): Promise<SellerIdentity | null> {
  if (frozen) return identityFromSnapshot(sellerId, frozen);
  return (await getSellerIdentities([sellerId])).get(sellerId) ?? null;
}

/** One seller's parcel of an order, as its GST documents see it. */
export type ParcelDocument = {
  seller_id: string;
  status: string;
  invoice_no: string | null;
  invoice_date: string | null;
  eway_bill_no: string | null;
  /** Frozen with invoice_no; null until the parcel is accepted. */
  supplier: SupplierSnapshot | null;
};

type ReadResult = { data: unknown; error: { code?: string; message: string } | null };

/**
 * Runs a select with migration 107's `supplier` column added, and again
 * without it when the database does not have it yet (Postgres 42703, undefined
 * column) — so a deploy that lands between 106 and 107 still shows invoice
 * numbers, with the seller's live details as before.
 */
export async function selectWithSupplier(read: (columns: string) => PromiseLike<ReadResult>, columns: string): Promise<ReadResult> {
  const first = await read(`${columns}, supplier`);
  if (first.error?.code !== "42703") return first;
  return read(columns);
}

const PARCEL_COLUMNS = "seller_id, status, invoice_no, invoice_date, eway_bill_no";

/** Every parcel of an order (or one seller's), keyed by seller id. */
export async function getParcelDocuments(orderId: string, sellerId?: string): Promise<Map<string, ParcelDocument>> {
  const out = new Map<string, ParcelDocument>();
  const { data, error } = await selectWithSupplier(columns => {
    let q = supabaseAdmin().from("order_consignments").select(columns).eq("order_id", orderId);
    if (sellerId) q = q.eq("seller_id", sellerId);
    return q;
  }, PARCEL_COLUMNS);
  if (error) {
    console.error("[documents] could not read parcel documents:", error.message);
    return out;
  }
  for (const r of (data ?? []) as Array<Omit<ParcelDocument, "supplier"> & { supplier?: SupplierSnapshot | null }>) {
    out.set(r.seller_id, { ...r, supplier: r.supplier ?? null });
  }
  return out;
}

/**
 * The HSN code frozen on each order line (migration 106), by line id. Lines
 * without one — none should be left after the backfill — fall back to the
 * listing's code today, which is what invoices showed before.
 */
export async function getLineHsn(lines: Array<{ id: string; product_id: string | null }>): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  if (lines.length === 0) return out;
  const sb = supabaseAdmin();
  const ids = lines.map(l => l.id);
  const { data, error } = await sb.from("order_items").select("id, hsn_code").in("id", ids);
  if (!error) for (const r of (data ?? []) as { id: string; hsn_code: string | null }[]) if (r.hsn_code) out.set(r.id, r.hsn_code);

  const missing = lines.filter(l => !out.has(l.id) && l.product_id);
  if (missing.length) {
    const { data: products } = await sb
      .from("products")
      .select("id, hsn_code")
      .in("id", [...new Set(missing.map(l => l.product_id!))]);
    const byProduct = new Map(((products ?? []) as { id: string; hsn_code: string | null }[]).map(p => [p.id, p.hsn_code]));
    for (const l of missing) out.set(l.id, byProduct.get(l.product_id!) ?? null);
  }
  return out;
}

export type CreditNoteLine = {
  order_item_id: string;
  name: string;
  hsn_code: string | null;
  qty: number;
  /** Whole rupees, GST-inclusive. */
  amount: number;
  gst_rate_pct: number | null;
  variant_attributes: Record<string, string> | null;
};

export type CreditNote = {
  id: string;
  credit_note_no: string;
  credit_note_date: string;
  seller_id: string;
  order_id: string;
  return_id: string;
  invoice_no: string | null;
  invoice_date: string | null;
  amount: number;
  lines: CreditNoteLine[];
  /** The invoice's supplier block, frozen at issue. */
  supplier: SupplierSnapshot | null;
};

/** Without `supplier` (107) — read through selectWithSupplier(). */
export const CREDIT_NOTE_COLUMNS =
  "id, credit_note_no, credit_note_date, seller_id, order_id, return_id, invoice_no, invoice_date, amount, lines";

/** A credit-note row as read, before or after migration 107. */
export function toCreditNote(row: Omit<CreditNote, "supplier"> & { supplier?: SupplierSnapshot | null }): CreditNote {
  return { ...row, supplier: row.supplier ?? null };
}

/** An order's credit notes (or one seller's), oldest first. Empty before migration 106. */
export async function listOrderCreditNotes(orderId: string, sellerId?: string): Promise<CreditNote[]> {
  const { data, error } = await selectWithSupplier(columns => {
    let q = supabaseAdmin().from("credit_notes").select(columns).eq("order_id", orderId);
    if (sellerId) q = q.eq("seller_id", sellerId);
    return q.order("credit_note_date").order("credit_note_no");
  }, CREDIT_NOTE_COLUMNS);
  if (error) {
    console.error("[documents] could not read credit notes:", error.message);
    return [];
  }
  return ((data ?? []) as Parameters<typeof toCreditNote>[0][]).map(toCreditNote);
}

/** One credit note by id. The caller checks it belongs to them. */
export async function getCreditNote(id: string): Promise<CreditNote | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data, error } = await selectWithSupplier(
    columns => supabaseAdmin().from("credit_notes").select(columns).eq("id", id).maybeSingle(),
    CREDIT_NOTE_COLUMNS
  );
  if (error) {
    console.error("[documents] could not read credit note:", error.message);
    return null;
  }
  return data ? toCreditNote(data as Parameters<typeof toCreditNote>[0]) : null;
}

/** One seller's credit notes, newest first, with their order numbers. Empty before migration 106. */
export async function listSellerCreditNotes(sellerId: string, limit = 200): Promise<Array<CreditNote & { order_no: string | null }>> {
  const sb = supabaseAdmin();
  const { data, error } = await selectWithSupplier(
    columns =>
      sb
        .from("credit_notes")
        .select(columns)
        .eq("seller_id", sellerId)
        .order("credit_note_date", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(limit),
    CREDIT_NOTE_COLUMNS
  );
  if (error) {
    console.error("[documents] could not list credit notes:", error.message);
    return [];
  }
  const notes = ((data ?? []) as Parameters<typeof toCreditNote>[0][]).map(toCreditNote);
  const orderIds = [...new Set(notes.map(n => n.order_id))];
  const { data: orders } = orderIds.length
    ? await sb.from("orders").select("id, order_no").in("id", orderIds)
    : { data: [] as Array<{ id: string; order_no: string }> };
  const orderNo = new Map(((orders ?? []) as Array<{ id: string; order_no: string }>).map(o => [o.id, o.order_no]));
  return notes.map(n => ({ ...n, order_no: orderNo.get(n.order_id) ?? null }));
}
