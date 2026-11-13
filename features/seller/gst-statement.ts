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
import {
  buildGstStatement,
  type DocumentSupplier,
  type GstStatement,
  type StatementInput,
  type StatementInvoice
} from "@/lib/gst-statement";
import { stateCodeFromName } from "@/lib/gst-state-codes";
import { round2 } from "@/lib/gst-invoice";

/**
 * Sellers' GST documents for a date range (migration 106): every invoice and
 * credit note dated in it, shaped as StatementInput per seller so the pure
 * lib/gst-statement.ts can tax and sort them.
 *
 * Used for one seller (their monthly statement — `sellerId` comes from
 * requireSeller(), never from the request) and for everyone (the admin invoice
 * register — the caller is requireAdmin()-guarded).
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

export type GstDocuments = {
  /** False when the database has no migration 106 yet. */
  available: boolean;
  /** Per seller with a document in the range. */
  inputs: Map<string, StatementInput>;
  /** Today's identity of every seller in `inputs` (and the one asked for). */
  identities: Map<string, SellerIdentity>;
};

const CHUNK = 200;
const LINE_CHUNK = 100;
const PAGE = 1000;

async function inChunks<T>(ids: string[], size: number, read: (part: string[]) => Promise<T[]>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += size) out.push(...(await read(ids.slice(i, i + size))));
  return out;
}

type ReadError = { code?: string; message: string } | null;
type Ranged = { range(from: number, to: number): PromiseLike<{ data: unknown; error: ReadError }> };

/** Every row of a select (PostgREST stops at 1,000), with 107's `supplier` when the column exists. */
async function selectAllWithSupplier<T>(build: (columns: string) => Ranged, columns: string): Promise<{ rows: T[]; error: ReadError }> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await selectWithSupplier(c => build(c).range(from, from + PAGE - 1), columns);
    if (error) return { rows, error };
    const page = (data ?? []) as T[];
    rows.push(...page);
    if (page.length < PAGE) return { rows, error: null };
  }
}

