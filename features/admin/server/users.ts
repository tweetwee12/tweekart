import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { getAuthUsers } from "./_auth-users";
import type { AdminUserRow, UserRole, UserStatus } from "../users";
export { USER_ROLES, USER_STATUSES } from "../users";
export type { AdminUserRow, UserRole, UserStatus } from "../users";

// ----------- Users -------------------------------------------------------

export async function listAdminUsers(opts: {
  role?: UserRole | "all";
  status?: UserStatus | "all";
  q?: string;
} = {}): Promise<AdminUserRow[]> {
  const sb = await supabaseServer();

  let pq = sb
    .from("user_profiles")
    .select("user_id, role, status, b2b_verified, created_at")
    .order("created_at", { ascending: false })
    .limit(200);
  if (opts.role && opts.role !== "all") pq = pq.eq("role", opts.role);
  if (opts.status && opts.status !== "all") pq = pq.eq("status", opts.status);
  const { data: profiles, error } = await pq;
  if (error) throw error;

  // Emails / last sign-in come from the cached auth.users snapshot.
  const authUsers = await getAuthUsers();
  const byId = new Map(authUsers.map(u => [u.id, u]));

  // Lifetime order count + spend per user, across both channels:
  //  - B2C: orders with payment_status = 'paid' (matches dashboard revenue).
  //  - B2B: orders settle by verified bank receipt, so they count once the
  //    status reaches 'payment_verified' or beyond (exclude pending/rejected/
  //    cancelled).
  // Aggregated over just the users on this page, then reduced in JS.
  const userIds = (profiles ?? []).map(p => p.user_id);
  const spendById = new Map<string, { count: number; total: number }>();
  const addSpend = (rows: { user_id: string; total: number | null }[] | null) => {
    for (const o of rows ?? []) {
      const agg = spendById.get(o.user_id) ?? { count: 0, total: 0 };
      agg.count += 1;
      agg.total += o.total ?? 0;
      spendById.set(o.user_id, agg);
    }
  };
  if (userIds.length > 0) {
    const B2B_PAID_STATUSES = ["payment_verified", "confirmed", "packed", "shipped", "delivered"];
    const [b2c, b2b] = await Promise.all([
      sb.from("orders").select("user_id, total").eq("payment_status", "paid").in("user_id", userIds),
      sb.from("b2b_orders").select("user_id, total").in("status", B2B_PAID_STATUSES).in("user_id", userIds)
    ]);
    if (b2c.error) throw b2c.error;
    if (b2b.error) throw b2b.error;
    addSpend(b2c.data);
    addSpend(b2b.data);
  }

  const rows: AdminUserRow[] = (profiles ?? []).map(p => ({
    user_id: p.user_id,
    email: byId.get(p.user_id)?.email ?? null,
    last_sign_in_at: byId.get(p.user_id)?.last_sign_in_at ?? null,
    role: p.role as UserRole,
    status: p.status as UserStatus,
    b2b_verified: !!p.b2b_verified,
    created_at: p.created_at,
    orders_count: spendById.get(p.user_id)?.count ?? 0,
    total_spent: spendById.get(p.user_id)?.total ?? 0
  }));

  const term = opts.q?.trim().toLowerCase();
  if (!term) return rows;
  return rows.filter(r => r.email?.toLowerCase().includes(term) || r.user_id.toLowerCase().includes(term));
}
