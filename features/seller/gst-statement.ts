import "server-only";
import { snapshotGstin } from "@/lib/gst/buyer-gstin";
import { supabaseAdmin } from "@/lib/supabase/admin";
import {
  CREDIT_NOTE_COLUMNS,
  getSellerIdentities,
  identityFromSnapshot,
  selectWithSupplier,
  toCreditNote,
  type CreditNote,
  type SellerIdentity,
  type SupplierSnapshot
} from "@/features/orders/documents";
import { parcelMoney } from "@/features/shipping/consignments";
import { buildGstStatement, type DocumentSupplier, type GstStatement, type StatementInvoice } from "@/lib/gst-statement";
import { stateCodeFromName } from "@/lib/gst-state-codes";
import { round2 } from "@/lib/gst-invoice";

/**
 * One seller's GST statement for one month (migration 106): their invoices and
 * credit notes dated in the month, and the TCS Tweekart withheld on parcels
 * delivered in it — the month GSTR-8 reports them in (features/admin/server/
 * gstr8.ts counts delivered parcels by delivery date).
 *
 * Every query is scoped by `sellerId`, which the caller takes from
 * requireSeller() — never from the request.
 */

export type SellerGstStatement = {
  /** False when the database has no migration 106 yet: no numbers exist. */
  available: boolean;
  statement: GstStatement;
  seller: SellerIdentity | null;
  /** Tweekart's own GSTIN, which GSTR-1 Table 14 asks for. Null while unset. */
  operatorGstin: string | null;
  tcs: { parcels: number; taxable: number; tcs: number };
};

const CHUNK = 200;
async function inChunks<T>(ids: string[], read: (part: string[]) => Promise<T[]>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += CHUNK) out.push(...(await read(ids.slice(i, i + CHUNK))));
  return out;
}

