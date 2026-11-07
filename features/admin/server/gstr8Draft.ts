import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { emptyDraft, type Gstr8Draft, type TcsRow, type UnrdRow } from "@/lib/gstr8/types";
import { MONTHS } from "@/lib/gstr8/types";
import { COLLECTOR_MISSING, getGstr8Working, collectorGstin } from "./gstr8";
import { hasValue, isFilable } from "./gstr8-json";

/**
 * Load and save the working copy of a GSTR-8 return (migration 073).
 *
 * The draft is whatever the operator has keyed into /admin/gst/utility, which
 * is a faithful rebuild of the GST portal's offline utility. It is deliberately
 * NOT the same thing as the derived working sheet on /admin/gst: that one is
 * computed from orders every time it is read and cannot be edited, this one is
 * typed by a person and persists. `prefillFromOrders` is the bridge.
 */

export async function loadDraft(fy: string, month: string): Promise<Gstr8Draft> {
  const gstin = collectorGstin() ?? "";
  const sb = supabaseAdmin();
  const { data, error } = await sb
    .from("gstr8_drafts")
    .select("gstin, fy, month, tcs, unrd, amend, amend_unrd")
    .eq("gstin", gstin)
    .eq("fy", fy)
    .eq("month", month)
    .maybeSingle();
  // A read failure must not look like "no draft yet" — that would invite
  // overwriting a month someone already keyed in.
  if (error) throw error;
  if (!data) return emptyDraft(gstin, fy, month);

  const row = data as {
    gstin: string; fy: string; month: string;
    tcs: unknown; unrd: unknown; amend: unknown; amend_unrd: unknown;
  };
  return {
    gstin: row.gstin,
    fy: row.fy,
    month: row.month,
    tcs: asArray(row.tcs),
    unrd: asArray(row.unrd),
    amend: asArray(row.amend),
    amendUnrd: asArray(row.amend_unrd)
  } as Gstr8Draft;
}

export async function saveDraft(draft: Gstr8Draft, userId: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  const sb = supabaseAdmin();
  const { error } = await sb.from("gstr8_drafts").upsert(
    {
      gstin: draft.gstin.trim().toUpperCase(),
      fy: draft.fy,
      month: draft.month,
      tcs: draft.tcs,
      unrd: draft.unrd,
      amend: draft.amend,
      amend_unrd: draft.amendUnrd,
      updated_by: userId,
      updated_at: new Date().toISOString()
    },
    { onConflict: "gstin,fy,month" }
  );
  if (error) {
    console.error("[gstr8] draft save failed:", error);
    return { ok: false, reason: error.message };
  }
  return { ok: true };
}

/**
 * Table 3 rows built from the month's orders, for the operator to review rather
 * than key in by hand.
 *
 * Only rows the portal could accept are offered: the rest are flagged on
 * /admin/gst with the reason, and silently importing an unfilable row here
 * would move the problem rather than surface it. Amounts are strings because
 * the grid edits text, exactly as a spreadsheet cell does.
 */
export async function prefillFromOrders(
  fy: string,
  month: string,
  opts: {
    /**
     * Also offer rows whose ONLY blocker is the unset COMPANY_GSTIN, with the
     * tax heads left blank. For the CA's workbook, which a person completes
     * and validates in the utility itself — never for the JSON path.
     */
    allowMissingCollector?: boolean;
  } = {}
): Promise<{ rows: TcsRow[]; unrd: UnrdRow[]; skipped: number }> {
  const monthIndex = MONTHS.indexOf(month as (typeof MONTHS)[number]);
  if (monthIndex < 0) return { rows: [], unrd: [], skipped: 0 };
  const m = /^(\d{4})-(\d{2})$/.exec(fy);
  if (!m) return { rows: [], unrd: [], skipped: 0 };
  // April–December sit in the FY's first calendar year, January–March the next.
  const year = monthIndex >= 3 ? Number(m[1]) : Number(m[1]) + 1;

  const working = await getGstr8Working(year, monthIndex + 1);
  const filable = working.rows.filter(
    r =>
      isFilable(r) ||
      (!!opts.allowMissingCollector &&
        !collectorGstin() &&
        !!r.gstin &&
        !!r.pos_code &&
        hasValue(r) &&
        r.blockers.every(b => b === COLLECTOR_MISSING))
  );

  // Table 3.1: sellers with no GSTIN, reported by their GST enrolment number
  // (Notification 37/2023, migration 102). One row per seller — the table has
  // no place-of-supply column, since they may sell only within their state —
  // with no tax, because no TCS is collected from them.
  const unrdBySeller = new Map<string, { enrolment: string; name: string; sup: number; ret: number }>();
  for (const r of working.rows) {
    if (r.gstin || !r.enrolment_id) continue;
    const acc = unrdBySeller.get(r.seller_id) ?? { enrolment: r.enrolment_id, name: r.business_name, sup: 0, ret: 0 };
    acc.sup += r.gross_registered + r.gross_unregistered;
    acc.ret += r.returns_registered + r.returns_unregistered;
    unrdBySeller.set(r.seller_id, acc);
  }
  // Any supplies or returns: a month of only returns is reported too, with a
  // negative net (returns count in the month they happen).
  const unrd: UnrdRow[] = [...unrdBySeller.values()]
    .filter(u => u.sup > 0 || u.ret > 0)
    .map(u => ({
      enrolment_no: u.enrolment,
      name: u.name,
      sup: fixed(u.sup),
      ret: fixed(u.ret),
      net: fixed(u.sup - u.ret),
      action: "Add" as const
    }));
  const inUnrd = new Set([...unrdBySeller.keys()]);

  return {
    unrd,
    rows: filable.map(r => ({
      gstin: r.gstin!,
      trade_name: r.business_name,
      pos: r.pos_code!,
      sup_reg: fixed(r.gross_registered),
      ret_reg: fixed(r.returns_registered),
      sup_unreg: fixed(r.gross_unregistered),
      ret_unreg: fixed(r.returns_unregistered),
      net: fixed(r.net),
      igst: fixed(r.igst),
      cgst: fixed(r.cgst),
      sgst: fixed(r.sgst),
      action: "Add" as const
    })),
    skipped: working.rows.filter(r => !filable.includes(r) && !inUnrd.has(r.seller_id)).length
  };
}

/** GSTINs already known to the platform — the utility's Suppliers Master-RD. */
export async function suppliersMaster(): Promise<{ gstin: string; name: string }[]> {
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
    const gstin = s.gst_number ?? appGstin.get(s.user_id) ?? null;
    if (gstin) out.set(gstin, s.business_name);
  }
  return [...out.entries()]
    .map(([gstin, name]) => ({ gstin, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

const fixed = (n: number) => (n === 0 ? "" : n.toFixed(2));

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}
