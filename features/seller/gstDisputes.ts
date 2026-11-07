import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { comparePeriods, istToday, periodOf, type Period } from "@/lib/gst/compliance";

/**
 * A seller's TCS/GST mismatch complaints (migration 108) — raised from
 * /seller/gst, answered from /admin/gst/reconciliation.
 *
 * Every query is scoped by the seller id a guard returned (seller side) or
 * runs behind requireAdmin (admin side); the table itself is service-role only.
 * Reads tolerate the table being absent (before 108 is applied): the seller
 * card and the admin queue then say "not available yet" instead of failing.
 */

export const DISPUTE_KINDS = {
  tcs_amount: "TCS amount is wrong",
  missing_parcel: "A parcel is missing",
  not_in_gstr2b: "TCS not showing in my GSTR-2B",
  wrong_gstin: "Wrong GSTIN used",
  other: "Something else"
} as const;
export type DisputeKind = keyof typeof DISPUTE_KINDS;

export type GstDispute = {
  id: string;
  case_no: string;
  seller_id: string;
  period_year: number;
  period_month: number;
  order_id: string | null;
  order_no: string | null;
  kind: DisputeKind;
  claimed_amount: number | null;
  description: string;
  status: "open" | "resolved" | "rejected";
  admin_reply: string | null;
  resolved_at: string | null;
  created_at: string;
};

const COLS = "id, case_no, seller_id, period_year, period_month, order_id, kind, claimed_amount, description, status, admin_reply, resolved_at, created_at";

const missing = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|could not find the table/i.test(e.message ?? ""));

async function withOrderNos(rows: Record<string, unknown>[]): Promise<GstDispute[]> {
  const ids = [...new Set(rows.map(r => r.order_id).filter((x): x is string => typeof x === "string"))];
  const nos = new Map<string, string>();
  if (ids.length) {
    const { data } = await supabaseAdmin().from("orders").select("id, order_no").in("id", ids);
    for (const o of (data ?? []) as { id: string; order_no: string }[]) nos.set(o.id, o.order_no);
  }
  return rows.map(r => ({
    ...(r as unknown as GstDispute),
    claimed_amount: r.claimed_amount == null ? null : Number(r.claimed_amount),
    order_no: typeof r.order_id === "string" ? nos.get(r.order_id) ?? null : null
  }));
}

