import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { supabaseServer } from "@/lib/supabase/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";

// cms_sections spans multiple surfaces (home, footer, ...), each with its own
// unstable_cache tag in features/cms/queries.ts. A mutation here doesn't
// always know which surface it touched (PATCH/DELETE take only an id), so
// every write just invalidates every known tag — cheap, and admin edits are
// low-frequency, so there's no reason to track it more precisely.
function revalidateCms() {
  revalidateTag("cms:home");
  revalidateTag("cms:footer");
  revalidateTag("cms:categories");
}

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
  revalidateCms();
  return NextResponse.json({ ok: true });
}

// PATCH /api/admin/cms/sections  { id, payload }
// Replaces a single section's payload (e.g. hero slides). The whole payload
// object is overwritten, so callers must send the merged result.
export async function PATCH(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const id = String(body?.id ?? "");
  const payload = body?.payload;
  if (!id || typeof payload !== "object" || payload === null) {
    return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  }

  const sb = await supabaseServer();
  const { error } = await sb
    .from("cms_sections")
    .update({ payload, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) return NextResponse.json({ ok: false, reason: "update_failed" }, { status: 500 });

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "cms_section",
    entity_id: id,
    action: "cms_payload_update"
  });
  revalidateCms();
  return NextResponse.json({ ok: true });
}

// POST /api/admin/cms/sections  { surface, kind, payload, slot? }
// Creates a new section at the end of the surface (position = max + 1). Used to
// add a category product rail from the admin CMS.
export async function POST(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const surface = String(body?.surface ?? "");
  const kind = String(body?.kind ?? "");
  const payload = body?.payload;
  if (!surface || !kind || typeof payload !== "object" || payload === null) {
    return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  }

  const sb = await supabaseServer();
  const { data: last } = await sb
    .from("cms_sections")
    .select("position")
    .eq("surface", surface)
    .order("position", { ascending: false })
    .limit(1)
    .maybeSingle();
  const position = ((last?.position as number | undefined) ?? -1) + 1;
  const slot = String(body?.slot ?? `${kind}_${Math.random().toString(36).slice(2, 8)}`);

  const { data, error } = await sb
    .from("cms_sections")
    .insert({ surface, kind, slot, position, active: true, payload, updated_at: new Date().toISOString() })
    .select("id")
    .single();
  if (error || !data) return NextResponse.json({ ok: false, reason: "create_failed" }, { status: 500 });

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "cms_section",
    entity_id: data.id,
    action: "cms_create",
    payload: { surface, kind }
  });
  revalidateCms();
  return NextResponse.json({ ok: true, id: data.id });
}

// DELETE /api/admin/cms/sections  { id }
export async function DELETE(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const id = String(body?.id ?? "");
  if (!id) return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });

  const sb = await supabaseServer();
  const { error } = await sb.from("cms_sections").delete().eq("id", id);
  if (error) return NextResponse.json({ ok: false, reason: "delete_failed" }, { status: 500 });

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "cms_section",
    entity_id: id,
    action: "cms_delete"
  });
  revalidateCms();
  return NextResponse.json({ ok: true });
}
