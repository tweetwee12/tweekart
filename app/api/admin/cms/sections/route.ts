import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";

// PUT /api/admin/cms/sections  { surface, items: [{ id, position, active }] }
// Bulk-update positions + active flags for a surface.
export async function PUT(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const surface = String(body?.surface ?? "");
  const items = Array.isArray(body?.items) ? body.items : [];
  if (!surface || items.length === 0) {
    return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  }

  const sb = await supabaseServer();
  for (const item of items) {
    await sb
      .from("cms_sections")
      .update({
        position: Math.max(0, Math.floor(Number(item.position) || 0)),
        active: !!item.active,
        updated_at: new Date().toISOString()
      })
      .eq("id", item.id)
      .eq("surface", surface);
  }
  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "cms_section",
    entity_id: null,
    action: "cms_reorder",
    payload: { surface, count: items.length }
  });
  return NextResponse.json({ ok: true });
}