/** The instant an India-time calendar day starts, as an ISO string. */
const istStart = (day: string) => `${day}T00:00:00+05:30`;
function nextDay(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

type ParcelRow = {
  order_id: string;
  seller_id: string;
  invoice_no: string;
  invoice_date: string;
  status: string;
  supplier?: SupplierSnapshot | null;
};

export async function loadGstDocuments(range: { from: string; to: string }, sellerId: string | null): Promise<GstDocuments> {
  const sb = supabaseAdmin();
  const { rows: parcels, error } = await selectAllWithSupplier<ParcelRow>(columns => {
    let q = sb.from("order_consignments").select(columns).gte("invoice_date", range.from).lte("invoice_date", range.to);
    if (sellerId) q = q.eq("seller_id", sellerId);
    return q.order("order_id").order("seller_id");
  }, "order_id, seller_id, invoice_no, invoice_date, status");
  if (error) {
    console.error("[gst-documents] invoice numbers unavailable:", error.message);
    const identities = sellerId ? await getSellerIdentities([sellerId]) : new Map<string, SellerIdentity>();
    return { available: false, inputs: new Map(), identities };
  }

  const { rows: noteRows, error: notesErr } = await selectAllWithSupplier<Parameters<typeof toCreditNote>[0]>(columns => {
    let q = sb.from("credit_notes").select(columns).gte("credit_note_date", range.from).lte("credit_note_date", range.to);
    if (sellerId) q = q.eq("seller_id", sellerId);
    return q.order("id");
  }, CREDIT_NOTE_COLUMNS);
  if (notesErr) throw notesErr;
  const notes: CreditNote[] = noteRows.map(toCreditNote);

  const sellerIds = [...new Set([...(sellerId ? [sellerId] : []), ...parcels.map(p => p.seller_id), ...notes.map(n => n.seller_id)])];
  const orderIds = [...new Set([...parcels.map(p => p.order_id), ...notes.map(n => n.order_id)])];
  const invoicedOrderIds = [...new Set(parcels.map(p => p.order_id))];
  const ordersBySeller = new Map<string, string[]>();
  for (const p of parcels) ordersBySeller.set(p.seller_id, [...(ordersBySeller.get(p.seller_id) ?? []), p.order_id]);

  type OrderRow = { id: string; order_no: string; address_snapshot: { state?: string; gstin?: string } | null };
  type LineRow = {
    id: string;
    order_id: string;
    seller_id: string | null;
    name: string;
    qty: number;
    line_total: number;
    gst_rate_pct: number | string | null;
    hsn_code: string | null;
  };
  const [identities, orders, lines, moneyBySeller] = await Promise.all([
    getSellerIdentities(sellerIds),
    inChunks<OrderRow>(orderIds, CHUNK, async part => {
      const { data, error: e } = await sb.from("orders").select("id, order_no, address_snapshot").in("id", part);
      if (e) throw e;
      return (data ?? []) as OrderRow[];
    }),
    inChunks<LineRow>(invoicedOrderIds, LINE_CHUNK, async part => {
      let q = sb.from("order_items").select("id, order_id, seller_id, name, qty, line_total, gst_rate_pct, hsn_code").in("order_id", part);
      if (sellerId) q = q.eq("seller_id", sellerId);
      const { data, error: e } = await q;
      if (e) throw e;
      return (data ?? []) as LineRow[];
    }),
    Promise.all([...ordersBySeller].map(async ([sid, ids]) => [sid, await parcelMoney([...new Set(ids)], sid)] as const)).then(
      pairs => new Map(pairs)
    )
  ]);
  const orderById = new Map(orders.map(o => [o.id, o]));
  const posOf = (orderId: string) => stateCodeFromName(orderById.get(orderId)?.address_snapshot?.state ?? null);
  const gstinOf = (orderId: string) => snapshotGstin(orderById.get(orderId)?.address_snapshot);
  const linesOf = new Map<string, LineRow[]>();
  for (const l of lines) {
    const key = `${l.order_id}|${l.seller_id ?? ""}`;
    linesOf.set(key, [...(linesOf.get(key) ?? []), l]);
  }

  // Each document is taxed as the supplier it was issued by (frozen, 107).
  const frozenSupplier = (sid: string, s: SupplierSnapshot | null | undefined): DocumentSupplier | undefined => {
    if (!s) return undefined;
    const who = identityFromSnapshot(sid, s);
    return { chargesGst: who.charges_gst, state: who.state_code };
  };

  const inputs = new Map<string, StatementInput>();
  const inputOf = (sid: string): StatementInput => {
    let input = inputs.get(sid);
    if (!input) {
      const who = identities.get(sid);
      input = { supplierState: who?.state_code ?? null, chargesGst: !!who?.charges_gst, invoices: [], creditNotes: [] };
      inputs.set(sid, input);
    }
    return input;
  };

  for (const p of parcels) {
    const share = moneyBySeller.get(p.seller_id)?.get(p.order_id);
    const factor = share && share.items_total > 0 ? Math.max(0, share.items_total - share.discount) / share.items_total : 1;
    const invoice: StatementInvoice = {
      order_id: p.order_id,
      invoice_no: p.invoice_no,
      invoice_date: p.invoice_date,
      order_no: orderById.get(p.order_id)?.order_no ?? "",
      buyer_gstin: gstinOf(p.order_id),
      cancelled: p.status === "cancelled",
      pos_code: posOf(p.order_id),
      discount_factor: factor,
      supplier: frozenSupplier(p.seller_id, p.supplier),
      lines: (linesOf.get(`${p.order_id}|${p.seller_id}`) ?? []).map(l => ({
        name: l.name,
        hsn: l.hsn_code,
        qty: l.qty,
        line_total: l.line_total,
        gst_rate_pct: l.gst_rate_pct === null ? null : Number(l.gst_rate_pct)
      }))
    };
    inputOf(p.seller_id).invoices.push(invoice);
  }

  for (const n of notes) {
    inputOf(n.seller_id).creditNotes.push({
      id: n.id,
      order_id: n.order_id,
      order_no: orderById.get(n.order_id)?.order_no ?? "",
      credit_note_no: n.credit_note_no,
      credit_note_date: n.credit_note_date,
      invoice_no: n.invoice_no,
      pos_code: posOf(n.order_id),
      buyer_gstin: gstinOf(n.order_id),
      supplier: frozenSupplier(n.seller_id, n.supplier),
      lines: n.lines.map(l => ({
        name: l.name,
        hsn: l.hsn_code,
        qty: l.qty,
        amount: l.amount,
        gst_rate_pct: l.gst_rate_pct === null ? null : Number(l.gst_rate_pct)
      }))
    });
  }

  return { available: true, inputs, identities };
}

/**
 * One seller's GST statement for one month: their documents (above) and the
 * TCS Tweekart withheld on parcels delivered in it — the month GSTR-8 reports
 * them in (features/admin/server/gstr8.ts counts delivered parcels by delivery
 * date).
 */
export async function getSellerGstStatement(sellerId: string, range: { from: string; to: string }): Promise<SellerGstStatement> {
  const sb = supabaseAdmin();
  const operatorGstin = process.env.COMPANY_GSTIN?.trim().toUpperCase() || null;
  const docs = await loadGstDocuments(range, sellerId);
  const seller = docs.identities.get(sellerId) ?? null;
  const input: StatementInput = docs.inputs.get(sellerId) ?? {
    supplierState: seller?.state_code ?? null,
    chargesGst: !!seller?.charges_gst,
    invoices: [],
    creditNotes: []
  };
  const statement = buildGstStatement(input);
  if (!docs.available) return { available: false, statement, seller, operatorGstin, tcs: { parcels: 0, taxable: 0, tcs: 0 } };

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
