import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { accumulatePeriod, creditNoteTaxable, monthDates, taxableOf } from "@/lib/gst/gstr8-period";
import { snapshotGstin } from "@/lib/gst/buyer-gstin";
import { posLabel, stateCodeFromGstin, stateCodeFromName } from "@/lib/gst-state-codes";
import { round2, splitTcs, tcsRateForPeriod } from "@/lib/tcs";

/**
 * The GSTR-8 Table 3 working sheet.
 *
 * Since migration 075 this reports tax that is actually WITHHELD, not an
 * estimate: `order_consignments.tcs_amount` is stamped when a parcel's lines
 * land and deducted from the seller's settlement. Returns come from the
 * seller's credit notes (migration 106), in the month each one is dated.
 *
 * Choices this derivation makes, each of which an accountant may want changed:
 *
 * - **Only delivered parcels count**, in the month of their `delivered_at`
 *   (India time). A parcel still on its way — placed, confirmed, packed or
 *   shipped — is not reported yet; it lands in the month it is delivered.
 *   Counted per parcel, so one seller's delivered box is in while another
 *   seller's box in the same order is still pending.
 * - **A B2C customer is an unregistered person unless they gave a GSTIN** at
 *   checkout for a GST invoice (lib/gst/buyer-gstin.ts, kept in the order's
 *   address snapshot). That order's value goes in the "registered persons"
 *   columns; everything else in the "unregistered" ones.
 * - **B2B orders are excluded entirely.** There Tweekart is the supplier of
 *   record rather than the operator (see lib/company.ts), and section 52 TCS
 *   applies to supplies made by OTHER suppliers through the platform.
 * - **Taxable value is extracted from the GST-inclusive line total**, at each
 *   line's own GST rate, frozen when it was ordered (migration 103; older lines
 *   at the platform 18%). TCS is on the taxable value, not on what the customer
 *   paid. Returns come off at the returned line's rate.
 * - **Delivery is not part of the supply value.** It is the operator's charge
 *   to the customer, not the seller's supply.
 * - **A return counts in the month it happens**, not the month its goods were
 *   delivered: the month of the seller's credit note (issued at refund), or
 *   the refund date for a return refunded before credit notes existed
 *   (`getReturnsInPeriod`, lib/gst/gstr8-period.ts). It reduces the row of the
 *   seller and place of supply of the original order. So a filed month never
 *   changes because of a later return, and a seller whose returns outrun
 *   their supplies in a month gets a row with a negative net and no tax —
 *   which the return accepts.
 */

