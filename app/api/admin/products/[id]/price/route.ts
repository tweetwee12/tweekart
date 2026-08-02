import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";

// POST /api/admin/products/[id]/price  { price: number }
//
// Admin override for a seller's listing price. Restock-style: only touches
// `price`, leaves approval_status/visible alone so the listing stays live —
// mirrors updateSellerStock's "no re-review" behavior rather than going
// through resubmitSellerProduct (which would flip the listing back to pending).
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const price = Number(body?.price);
  if (!Number.isInteger(price) || price <= 0) {
    return NextResponse.json({ ok: false, reason: "bad_price" }, { status: 400 });
  }

  const sb = await supabaseServer();
  const { data: before } = await sb.from("products").select("price").eq("id", id).maybeSingle();
  if (!before) return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404 });

  const { error } = await sb.from("products").update({ price }).eq("id", id);
  if (error) return NextResponse.json({ ok: false, reason: error.message }, { status: 500 });

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "product",
    entity_id: id,
    action: "price_set",
    payload: { from: before.price, to: price }
  });
  return NextResponse.json({ ok: true });
}
