import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { lineGstPct } from "@/lib/pricing";
import { posLabel, stateCodeFromGstin, stateCodeFromName } from "@/lib/gst-state-codes";
import { round2, splitTcs, tcsRateForPeriod } from "@/lib/tcs";

/**
 * The GSTR-8 Table 3 working sheet.
 *
 * Since migration 075 this reports tax that is actually WITHHELD, not an
 * estimate: `order_consignments.tcs_amount` is stamped when a parcel's lines
 * land and deducted from the seller's settlement, and returns are attributed
 * per seller through `return_items`. The figures here and the money held are
 * the same number.
 *
 * Choices this derivation makes, each of which an accountant may want changed:
 *
 * - **Only delivered parcels count**, in the month of their `delivered_at`
 *   (India time). A parcel still on its way — placed, confirmed, packed or
 *   shipped — is not reported yet; it lands in the month it is delivered.
 *   Counted per parcel, so one seller's delivered box is in while another
 *   seller's box in the same order is still pending.
 * - **Every B2C customer counts as an unregistered person.** The storefront
 *   never collects a customer GSTIN, so there is no basis to call any of them
 *   registered. That puts all B2C value in the "unregistered" columns.
 * - **B2B orders are excluded entirely.** There Tweekart is the supplier of
 *   record rather than the operator (see lib/company.ts), and section 52 TCS
 *   applies to supplies made by OTHER suppliers through the platform.
 * - **Taxable value is extracted from the GST-inclusive line total**, at each
 *   line's own GST rate, frozen when it was ordered (migration 103; older lines
 *   at the platform 18%). TCS is on the taxable value, not on what the customer
 *   paid. Returns come off at the returned line's rate.
 * - **Delivery is not part of the supply value.** It is the operator's charge
 *   to the customer, not the seller's supply.
 *
 * Returns are the known gap — see `RETURNS_CAVEAT`.
 */


export const RETURNS_CAVEAT =
  "Returns are attributed per seller and line , so returned value nets off the row whose goods came back. A return still covers the whole order — there is no item picker on the customer side yet — so its refund is split across that order's lines in proportion to their value.";

export type Gstr8Row = {
  seller_id: string;
  business_name: string;
  gstin: string | null;
  gstin_verified: boolean;
  /**
   * GST portal enrolment number of a seller with no GSTIN (migration 102).
   * Such a seller is reported in Table 3.1 by this number, never in Table 3.
   */
  enrolment_id: string | null;
  pos_code: string | null;
  pos_label: string;
  /** Rupees, taxable value (GST extracted), supplies to unregistered persons. */
  gross_unregistered: number;
  gross_registered: number;
  returns_unregistered: number;
  returns_registered: number;
  net: number;
  igst: number;
  cgst: number;
  sgst: number;
  orders: number;
  /** Everything worth flagging beside the row, blocking or not. */
  issues: string[];
  /**
   * The subset of `issues` that actually stops this row being FILED, as
   * opposed to being worth knowing.
   *
   * The distinction matters: "we have not verified this GSTIN" is our own KYC
   * control, not the portal's — the portal validates the GSTIN itself and does
   * not care who vouched for it. Treating the two the same made the export
   * refuse every row, since nothing is verified yet. A missing GSTIN, an
   * unmappable POS or a duplicate key genuinely cannot be filed.
   */
  blockers: string[];
};

export type Gstr8Working = {
  year: number;
  month: number;
  rate: number;
  straddlesChange: boolean;
  rows: Gstr8Row[];
  totals: {
    net: number;
    igst: number;
    cgst: number;
    sgst: number;
    tcs: number;
    orders: number;
    /**
     * Net value on rows that got NO tax split, because their POS could not be
     * mapped or the collector GSTIN is unset. `tcs` excludes it, so without
     * this number the headline silently understates the liability.
     */
    unsplitNet: number;
  };
  /** Rows that cannot be filed until something is fixed. */
  blockedRows: number;
  collectorStateCode: string | null;
};

/** The operator's own TCS registration, from env. Decides intra vs inter-state. */
/** The blocker every row carries while COMPANY_GSTIN is unset (no tax split possible). */
export const COLLECTOR_MISSING = "Platform TCS GSTIN not configured";

export function collectorGstin(): string | null {
  return process.env.COMPANY_GSTIN?.trim().toUpperCase() || null;
}

