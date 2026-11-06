import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { lineGstPct } from "@/lib/pricing";
import { posLabel, stateCodeFromName } from "@/lib/gst-state-codes";
import { round2, type Period } from "@/lib/gst/compliance";
import { sellerGstIdentities } from "./gstSellers";

/**
 * The TCS ledger: every parcel's TCS as stamped (migration 075), with the
 * filters an accountant asks for — month, seller, place of supply — and the
 * state-wise and seller-wise totals GSTR-8 is built from.
 *
 * Two ways to pick the month:
 *   delivered  parcels delivered in it (India time) — the basis the GSTR-8
 *              working sheet uses, so these totals match /admin/gst.
 *   placed     parcels ordered in it, delivered or not — TCS stamped and
 *              withheld but not yet reportable.
 *
 * Returns are listed by the month they were RAISED, beside the month their
 * parcel was delivered. The working sheet nets a return only against a parcel
 * delivered in the same month; a return raised after that month was computed
 * (or filed) reduces nothing. This list is where those show up.
 */

export type TcsScope = "delivered" | "placed";

export type TcsLedgerRow = {
  order_id: string;
  order_no: string;
  seller_id: string;
  business_name: string;
  seller_code: string | null;
  gstin: string | null;
  pos_code: string | null;
  pos_label: string;
  status: string;
  placed_at: string | null;
  delivered_at: string | null;
  taxable: number;
  rate: number;
  tcs: number;
  /** Taxable value of returns against this parcel (not rejected). */
  returns_taxable: number;
  /** Settlement posted to the seller ledger (TCS then sits in tcs_payable). */
  posted_at: string | null;
};

export type TcsReturnRow = {
  return_id: string;
  order_id: string;
  order_no: string;
  seller_id: string;
  business_name: string;
  amount: number;
  taxable: number;
  status: string;
  raised_at: string;
  delivered_at: string | null;
  /** Raised in a later month than the parcel was delivered in. */
  after_delivery_month: boolean;
};

export type TcsGroup = { key: string; label: string; parcels: number; taxable: number; returns: number; net: number; tcs: number };

export type TcsLedger = {
  period: Period;
  scope: TcsScope;
  rows: TcsLedgerRow[];
  byState: TcsGroup[];
  bySeller: TcsGroup[];
  returns: TcsReturnRow[];
  /** Sellers whose returns raised this month exceed their deliveries this month. */
  negativeSellers: { seller_id: string; business_name: string; supplies: number; returns: number; net: number }[];
  totals: { parcels: number; taxable: number; returns: number; net: number; tcs: number; unposted_tcs: number };
  sellers: { id: string; name: string }[];
};

const IST_MS = 330 * 60 * 1000;

export function monthBounds(p: Period): { from: string; to: string } {
  return {
    from: new Date(Date.UTC(p.year, p.month - 1, 1) - IST_MS).toISOString(),
    to: new Date(Date.UTC(p.year, p.month, 1) - IST_MS).toISOString()
  };
}

/** The India calendar month an instant falls in. */
function istPeriod(iso: string | null): Period | null {
  if (!iso) return null;
  const d = new Date(new Date(iso).getTime() + IST_MS);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
}

type ConsRow = {
  order_id: string;
  seller_id: string;
  status: string;
  delivered_at: string | null;
  created_at: string;
  tcs_taxable_value: number | string;
  tcs_rate: number | string;
  tcs_amount: number | string;
};