export async function listSellerDisputes(sellerId: string): Promise<{ available: boolean; items: GstDispute[] }> {
  const { data, error } = await supabaseAdmin()
    .from("gst_disputes")
    .select(COLS)
    .eq("seller_id", sellerId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (missing(error)) return { available: false, items: [] };
  if (error) throw error;
  return { available: true, items: await withOrderNos((data ?? []) as Record<string, unknown>[]) };
}

export type DisputeInput = {
  period: Period;
  kind: DisputeKind;
  order_no: string | null;
  claimed_amount: number | null;
  description: string;
};

export function parseDisputeInput(body: Record<string, unknown>, now = new Date()): { ok: true; value: DisputeInput } | { ok: false; reason: string } {
  const m = /^(\d{4})-(\d{2})$/.exec(String(body.month ?? ""));
  if (!m) return { ok: false, reason: "bad_month" };
  const period = { year: Number(m[1]), month: Number(m[2]) };
  if (period.month < 1 || period.month > 12 || comparePeriods(period, periodOf(istToday(now))) > 0) return { ok: false, reason: "bad_month" };
  const kind = String(body.kind ?? "");
  if (!(kind in DISPUTE_KINDS)) return { ok: false, reason: "bad_kind" };
  const description = String(body.description ?? "").trim();
  if (description.length < 10) return { ok: false, reason: "description_too_short" };
  if (description.length > 2000) return { ok: false, reason: "description_too_long" };
  const orderNo = String(body.order_no ?? "").trim().toUpperCase() || null;
  let claimed: number | null = null;
  if (body.claimed_amount !== undefined && body.claimed_amount !== null && String(body.claimed_amount).trim() !== "") {
    const n = Number(String(body.claimed_amount).replace(/[₹,\s]/g, ""));
    if (!Number.isFinite(n) || n < 0 || n > 1e9) return { ok: false, reason: "bad_amount" };
    claimed = Math.round(n * 100) / 100;
  }
  return { ok: true, value: { period, kind: kind as DisputeKind, order_no: orderNo, claimed_amount: claimed, description } };
}

/**
 * Raise a dispute. An order number, when given, must be one of this seller's
 * own orders — a seller cannot attach somebody else's order to a complaint.
 */
export async function createDispute(sellerId: string, input: DisputeInput): Promise<{ ok: true; case_no: string } | { ok: false; reason: string }> {
  const sb = supabaseAdmin();
  let orderId: string | null = null;
  if (input.order_no) {
    const { data: order } = await sb.from("orders").select("id").eq("order_no", input.order_no).maybeSingle();
    const id = (order as { id: string } | null)?.id;
    if (!id) return { ok: false, reason: "order_not_found" };
    const { data: own } = await sb.from("order_consignments").select("order_id").eq("order_id", id).eq("seller_id", sellerId).maybeSingle();
    if (!own) return { ok: false, reason: "order_not_found" };
    orderId = id;
  }
  const { count } = await sb
    .from("gst_disputes")
    .select("id", { count: "exact", head: true })
    .eq("seller_id", sellerId)
    .eq("status", "open");
  // A runaway form, not a real backlog: a seller with this many open cases
  // should wait for answers.
  if ((count ?? 0) >= 20) return { ok: false, reason: "too_many_open" };

  const { data, error } = await sb
    .from("gst_disputes")
    .insert({
      seller_id: sellerId,
      period_year: input.period.year,
      period_month: input.period.month,
      order_id: orderId,
      kind: input.kind,
      claimed_amount: input.claimed_amount,
      description: input.description
    })
    .select("case_no")
    .single();
  if (missing(error)) return { ok: false, reason: "not_set_up" };
  if (error) throw error;
  return { ok: true, case_no: (data as { case_no: string }).case_no };
}

// --- Admin -------------------------------------------------------------------

export async function listAdminDisputes(): Promise<{ available: boolean; items: (GstDispute & { seller_name: string })[] }> {
  const sb = supabaseAdmin();
  const { data, error } = await sb.from("gst_disputes").select(COLS).order("created_at", { ascending: false }).limit(300);
  if (missing(error)) return { available: false, items: [] };
  if (error) throw error;
  const rows = await withOrderNos((data ?? []) as Record<string, unknown>[]);
  const sellerIds = [...new Set(rows.map(r => r.seller_id))];
  const names = new Map<string, string>();
  if (sellerIds.length) {
    const { data: s } = await sb.from("sellers").select("user_id, business_name, seller_code").in("user_id", sellerIds);
    for (const r of (s ?? []) as { user_id: string; business_name: string; seller_code: string | null }[]) {
      names.set(r.user_id, `${r.business_name}${r.seller_code ? ` (${r.seller_code})` : ""}`);
    }
  }
  const items = rows.map(r => ({ ...r, seller_name: names.get(r.seller_id) ?? "Unknown seller" }));
  // Open first, oldest open at the top: it has waited longest.
  items.sort((a, b) =>
    a.status === "open" && b.status === "open"
      ? a.created_at.localeCompare(b.created_at)
      : a.status === "open"
        ? -1
        : b.status === "open"
          ? 1
          : b.created_at.localeCompare(a.created_at)
  );
  return { available: true, items };
}

export async function countOpenDisputes(): Promise<number | null> {
  const { count, error } = await supabaseAdmin().from("gst_disputes").select("id", { count: "exact", head: true }).eq("status", "open");
  if (error) return null;
  return count ?? 0;
}

/** Answer and close (or re-open) a dispute. Returns the row before, for the audit log. */
export async function answerDispute(
  adminId: string,
  id: string,
  status: "open" | "resolved" | "rejected",
  reply: string
): Promise<{ ok: true; before: Record<string, unknown>; after: Record<string, unknown> } | { ok: false; reason: string }> {
  const text = reply.trim();
  if (status !== "open" && text.length < 5) return { ok: false, reason: "reply_required" };
  if (text.length > 2000) return { ok: false, reason: "reply_too_long" };
  const sb = supabaseAdmin();
  const { data: before, error: readErr } = await sb.from("gst_disputes").select(COLS).eq("id", id).maybeSingle();
  if (missing(readErr)) return { ok: false, reason: "not_set_up" };
  if (readErr) throw readErr;
  if (!before) return { ok: false, reason: "not_found" };
  const now = new Date().toISOString();
  const { data: after, error } = await sb
    .from("gst_disputes")
    .update({
      status,
      admin_reply: text || null,
      resolved_by: status === "open" ? null : adminId,
      resolved_at: status === "open" ? null : now,
      updated_at: now
    })
    .eq("id", id)
    .select(COLS)
    .single();
  if (error) throw error;
  return { ok: true, before: before as Record<string, unknown>, after: after as Record<string, unknown> };
}