export async function getGstr8Working(year: number, month: number): Promise<Gstr8Working> {
  const sb = supabaseAdmin();
  const { rate, straddlesChange } = tcsRateForPeriod(year, month);
  const collectorState = stateCodeFromGstin(collectorGstin());

  // Delivered parcels, by the month they were delivered. The period is the
  // India calendar month (IST = UTC+5:30), as GST periods are.
  const IST_MS = 330 * 60 * 1000;
  const from = new Date(Date.UTC(year, month - 1, 1) - IST_MS).toISOString();
  const to = new Date(Date.UTC(year, month, 1) - IST_MS).toISOString();
  // Paged: a select stops at 1000 rows without saying so.
  const parcels: { order_id: string; seller_id: string; tcs_taxable_value: number }[] = [];
  for (let page = 0; ; page++) {
    const { data: cons, error: consErr } = await sb
      .from("order_consignments")
      .select("order_id, seller_id, tcs_taxable_value")
      .eq("status", "delivered")
      .gte("delivered_at", from)
      .lt("delivered_at", to)
      .order("order_id")
      .order("seller_id")
      .range(page * 1000, page * 1000 + 999);
    if (consErr) throw consErr;
    parcels.push(...((cons ?? []) as typeof parcels));
    if ((cons ?? []).length < 1000) break;
  }
  if (parcels.length === 0) {
    return emptyWorking(year, month, rate, straddlesChange, collectorState);
  }

  // POS per order, off the address snapshot taken at order time. Chunked
  // because `in` with thousands of ids is refused.
  const posByOrder = new Map<string, string | null>();
  const returnLines: { order_id: string; seller_id: string; amount: number; order_item_id: string | null }[] = [];
  // The GST rate frozen on each order line (migration 103), so a return comes
  // off at the rate the goods were sold at.
  const rateByItem = new Map<string, number | null>();
  const ids = [...new Set(parcels.map(p => p.order_id))];
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    const [{ data: orders, error }, { data: rets, error: retsErr }, { data: rates, error: ratesErr }] = await Promise.all([
      sb.from("orders").select("id, address_snapshot").in("id", chunk),
      // A rejected return is not a return: the goods stayed with the customer,
      // so its value must not come off the seller's supplies.
      sb
        .from("return_items")
        .select("order_id, order_item_id, seller_id, amount, returns!inner(status)")
        .in("order_id", chunk)
        .neq("returns.status", "rejected"),
      // Separate read: without the column every line reads as the platform rate.
      sb.from("order_items").select("id, gst_rate_pct").in("order_id", chunk)
    ]);
    if (error) throw error;
    if (retsErr) throw retsErr;
    for (const o of (orders ?? []) as { id: string; address_snapshot: Record<string, unknown> | null }[]) {
      const state = typeof o.address_snapshot?.state === "string" ? (o.address_snapshot.state as string) : null;
      posByOrder.set(o.id, stateCodeFromName(state));
    }
    if (!ratesErr) {
      for (const r of (rates ?? []) as { id: string; gst_rate_pct: number | string | null }[]) {
        rateByItem.set(r.id, r.gst_rate_pct === null ? null : Number(r.gst_rate_pct));
      }
    }
    returnLines.push(...((rets ?? []) as unknown as typeof returnLines));
  }

  const sellerIds = [...new Set(parcels.map(p => p.seller_id).filter((s): s is string => !!s))];
  const [sellers, verifications] = await Promise.all([
    sellerNames(sellerIds),
    verifiedGstins(sellerIds)
  ]);

  // Group by (seller, POS) — the row key GSTR-8 Table 3 uses.
  const acc = new Map<string, Gstr8Row & { orderIds: Set<string> }>();
  const rowFor = (sellerId: string, orderId: string) => {
    const pos = posByOrder.get(orderId) ?? null;
    return acc.get(`${sellerId}|${pos ?? "?"}`);
  };

  for (const item of parcels) {
    if (!item.seller_id) continue;
    const pos = posByOrder.get(item.order_id) ?? null;
    const key = `${item.seller_id}|${pos ?? "?"}`;
    let row = acc.get(key);
    if (!row) {
      const seller = sellers.get(item.seller_id);
      const gstin = seller?.gstin ?? null;
      row = {
        seller_id: item.seller_id,
        business_name: seller?.business_name ?? "Unknown seller",
        gstin,
        gstin_verified: verifications.get(item.seller_id) === gstin && !!gstin,
        enrolment_id: gstin ? null : seller?.enrolment_id ?? null,
        pos_code: pos,
        pos_label: pos ? posLabel(pos) : "Unmapped state",
        gross_unregistered: 0,
        gross_registered: 0,
        returns_unregistered: 0,
        returns_registered: 0,
        net: 0,
        igst: 0,
        cgst: 0,
        sgst: 0,
        orders: 0,
        issues: [],
        blockers: [],
        orderIds: new Set<string>()
      };
      acc.set(key, row);
    }
    // Already the taxable value — extracted from the GST-inclusive prices when
    // the parcel was stamped, not re-derived here.
    row.gross_unregistered = round2(row.gross_unregistered + Number(item.tcs_taxable_value ?? 0));
    row.orderIds.add(item.order_id);
  }

  // Returned value comes off the seller whose goods came back. `amount` is
  // GST-inclusive like a line total, so the taxable part is extracted to sit on
  // the same footing as the gross above.
  const inPeriod = new Set(parcels.map(p => `${p.order_id}|${p.seller_id}`));
  for (const line of returnLines) {
    // Only goods from a parcel reported in this period: another seller's box
    // in the same order may not be delivered yet.
    if (!inPeriod.has(`${line.order_id}|${line.seller_id}`)) continue;
    const row = rowFor(line.seller_id, line.order_id);
    // A return against a parcel not delivered in this period has no row to
    // reduce; it belongs to the period the supply was reported in.
    if (!row) continue;
    const rate = lineGstPct(line.order_item_id ? rateByItem.get(line.order_item_id) : null);
    row.returns_unregistered = round2(row.returns_unregistered + taxableValue(Number(line.amount ?? 0), rate));
  }

  const rows: Gstr8Row[] = [];
  for (const row of acc.values()) {
    row.orders = row.orderIds.size;
    row.gross_unregistered = round2(row.gross_unregistered);
    row.net = round2(
      row.gross_unregistered + row.gross_registered - row.returns_unregistered - row.returns_registered
    );
    // Place of supply decides the heads. With no collector GSTIN configured we
    // cannot tell intra from inter, so the split is left empty and flagged
    // rather than guessed — guessing would put tax under the wrong head.
    // A seller with no GSTIN has no TCS at all (Notification 37/2023, migration
    // 102) — their supplies go in Table 3.1, without tax.
    if (collectorState && row.pos_code && row.gstin) {
      const split = splitTcs(row.net, rate, row.pos_code !== collectorState);
      row.igst = split.igst;
      row.cgst = split.cgst;
      row.sgst = split.sgst;
    }
    const block = (text: string) => {
      row.issues.push(text);
      row.blockers.push(text);
    };
    if (!row.gstin) {
      block(
        row.enrolment_id
          ? `Unregistered supplier — reported in Table 3.1 by enrolment no. ${row.enrolment_id}, not in Table 3`
          : "No GSTIN and no GST enrolment number on the seller record"
      );
    }
    // Advisory, not blocking — see the note on `blockers`.
    else if (!row.gstin_verified) row.issues.push("GSTIN not verified with the GST department");
    if (!row.pos_code) block("Delivery state could not be mapped to a POS code");
    if (!collectorState) block(COLLECTOR_MISSING);
    const { orderIds: _drop, ...clean } = row;
    rows.push(clean);
  }

  // The return is keyed on (GSTIN, POS) and the portal refuses a repeat: "POS
  // for same GSTIN cannot be repeated in a tax-period". Two seller ACCOUNTS
  // sharing one GSTIN produce exactly that the moment both ship to the same
  // state, so it is caught here rather than at upload — and it is the concrete
  // harm behind the one-account-per-GSTIN rule, not a theoretical one.
  const seen = new Map<string, Gstr8Row[]>();
  for (const row of rows) {
    if (!row.gstin || !row.pos_code) continue;
    const key = `${row.gstin}|${row.pos_code}`;
    const list = seen.get(key) ?? [];
    list.push(row);
    seen.set(key, list);
  }
  for (const [, list] of seen) {
    if (list.length < 2) continue;
    const names = list.map(r => r.business_name).join(" and ");
    for (const row of list) {
      const text = `Same GSTIN and POS as ${list.length - 1} other row (${names}) — the return cannot hold both`;
      row.issues.push(text);
      // Blocking: the portal refuses a repeated (GSTIN, POS) outright.
      row.blockers.push(text);
    }
  }

  rows.sort((a, b) => b.net - a.net || a.business_name.localeCompare(b.business_name));

  const totals = rows.reduce(
    (t, r) => ({
      net: round2(t.net + r.net),
      igst: round2(t.igst + r.igst),
      cgst: round2(t.cgst + r.cgst),
      sgst: round2(t.sgst + r.sgst),
      tcs: round2(t.tcs + r.igst + r.cgst + r.sgst),
      orders: t.orders + r.orders,
      // A row with value but no tax split is value the total cannot speak for.
      unsplitNet: round2(t.unsplitNet + (r.igst + r.cgst + r.sgst === 0 ? r.net : 0))
    }),
    { net: 0, igst: 0, cgst: 0, sgst: 0, tcs: 0, orders: 0, unsplitNet: 0 }
  );

  return {
    year,
    month,
    rate,
    straddlesChange,
    rows,
    totals,
    blockedRows: rows.filter(r => r.blockers.length > 0).length,
    collectorStateCode: collectorState
  };
}

