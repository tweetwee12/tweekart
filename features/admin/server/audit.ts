import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

// ----------- Audit log ---------------------------------------------------

export type AuditLogRow = {
  id: string;
  actor_user_id: string;
  actor_email: string | null;
  entity_type: string;
  entity_id: string | null;
  action: string;
  payload: Record<string, unknown>;
  created_at: string;
};

export async function listAuditLogs(opts: {
  entity_type?: string;
  action?: string;
  // ISO date strings (yyyy-mm-dd). Inclusive on both ends.
  from?: string;
  to?: string;
  limit?: number;
} = {}): Promise<AuditLogRow[]> {
  const sb = await supabaseServer();
  let q = sb
    .from("audit_logs")
    .select("id, actor_user_id, entity_type, entity_id, action, payload, created_at")
    .order("created_at", { ascending: false })
    .limit(opts.limit ?? 100);
  if (opts.entity_type) q = q.eq("entity_type", opts.entity_type);
  if (opts.action) q = q.eq("action", opts.action);
  if (opts.from) q = q.gte("created_at", `${opts.from}T00:00:00Z`);
  if (opts.to)   q = q.lte("created_at", `${opts.to}T23:59:59Z`);
  const { data, error } = await q;
  if (error) throw error;

  const admin = supabaseAdmin();
  const { data: authPage } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const emailById = new Map<string, string | null>(
    (authPage?.users ?? []).map(u => [u.id, u.email ?? null])
  );

  return (data ?? []).map(r => ({
    id: r.id,
    actor_user_id: r.actor_user_id,
    actor_email: emailById.get(r.actor_user_id) ?? null,
    entity_type: r.entity_type,
    entity_id: r.entity_id,
    action: r.action,
    payload: (r.payload ?? {}) as Record<string, unknown>,
    created_at: r.created_at
  }));
}