export const RETURNS_CAVEAT =
  "A return counts in the month it happens — the date of the seller's credit note, issued when the refund is made — against the seller and place of supply of the original order, whichever month the goods were delivered in. That is the month the seller reports the credit note in their own GSTR-1, so both returns show the same figure, and a month already filed never changes because of a later return. Requested or approved returns that have not been refunded do not count yet.";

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
  // Returns made in this month, whichever month their goods were delivered in.
  const periodReturns = await getReturnsInPeriod(year, month);
  if (parcels.length === 0 && periodReturns.length === 0) {
    return emptyWorking(year, month, rate, straddlesChange, collectorState);
  }

  // POS per order, off the address snapshot taken at order time — the original
  // order's, for a return too. Chunked because `in` with thousands of ids is
  // refused.
  const posByOrder = new Map<string, string | null>();
  const registeredOrder = new Set<string>();
  const ids = [...new Set([...parcels.map(p => p.order_id), ...periodReturns.map(r => r.order_id)])];
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    const { data: orders, error } = await sb.from("orders").select("id, address_snapshot").in("id", chunk);
    if (error) throw error;
    for (const o of (orders ?? []) as { id: string; address_snapshot: Record<string, unknown> | null }[]) {
      const state = typeof o.address_snapshot?.state === "string" ? (o.address_snapshot.state as string) : null;
      posByOrder.set(o.id, stateCodeFromName(state));
      if (snapshotGstin(o.address_snapshot)) registeredOrder.add(o.id);
    }
  }

  // Group by (seller, POS) — the row key GSTR-8 Table 3 uses. The stamped
  // taxable value is already GST-extracted; so is a return's (from the credit
  // note's frozen lines).
  const cells = accumulatePeriod(
    parcels.map(p => ({
      seller_id: p.seller_id,
      order_id: p.order_id,
      pos: posByOrder.get(p.order_id) ?? null,
      taxable: Number(p.tcs_taxable_value ?? 0),
      registered: registeredOrder.has(p.order_id)
    })),
    periodReturns.map(r => ({
      seller_id: r.seller_id,
      order_id: r.order_id,
      pos: posByOrder.get(r.order_id) ?? null,
      taxable: r.taxable,
      registered: registeredOrder.has(r.order_id)
    }))
  );

  const sellerIds = [...new Set([...cells.values()].map(c => c.seller_id))];
  const [sellers, verifications] = await Promise.all([
    sellerNames(sellerIds),
    verifiedGstins(sellerIds)
  ]);

  const rows: Gstr8Row[] = [];
  for (const c of cells.values()) {
    const seller = sellers.get(c.seller_id);
    const gstin = seller?.gstin ?? null;
    const row: Gstr8Row = {
      seller_id: c.seller_id,
      business_name: seller?.business_name ?? "Unknown seller",
      gstin,
      gstin_verified: verifications.get(c.seller_id) === gstin && !!gstin,
      enrolment_id: gstin ? null : seller?.enrolment_id ?? null,
      pos_code: c.pos,
      pos_label: c.pos ? posLabel(c.pos) : "Unmapped state",
      // Registered = the customer gave a GSTIN at checkout (see the header).
      gross_unregistered: round2(c.gross - c.grossRegistered),
      gross_registered: round2(c.grossRegistered),
      returns_unregistered: round2(c.returns - c.returnsRegistered),
      returns_registered: round2(c.returnsRegistered),
      net: round2(c.gross - c.returns),
      igst: 0,
      cgst: 0,
      sgst: 0,
      orders: c.orderIds.size,
      issues: [],
      blockers: []
    };
    // Place of supply decides the heads. With no collector GSTIN configured we
    // cannot tell intra from inter, so the split is left empty and flagged
    // rather than guessed — guessing would put tax under the wrong head.
    // A seller with no GSTIN has no TCS at all (Notification 37/2023, migration
    // 102) — their supplies go in Table 3.1, without tax. A net of zero or less
    // carries no tax either (splitTcs returns nothing), as the utility requires.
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
    if (row.returns_unregistered + row.returns_registered > 0 && row.net <= 0) {
      row.issues.push("Returns this month equal or exceed supplies — filed with a net of zero or less and no TCS");
    }
    if (!row.pos_code) block("Delivery state could not be mapped to a POS code");
    if (!collectorState) block(COLLECTOR_MISSING);
    rows.push(row);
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
      // Only positive nets: a row of returns carries no tax anyway, and must
      // not shrink the figure for rows that should have had some.
      unsplitNet: round2(t.unsplitNet + (r.igst + r.cgst + r.sgst === 0 ? Math.max(0, r.net) : 0))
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

// --- Returns in a period ------------------------------------------------------

export type PeriodReturn = {
  return_id: string;
  order_id: string;
  seller_id: string;
  /** GST-inclusive rupees, as the credit note (or the return line) states it. */
  amount: number;
  taxable: number;
  /** "YYYY-MM-DD" — the day the return counts on. */
  date: string;
  source: "credit_note" | "refund";
  credit_note_no: string | null;
};

const missingRelation = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|could not find the table/i.test(e.message ?? ""));

/**
 * Returns that belong to a GSTR-8 month: every credit note dated in it, plus
 * any return refunded in it that has no credit note (refunded before migration
 * 106, or 106 not applied). Requested, approved and received returns that
 * have not been refunded are not returns yet — the goods may still be
 * refused — and rejected ones never are.
 */