/** Taxable value inside a GST-inclusive amount, at `ratePct`: 1180 at 18% → 1000. */
function taxableValue(inclusive: number, ratePct: number): number {
  return round2(inclusive / (1 + ratePct / 100));
}

function emptyWorking(
  year: number,
  month: number,
  rate: number,
  straddlesChange: boolean,
  collectorStateCode: string | null
): Gstr8Working {
  return {
    year,
    month,
    rate,
    straddlesChange,
    rows: [],
    totals: { net: 0, igst: 0, cgst: 0, sgst: 0, tcs: 0, orders: 0, unsplitNet: 0 },
    blockedRows: 0,
    collectorStateCode
  };
}

async function sellerNames(
  ids: string[]
): Promise<Map<string, { business_name: string; gstin: string | null; enrolment_id: string | null }>> {
  const out = new Map<string, { business_name: string; gstin: string | null; enrolment_id: string | null }>();
  if (ids.length === 0) return out;
  const sb = supabaseAdmin();
  const [{ data: sellers }, { data: apps }, { data: enrol, error: enrolErr }] = await Promise.all([
    sb.from("sellers").select("user_id, business_name, gst_number").in("user_id", ids),
    sb.from("seller_applications").select("user_id, gst_number").in("user_id", ids).eq("status", "approved"),
    // Separate read so the page still works on a database without migration 102.
    sb.from("sellers").select("user_id, gst_enrolment_id").in("user_id", ids)
  ]);
  // Same fallback as liveIdentity(): migration 061's backfill leaves
  // sellers.gst_number NULL for anyone who never edited their details.
  const appGstin = new Map(
    ((apps ?? []) as { user_id: string; gst_number: string | null }[]).map(a => [a.user_id, a.gst_number])
  );
  const enrolment = new Map<string, string | null>();
  if (!enrolErr) {
    for (const e of (enrol ?? []) as { user_id: string; gst_enrolment_id: string | null }[]) {
      enrolment.set(e.user_id, e.gst_enrolment_id);
    }
  }
  for (const s of (sellers ?? []) as { user_id: string; business_name: string; gst_number: string | null }[]) {
    out.set(s.user_id, {
      business_name: s.business_name,
      gstin: s.gst_number || appGstin.get(s.user_id) || null,
      enrolment_id: enrolment.get(s.user_id) ?? null
    });
  }
  return out;
}

