import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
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
  const admin = supabaseAdmin();

  let pq = sb
    .from("user_profiles")
    .select("user_id, role, status, b2b_verified, created_at")
    .order("created_at", { ascending: false })
    .limit(200);
  if (opts.role && opts.role !== "all") pq = pq.eq("role", opts.role);
  if (opts.status && opts.status !== "all") pq = pq.eq("status", opts.status);
  const { data: profiles, error } = await pq;
  if (error) throw error;

  // Pull emails / last sign-in from auth.users via the service role.
  const { data: authPage } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const byId = new Map<string, { email: string | null; last_sign_in_at: string | null }>();
  for (const u of authPage?.users ?? []) {
    byId.set(u.id, { email: u.email ?? null, last_sign_in_at: u.last_sign_in_at ?? null });
  }

  const rows: AdminUserRow[] = (profiles ?? []).map(p => ({
    user_id: p.user_id,
    email: byId.get(p.user_id)?.email ?? null,
    last_sign_in_at: byId.get(p.user_id)?.last_sign_in_at ?? null,
    role: p.role as UserRole,
    status: p.status as UserStatus,
    b2b_verified: !!p.b2b_verified,
    created_at: p.created_at
  }));

  const term = opts.q?.trim().toLowerCase();
  if (!term) return rows;
  return rows.filter(r => r.email?.toLowerCase().includes(term) || r.user_id.toLowerCase().includes(term));
}