export async function getReturnsInPeriod(year: number, month: number): Promise<PeriodReturn[]> {
  const sb = supabaseAdmin();
  const { first, nextFirst } = monthDates(year, month);
  const IST_MS = 330 * 60 * 1000;
  const from = new Date(Date.UTC(year, month - 1, 1) - IST_MS).toISOString();
  const to = new Date(Date.UTC(year, month, 1) - IST_MS).toISOString();
  const out: PeriodReturn[] = [];

  let notesAvailable = true;
  for (let page = 0; ; page++) {
    const { data, error } = await sb
      .from("credit_notes")
      .select("id, return_id, order_id, seller_id, credit_note_no, credit_note_date, amount, lines")
      .gte("credit_note_date", first)
      .lt("credit_note_date", nextFirst)
      .order("id")
      .range(page * 1000, page * 1000 + 999);
    if (missingRelation(error)) {
      notesAvailable = false;
      break;
    }
    if (error) throw error;
    for (const n of (data ?? []) as {
      return_id: string;
      order_id: string;
      seller_id: string;
      credit_note_no: string;
      credit_note_date: string;
      amount: number;
      lines: unknown;
    }[]) {
      out.push({
        return_id: n.return_id,
        order_id: n.order_id,
        seller_id: n.seller_id,
        amount: Number(n.amount),
        taxable: creditNoteTaxable(n.lines, Number(n.amount)),
        date: n.credit_note_date,
        source: "credit_note",
        credit_note_no: n.credit_note_no
      });
    }
    if ((data ?? []).length < 1000) break;
  }

  // Refunds in the month with no credit note. A refund date is preferred; a
  // return marked refunded without one counts on the day it was raised.
  const refunded: { id: string; refunded_at: string | null; created_at: string }[] = [];
  for (const q of [
    sb.from("returns").select("id, refunded_at, created_at").eq("status", "refunded").gte("refunded_at", from).lt("refunded_at", to),
    sb.from("returns").select("id, refunded_at, created_at").eq("status", "refunded").is("refunded_at", null).gte("created_at", from).lt("created_at", to)
  ]) {
    const { data, error } = await q;
    if (error) throw error;
    refunded.push(...((data ?? []) as typeof refunded));
  }
  if (refunded.length === 0) return out;

  const dateOf = new Map(refunded.map(r => [r.id, istDate(r.refunded_at ?? r.created_at)]));
  const ids = [...dateOf.keys()];
  for (let i = 0; i < ids.length; i += 300) {
    const part = ids.slice(i, i + 300);
    const [items, notes] = await Promise.all([
      sb.from("return_items").select("return_id, order_id, seller_id, order_item_id, amount").in("return_id", part),
      notesAvailable ? sb.from("credit_notes").select("return_id, seller_id").in("return_id", part) : Promise.resolve({ data: [], error: null })
    ]);
    if (items.error) throw items.error;
    if (notes.error && !missingRelation(notes.error)) throw notes.error;
    const covered = new Set(((notes.data ?? []) as { return_id: string; seller_id: string }[]).map(n => `${n.return_id}|${n.seller_id}`));
    const lines = ((items.data ?? []) as { return_id: string; order_id: string; seller_id: string; order_item_id: string | null; amount: number }[])
      .filter(l => !covered.has(`${l.return_id}|${l.seller_id}`));
    const itemIds = [...new Set(lines.map(l => l.order_item_id).filter((x): x is string => !!x))];
    const rateByItem = new Map<string, number | null>();
    if (itemIds.length) {
      // Separate, tolerant read: without migration 103 every line is the platform rate.
      const { data: rates, error } = await sb.from("order_items").select("id, gst_rate_pct").in("id", itemIds);
      if (!error) for (const r of (rates ?? []) as { id: string; gst_rate_pct: number | string | null }[]) rateByItem.set(r.id, r.gst_rate_pct === null ? null : Number(r.gst_rate_pct));
    }
    for (const l of lines) {
      const amount = Number(l.amount ?? 0);
      out.push({
        return_id: l.return_id,
        order_id: l.order_id,
        seller_id: l.seller_id,
        amount,
        taxable: round2(taxableOf(amount, l.order_item_id ? rateByItem.get(l.order_item_id) : null)),
        date: dateOf.get(l.return_id) ?? first,
        source: "refund",
        credit_note_no: null
      });
    }
  }
  return out;
}

/** The India calendar day of an instant. */
function istDate(iso: string): string {
  return new Date(Date.parse(iso) + 330 * 60 * 1000).toISOString().slice(0, 10);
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