async function verifiedGstins(ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (ids.length === 0) return out;
  const sb = supabaseAdmin();
  const { data } = await sb.from("gst_verifications").select("user_id, gstin").in("user_id", ids);
  for (const v of (data ?? []) as { user_id: string; gstin: string }[]) out.set(v.user_id, v.gstin);
  return out;
}

// --- Readiness -------------------------------------------------------------

export type GstReadiness = {
  sellers: number;
  verified: number;
  unverifiedWithGstin: number;
  noGstin: number;
  /** GSTINs claimed by more than one seller account — only one can ever verify. */
  sharedGstins: { gstin: string; sellers: { business_name: string; seller_code: string | null }[] }[];
  collectorGstinSet: boolean;
  providerConfigured: boolean;
};

/**
 * What stands between today and being able to file. Every number here is a
 * count of something a person has to act on, not a metric.
 */
export async function getGstReadiness(): Promise<GstReadiness> {
  const sb = supabaseAdmin();
  const [{ data: sellers }, { data: apps }, { data: verifications }] = await Promise.all([
    sb.from("sellers").select("user_id, business_name, seller_code, gst_number"),
    sb.from("seller_applications").select("user_id, gst_number").eq("status", "approved"),
    sb.from("gst_verifications").select("user_id, gstin")
  ]);

  const appGstin = new Map(
    ((apps ?? []) as { user_id: string; gst_number: string | null }[]).map(a => [a.user_id, a.gst_number])
  );
  const verified = new Set(((verifications ?? []) as { user_id: string }[]).map(v => v.user_id));

  const rows = ((sellers ?? []) as {
    user_id: string;
    business_name: string;
    seller_code: string | null;
    gst_number: string | null;
  }[]).map(s => ({
    ...s,
    gstin: s.gst_number ?? appGstin.get(s.user_id) ?? null,
    isVerified: verified.has(s.user_id)
  }));

  const byGstin = new Map<string, { business_name: string; seller_code: string | null }[]>();
  for (const r of rows) {
    if (!r.gstin) continue;
    const list = byGstin.get(r.gstin) ?? [];
    list.push({ business_name: r.business_name, seller_code: r.seller_code });
    byGstin.set(r.gstin, list);
  }

  return {
    sellers: rows.length,
    verified: rows.filter(r => r.isVerified).length,
    unverifiedWithGstin: rows.filter(r => !r.isVerified && r.gstin).length,
    noGstin: rows.filter(r => !r.gstin).length,
    sharedGstins: [...byGstin.entries()]
      .filter(([, list]) => list.length > 1)
      .map(([gstin, list]) => ({ gstin, sellers: list })),
    collectorGstinSet: !!collectorGstin(),
    providerConfigured: !!process.env.GSTN_CLIENT_ID
  };
}