/** The instant an India-time calendar day starts, as an ISO string. */
const istStart = (day: string) => `${day}T00:00:00+05:30`;
function nextDay(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

export async function getSellerGstStatement(sellerId: string, range: { from: string; to: string }): Promise<SellerGstStatement> {
  const sb = supabaseAdmin();
  const seller = (await getSellerIdentities([sellerId])).get(sellerId) ?? null;
  const operatorGstin = process.env.COMPANY_GSTIN?.trim().toUpperCase() || null;
  const empty = buildGstStatement({ supplierState: null, chargesGst: false, invoices: [], creditNotes: [] });

  const { data: parcels, error } = await selectWithSupplier(
    columns =>
      sb
        .from("order_consignments")
        .select(columns)
        .eq("seller_id", sellerId)
        .gte("invoice_date", range.from)
        .lte("invoice_date", range.to),
    "order_id, invoice_no, invoice_date, status"
  );
  if (error) {
    console.error("[gst-statement] invoice numbers unavailable:", error.message);
    return { available: false, statement: empty, seller, operatorGstin, tcs: { parcels: 0, taxable: 0, tcs: 0 } };
  }
  const invoiced = (parcels ?? []) as Array<{
    order_id: string;
    invoice_no: string;
    invoice_date: string;
    status: string;
    supplier?: SupplierSnapshot | null;
  }>;
  // Each document is taxed as the supplier it was issued by (frozen, 107).
  const frozenSupplier = (s: SupplierSnapshot | null | undefined): DocumentSupplier | undefined => {
    if (!s) return undefined;
    const who = identityFromSnapshot(sellerId, s);
    return { chargesGst: who.charges_gst, state: who.state_code };
  };

  const { data: notesData, error: notesErr } = await selectWithSupplier(
    columns =>
      sb
        .from("credit_notes")
        .select(columns)
        .eq("seller_id", sellerId)
        .gte("credit_note_date", range.from)
        .lte("credit_note_date", range.to),
    CREDIT_NOTE_COLUMNS
  );
  if (notesErr) throw notesErr;
  const notes: CreditNote[] = ((notesData ?? []) as Parameters<typeof toCreditNote>[0][]).map(toCreditNote);

  const orderIds = [...new Set([...invoiced.map(p => p.order_id), ...notes.map(n => n.order_id)])];
  type OrderRow = { id: string; order_no: string; address_snapshot: { state?: string; gstin?: string } | null };
  type LineRow = { id: string; order_id: string; name: string; qty: number; line_total: number; gst_rate_pct: number | string | null; hsn_code: string | null };
  const [orders, lines, money] = await Promise.all([
    inChunks<OrderRow>(orderIds, async part => {
      const { data, error: e } = await sb.from("orders").select("id, order_no, address_snapshot").in("id", part);
      if (e) throw e;
      return (data ?? []) as OrderRow[];
    }),
    inChunks<LineRow>([...new Set(invoiced.map(p => p.order_id))], async part => {
      const { data, error: e } = await sb
        .from("order_items")
        .select("id, order_id, name, qty, line_total, gst_rate_pct, hsn_code")
        .eq("seller_id", sellerId)
        .in("order_id", part);
      if (e) throw e;
      return (data ?? []) as LineRow[];
    }),
    parcelMoney([...new Set(invoiced.map(p => p.order_id))], sellerId)
  ]);
  const orderById = new Map(orders.map(o => [o.id, o]));
  const posOf = (orderId: string) => stateCodeFromName(orderById.get(orderId)?.address_snapshot?.state ?? null);

  const invoices: StatementInvoice[] = invoiced.map(p => {
    const share = money.get(p.order_id);
    const factor = share && share.items_total > 0 ? Math.max(0, share.items_total - share.discount) / share.items_total : 1;
    return {
      invoice_no: p.invoice_no,
      invoice_date: p.invoice_date,
      order_no: orderById.get(p.order_id)?.order_no ?? "",
      buyer_gstin: snapshotGstin(orderById.get(p.order_id)?.address_snapshot),
      cancelled: p.status === "cancelled",
      pos_code: posOf(p.order_id),
      discount_factor: factor,
      supplier: frozenSupplier(p.supplier),
      lines: lines
        .filter(l => l.order_id === p.order_id)
        .map(l => ({
          name: l.name,
          hsn: l.hsn_code,
          qty: l.qty,
          line_total: l.line_total,
          gst_rate_pct: l.gst_rate_pct === null ? null : Number(l.gst_rate_pct)
        }))
    };
  });

  const statement = buildGstStatement({
    supplierState: seller?.state_code ?? null,
    chargesGst: !!seller?.charges_gst,
    invoices,
    creditNotes: notes.map(n => ({
      credit_note_no: n.credit_note_no,
      credit_note_date: n.credit_note_date,
      invoice_no: n.invoice_no,
      pos_code: posOf(n.order_id),
      supplier: frozenSupplier(n.supplier),
      lines: n.lines.map(l => ({
        name: l.name,
        hsn: l.hsn_code,
        qty: l.qty,
        amount: l.amount,
        gst_rate_pct: l.gst_rate_pct === null ? null : Number(l.gst_rate_pct)
      }))
    }))
  });

  // TCS: parcels delivered in the month, as GSTR-8 counts them.
  const { data: delivered, error: tcsErr } = await sb
    .from("order_consignments")
    .select("tcs_taxable_value, tcs_amount")
    .eq("seller_id", sellerId)
    .eq("status", "delivered")
    .gte("delivered_at", istStart(range.from))
    .lt("delivered_at", istStart(nextDay(range.to)));
  if (tcsErr) throw tcsErr;
  const d = (delivered ?? []) as Array<{ tcs_taxable_value: number | string; tcs_amount: number | string }>;
  const tcs = {
    parcels: d.length,
    taxable: round2(d.reduce((s, r) => s + Number(r.tcs_taxable_value), 0)),
    tcs: round2(d.reduce((s, r) => s + Number(r.tcs_amount), 0))
  };

  return { available: true, statement, seller, operatorGstin, tcs };
}
