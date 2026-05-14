import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";

// POST /api/admin/cms/banners  create / upsert
// Body: { id?, image_url, title?, link_href?, placement, position, active }
export async function POST(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  if (!body?.image_url || !body?.placement) {
    return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  }

  const sb = await supabaseServer();
  const payload = {
    image_url: String(body.image_url),
    title: body.title ?? null,
    link_href: body.link_href ?? null,
    placement: String(body.placement),
    position: Math.max(0, Math.floor(Number(body.position) || 0)),
    active: body.active !== false,
    updated_at: new Date().toISOString()
  };

  if (body.id) {
    await sb.from("banners").update(payload).eq("id", body.id);
    await writeAuditLog({
      actor_user_id: auth.userId,
      entity_type: "banner",
      entity_id: body.id,
      action: "banner_update",
      payload
    });
    return NextResponse.json({ ok: true });
  } else {
    const { data } = await sb.from("banners").insert(payload).select("id").single();
    await writeAuditLog({
      actor_user_id: auth.userId,
      entity_type: "banner",
      entity_id: data?.id ?? null,
      action: "banner_create",
      payload
    });
    return NextResponse.json({ ok: true, id: data?.id });
  }
}

// DELETE /api/admin/cms/banners?id=...
export async function DELETE(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  if (!id) return NextResponse.json({ ok: false }, { status: 400 });
  const sb = await supabaseServer();
  await sb.from("banners").delete().eq("id", id);
  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "banner",
    entity_id: id,
    action: "banner_delete"
  });
  return NextResponse.json({ ok: true });
}