export async function getTcsLedger(opts: {
  period: Period;
  scope: TcsScope;
  sellerId?: string | null;
  pos?: string | null;
}): Promise<TcsLedger> {
  const sb = supabaseAdmin();
  const { from, to } = monthBounds(opts.period);
  const dateCol = opts.scope === "delivered" ? "delivered_at" : "created_at";

  const cons: ConsRow[] = [];
  for (let page = 0; ; page++) {
    let q = sb
      .from("order_consignments")
      .select("order_id, seller_id, status, delivered_at, created_at, tcs_taxable_value, tcs_rate, tcs_amount")
      .gte(dateCol, from)
      .lt(dateCol, to)
      .order("order_id")
      .order("seller_id")
      .range(page * 1000, page * 1000 + 999);
    if (opts.scope === "delivered") q = q.eq("status", "delivered");
    if (opts.sellerId) q = q.eq("seller_id", opts.sellerId);
    const { data, error } = await q;
    if (error) throw error;
    cons.push(...((data ?? []) as ConsRow[]));
    if ((data ?? []).length < 1000) break;
  }

  // Returns raised this month, whatever month their parcel was delivered in.
  type RetRow = {
    return_id: string;
    order_id: string;
    order_item_id: string | null;
    seller_id: string;
    amount: number;
    returns: { status: string; created_at: string } | { status: string; created_at: string }[];
  };
  const raised: RetRow[] = [];
  for (let page = 0; ; page++) {
    let q = sb
      .from("return_items")
      .select("return_id, order_id, order_item_id, seller_id, amount, returns!inner(status, created_at)")
      .gte("returns.created_at", from)
      .lt("returns.created_at", to)
      .neq("returns.status", "rejected")
      .order("id")
      .range(page * 1000, page * 1000 + 999);
    if (opts.sellerId) q = q.eq("seller_id", opts.sellerId);
    const { data, error } = await q;
    if (error) throw error;
    raised.push(...((data ?? []) as unknown as RetRow[]));
    if ((data ?? []).length < 1000) break;
  }

  const orderIds = [...new Set([...cons.map(c => c.order_id), ...raised.map(r => r.order_id)])];
  const orders = new Map<string, { order_no: string; placed_at: string | null; pos: string | null }>();
  const rateByItem = new Map<string, number | null>();
  const parcelReturns: { order_id: string; seller_id: string; order_item_id: string | null; amount: number }[] = [];
  const posted = new Map<string, string | null>();
  const deliveredAt = new Map<string, string | null>();
  for (let i = 0; i < orderIds.length; i += 300) {
    const part = orderIds.slice(i, i + 300);
    const [o, items, rets, snaps, allCons] = await Promise.all([
      sb.from("orders").select("id, order_no, placed_at, created_at, address_snapshot").in("id", part),
      sb.from("order_items").select("id, gst_rate_pct").in("order_id", part),
      sb
        .from("return_items")
        .select("order_id, order_item_id, seller_id, amount, returns!inner(status)")
        .in("order_id", part)
        .neq("returns.status", "rejected"),
      sb.from("order_financial_snapshots").select("order_id, seller_id, posted_at").in("order_id", part),
      sb.from("order_consignments").select("order_id, seller_id, delivered_at").in("order_id", part)
    ]);
    if (o.error) throw o.error;
    if (rets.error) throw rets.error;
    if (allCons.error) throw allCons.error;
    for (const r of (o.data ?? []) as {
      id: string;
      order_no: string;
      placed_at: string | null;
      created_at: string;
      address_snapshot: Record<string, unknown> | null;
    }[]) {
      const state = typeof r.address_snapshot?.state === "string" ? (r.address_snapshot.state as string) : null;
      orders.set(r.id, { order_no: r.order_no, placed_at: r.placed_at ?? r.created_at, pos: stateCodeFromName(state) });
    }
    // Separate, tolerant read: without migration 103 every line is the platform rate.
    if (!items.error) {
      for (const r of (items.data ?? []) as { id: string; gst_rate_pct: number | string | null }[]) {
        rateByItem.set(r.id, r.gst_rate_pct === null ? null : Number(r.gst_rate_pct));
      }
    }
    parcelReturns.push(...((rets.data ?? []) as unknown as typeof parcelReturns));
    if (!snaps.error) {
      for (const r of (snaps.data ?? []) as { order_id: string; seller_id: string; posted_at: string | null }[]) {
        posted.set(`${r.order_id}|${r.seller_id}`, r.posted_at);
      }
    }
    for (const r of (allCons.data ?? []) as { order_id: string; seller_id: string; delivered_at: string | null }[]) {
      deliveredAt.set(`${r.order_id}|${r.seller_id}`, r.delivered_at);
    }
  }

  const sellerIds = [...new Set([...cons.map(c => c.seller_id), ...raised.map(r => r.seller_id)])];
  const identities = await sellerGstIdentities(sellerIds);
  const taxableOf = (amount: number, itemId: string | null) =>
    round2(Number(amount ?? 0) / (1 + lineGstPct(itemId ? rateByItem.get(itemId) : null) / 100));

  const returnsByParcel = new Map<string, number>();
  for (const r of parcelReturns) {
    const key = `${r.order_id}|${r.seller_id}`;
    returnsByParcel.set(key, round2((returnsByParcel.get(key) ?? 0) + taxableOf(r.amount, r.order_item_id)));
  }

  let rows: TcsLedgerRow[] = cons.map(c => {
    const order = orders.get(c.order_id);
    const seller = identities.get(c.seller_id);
    const key = `${c.order_id}|${c.seller_id}`;
    return {
      order_id: c.order_id,
      order_no: order?.order_no ?? c.order_id.slice(0, 8),
      seller_id: c.seller_id,
      business_name: seller?.business_name ?? "Unknown seller",
      seller_code: seller?.seller_code ?? null,
      gstin: seller?.gstin ?? null,
      pos_code: order?.pos ?? null,
      pos_label: order?.pos ? posLabel(order.pos) : "Unmapped state",
      status: c.status,
      placed_at: order?.placed_at ?? c.created_at,
      delivered_at: c.delivered_at,
      taxable: Number(c.tcs_taxable_value ?? 0),
      rate: Number(c.tcs_rate ?? 0),
      tcs: Number(c.tcs_amount ?? 0),
      returns_taxable: returnsByParcel.get(key) ?? 0,
      posted_at: posted.get(key) ?? null
    };
  });
  if (opts.pos) rows = rows.filter(r => (opts.pos === "unmapped" ? !r.pos_code : r.pos_code === opts.pos));
  rows.sort((a, b) => (b.delivered_at ?? b.placed_at ?? "").localeCompare(a.delivered_at ?? a.placed_at ?? ""));

  const group = (keyOf: (r: TcsLedgerRow) => string, labelOf: (r: TcsLedgerRow) => string): TcsGroup[] => {
    const acc = new Map<string, TcsGroup>();
    for (const r of rows) {
      const key = keyOf(r);
      const g = acc.get(key) ?? { key, label: labelOf(r), parcels: 0, taxable: 0, returns: 0, net: 0, tcs: 0 };
      g.parcels += 1;
      g.taxable = round2(g.taxable + r.taxable);
      g.returns = round2(g.returns + r.returns_taxable);
      g.net = round2(g.taxable - g.returns);
      g.tcs = round2(g.tcs + r.tcs);
      acc.set(key, g);
    }
    return [...acc.values()].sort((a, b) => b.taxable - a.taxable);
  };

  const returns: TcsReturnRow[] = raised
    .filter(r => !opts.pos || orders.get(r.order_id)?.pos === opts.pos || (opts.pos === "unmapped" && !orders.get(r.order_id)?.pos))
    .map(r => {
      const ret = Array.isArray(r.returns) ? r.returns[0] : r.returns;
      const delivered = deliveredAt.get(`${r.order_id}|${r.seller_id}`) ?? null;
      const dp = istPeriod(delivered);
      return {
        return_id: r.return_id,
        order_id: r.order_id,
        order_no: orders.get(r.order_id)?.order_no ?? r.order_id.slice(0, 8),
        seller_id: r.seller_id,
        business_name: identities.get(r.seller_id)?.business_name ?? "Unknown seller",
        amount: Number(r.amount ?? 0),
        taxable: taxableOf(r.amount, r.order_item_id),
        status: ret?.status ?? "",
        raised_at: ret?.created_at ?? "",
        delivered_at: delivered,
        after_delivery_month: !!dp && (dp.year !== opts.period.year || dp.month !== opts.period.month)
      };
    })
    .sort((a, b) => b.raised_at.localeCompare(a.raised_at));

  // By the month things happened: supplies delivered this month against
  // returns raised this month. Only meaningful on the delivered basis.
  const negativeSellers: TcsLedger["negativeSellers"] = [];
  if (opts.scope === "delivered") {
    const supplies = new Map<string, number>();
    for (const r of rows) supplies.set(r.seller_id, round2((supplies.get(r.seller_id) ?? 0) + r.taxable));
    const back = new Map<string, number>();
    for (const r of returns) back.set(r.seller_id, round2((back.get(r.seller_id) ?? 0) + r.taxable));
    for (const [sellerId, ret] of back) {
      const sup = supplies.get(sellerId) ?? 0;
      if (ret > sup) {
        negativeSellers.push({
          seller_id: sellerId,
          business_name: identities.get(sellerId)?.business_name ?? "Unknown seller",
          supplies: sup,
          returns: ret,
          net: round2(sup - ret)
        });
      }
    }
    negativeSellers.sort((a, b) => a.net - b.net);
  }

  const totals = rows.reduce(
    (t, r) => ({
      parcels: t.parcels + 1,
      taxable: round2(t.taxable + r.taxable),
      returns: round2(t.returns + r.returns_taxable),
      net: round2(t.net + r.taxable - r.returns_taxable),
      tcs: round2(t.tcs + r.tcs),
      unposted_tcs: round2(t.unposted_tcs + (r.posted_at ? 0 : r.tcs))
    }),
    { parcels: 0, taxable: 0, returns: 0, net: 0, tcs: 0, unposted_tcs: 0 }
  );

  const allSellers = await sellerGstIdentities();
  return {
    period: opts.period,
    scope: opts.scope,
    rows,
    byState: group(r => r.pos_code ?? "unmapped", r => r.pos_label),
    bySeller: group(r => r.seller_id, r => `${r.business_name}${r.seller_code ? ` (${r.seller_code})` : ""}`),
    returns,
    negativeSellers,
    totals,
    sellers: [...allSellers.values()]
      .map(s => ({ id: s.user_id, name: `${s.business_name}${s.seller_code ? ` (${s.seller_code})` : ""}` }))
      .sort((a, b) => a.name.localeCompare(b.name))
  };
}
