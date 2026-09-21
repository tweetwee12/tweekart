import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";
import { productHasPackage } from "@/features/admin/server";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  const { id } = await params;

  // Every product needs its box size and weight: without them delivery can
  // only be charged at the flat fee and Ekart cannot be booked. A listing
  // submitted before the form required it must be completed (by the seller,
  // or here via Edit) before it goes live.
  const packaged = await productHasPackage(id);
  if (packaged === null) return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404 });
  if (!packaged) {
    return NextResponse.json(
      {
        ok: false,
        reason: "package_missing",
        message: "This product has no package size and weight. Add them (Edit) before approving."
      },
      { status: 409 }
    );
  }

  const sb = await supabaseServer();
  const { error } = await sb
    .from("products")
    .update({ approval_status: "approved", visible: true, rejection_reason: null, rejected_at: null })
    .eq("id", id);
  if (error) return NextResponse.json({ ok: false, reason: error.message }, { status: 500 });
  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "product",
    entity_id: id,
    action: "approve"
  });
  return NextResponse.json({ ok: true });
}
