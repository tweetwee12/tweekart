import { NextResponse } from "next/server";
import { requireSeller } from "@/features/seller/auth";
import { denyResponse } from "@/lib/api-guard";
import { isSellerCancelReason, sellerCancelParcel } from "@/features/orders/sellerCancel";

// POST /api/seller/orders/[id]/cancel  { reason_code, note? }
// The signed-in seller cancels their own part of the order (migration 117):
// only while it is placed or accepted and not booked with the courier. Stock
// comes back, a prepaid customer is refunded for that parcel, and the order is
// cancelled when it was the last live parcel.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireSeller();
  if (!auth.ok) return denyResponse(auth.reason);
  if (auth.suspended) return NextResponse.json({ ok: false, reason: "suspended" }, { status: 403 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404 });

  const body = await req.json().catch(() => ({}));
  if (!isSellerCancelReason(body?.reason_code)) {
    return NextResponse.json({ ok: false, reason: "reason_required" }, { status: 400 });
  }
  const note = typeof body?.note === "string" ? body.note.trim().slice(0, 300) || null : null;
  if (body.reason_code === "other" && !note) {
    return NextResponse.json({ ok: false, reason: "note_required" }, { status: 400 });
  }

  const result = await sellerCancelParcel(auth.userId, id, body.reason_code, note);
  const status = result.ok ? 200 : result.reason === "not_found" ? 404 : result.reason === "failed" ? 500 : 409;
  return NextResponse.json(result, { status });
}
