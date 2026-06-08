import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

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
      order:orders(id, order_no, total, status, payment_status)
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
    order: { id: string; order_no: string; total: number; status: string; payment_status: string }
         | { id: string; order_no: string; total: number; status: string; payment_status: string }[]
         | null;
  }>;

  const admin = supabaseAdmin();
  const { data: authPage } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const emailById = new Map<string, string | null>(
    (authPage?.users ?? []).map(u => [u.id, u.email ?? null])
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
      user_email: emailById.get(r.user_id) ?? null
    };
  });
}
