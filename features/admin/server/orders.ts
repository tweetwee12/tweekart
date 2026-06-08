import "server-only";
import { supabaseServer } from "@/lib/supabase/server";

const ALLOWED_ORDER_STATUSES = [
  "placed",
  "confirmed",
  "packed",
  "shipped",
  "delivered",
  "cancelled"
] as const;
export type AdminOrderStatus = (typeof ALLOWED_ORDER_STATUSES)[number];

export function isAllowedOrderStatus(s: string): s is AdminOrderStatus {
  return (ALLOWED_ORDER_STATUSES as readonly string[]).includes(s);
}

// ----------- Orders ------------------------------------------------------

export async function listAdminOrders(opts: { status?: string; type?: "b2c" | "b2b" | "all"; q?: string }) {
  const sb = await supabaseServer();
  const type = opts.type ?? "all";

  const b2cPromise = type === "b2b" ? Promise.resolve({ data: [] as Array<Record<string, unknown>> }) :
    sb
      .from("orders")
      .select("id, order_no, status, payment_status, payment_method, total, placed_at, created_at, user_id")
      .order("created_at", { ascending: false })
      .limit(60)
      .then(async res => {
        let rows = res.data ?? [];
        if (opts.status) rows = rows.filter((r) => r.status === opts.status);
        return { data: rows.map(r => ({ ...r, order_type: "b2c" as const })) };
      });

  const b2bPromise = type === "b2c" ? Promise.resolve({ data: [] as Array<Record<string, unknown>> }) :
    sb
      .from("b2b_orders")
      .select("id, order_no, status, total, submitted_at, created_at, user_id")
      .order("created_at", { ascending: false })
      .limit(60)
      .then(async res => {
        let rows = res.data ?? [];
        if (opts.status) rows = rows.filter((r) => r.status === opts.status);
        return { data: rows.map(r => ({ ...r, order_type: "b2b" as const, placed_at: r.submitted_at, payment_status: null, payment_method: "bank_transfer" })) };
      });

  const [b2c, b2b] = await Promise.all([b2cPromise, b2bPromise]);
  const merged = [...(b2c.data ?? []), ...(b2b.data ?? [])].sort((a, b) =>
    String(b.created_at).localeCompare(String(a.created_at))
  );
  if (opts.q) {
    const term = opts.q.toLowerCase();
    return merged.filter(r => String(r.order_no ?? "").toLowerCase().includes(term));
  }
  return merged;
}
