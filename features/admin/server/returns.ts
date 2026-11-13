import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { getAuthEmailMap } from "./_auth-users";
import { presignDownload } from "@/lib/r2";
import { returnRefundLimit } from "@/features/refunds/limit";

// ----------- Returns -----------------------------------------------------

export type ReturnStatus = "requested" | "approved" | "rejected" | "received" | "refunded";

export type AdminReturnRow = {
  id: string;
  status: ReturnStatus;
  reason: string;
  refund_amount: number | null;
  reviewer_note: string | null;
  created_at: string;
  decided_at: string | null;
  received_at: string | null;
  refunded_at: string | null;
  order: {
    id: string;
    order_no: string;
    total: number;
    status: string;
    payment_status: string;
  } | null;
  user_email: string | null;
  /** 094: what the customer picked, returned and sent as evidence. */
  reason_code: string | null;
  resolution: string | null;
  items: Array<{ name: string; qty: number; variant: string | null }> | null;
  photo_urls: string[];
  refund_upi: string | null;
  payment_method: string | null;
  /**
   * For a return still to be decided: the most it may refund — the returned
   * goods after the coupon, within what is left of the order
   * (features/refunds/limit.ts). Null once decided.
   */
  refund_limit: number | null;
};

export async function listAdminReturns(
  status: ReturnStatus | "all" = "requested"
): Promise<AdminReturnRow[]> {
  const sb = await supabaseServer();
  let q = sb
    .from("returns")
    .select(`
      id, status, reason, refund_amount, reviewer_note,
      created_at, decided_at, received_at, refunded_at, user_id,
      reason_code, resolution, item_ids, photos, refund_upi,
      order:orders(id, order_no, total, status, payment_status, payment_method)
    `)
    .order("created_at", { ascending: false })
    .limit(200);
  if (status !== "all") q = q.eq("status", status);
  const { data, error } = await q;
  if (error) throw error;

  const rows = (data ?? []) as Array<{
    id: string; status: ReturnStatus; reason: string;
    refund_amount: number | null; reviewer_note: string | null;
    created_at: string; decided_at: string | null;
    received_at: string | null; refunded_at: string | null; user_id: string;
    reason_code: string | null; resolution: string | null; item_ids: string[] | null;
    photos: string[] | null; refund_upi: string | null;
    order: { id: string; order_no: string; total: number; status: string; payment_status: string }
         | { id: string; order_no: string; total: number; status: string; payment_status: string }[]
         | null;
  }>;

  const emailById = await getAuthEmailMap();

  // Names of the returned lines, one query for the page.
  const allIds = [...new Set(rows.flatMap(r => r.item_ids ?? []))];
  const lineById = new Map<string, { name: string; qty: number; variant: string | null }>();
  if (allIds.length > 0) {
    const { data: lines } = await sb.from("order_items").select("id, name, qty, variant_attributes").in("id", allIds);
    for (const l of (lines ?? []) as Array<{ id: string; name: string; qty: number; variant_attributes: Record<string, string> | null }>) {
      lineById.set(l.id, { name: l.name, qty: l.qty, variant: l.variant_attributes ? Object.values(l.variant_attributes).join(" · ") : null });
    }
  }
  // The refund limit of each return still to be decided (the approve prompt's default).
  const limits = new Map<string, number>();
  await Promise.all(
    rows
      .filter(r => r.status === "requested")
      .map(async r => {
        const order = Array.isArray(r.order) ? r.order[0] ?? null : r.order;
        if (!order) return;
        const l = await returnRefundLimit({ id: r.id, order_id: order.id, item_ids: r.item_ids }).catch(() => null);
        if (l) limits.set(r.id, l.max);
      })
  );

  // Evidence photos live in the private bucket: short-lived links, minted per view.
  const photoUrls = new Map<string, string[]>();
  await Promise.all(
    rows.map(async r => {
      const urls = await Promise.all((r.photos ?? []).map(k => presignDownload(k, 900).catch(() => null)));
      photoUrls.set(r.id, urls.filter((u): u is string => !!u));
    })
  );

  return rows.map(r => {
    const order = Array.isArray(r.order) ? r.order[0] ?? null : r.order;
    return {
      id: r.id,
      status: r.status,
      reason: r.reason,
      refund_amount: r.refund_amount,
      reviewer_note: r.reviewer_note,
      created_at: r.created_at,
      decided_at: r.decided_at,
      received_at: r.received_at,
      refunded_at: r.refunded_at,
      order,
      user_email: emailById.get(r.user_id) ?? null,
      reason_code: r.reason_code,
      resolution: r.resolution,
      items: r.item_ids
        ? r.item_ids.map(id => lineById.get(id)).filter((x): x is { name: string; qty: number; variant: string | null } => !!x)
        : null,
      photo_urls: photoUrls.get(r.id) ?? [],
      refund_upi: r.refund_upi,
      payment_method: (order as { payment_method?: string } | null)?.payment_method ?? null,
      refund_limit: limits.get(r.id) ?? null
    };
  });
}
