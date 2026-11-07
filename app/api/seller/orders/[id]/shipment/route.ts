import { NextResponse } from "next/server";
import { requireSeller } from "@/features/seller/auth";
import { bookSellerShipment, cancelSellerShipment, type BookingFailure } from "@/features/shipping/booking";
import { normalizeEwayBillNo } from "@/lib/gst-invoice";

// POST   /api/seller/orders/[id]/shipment  — book (or resume booking) this seller's consignment
// DELETE /api/seller/orders/[id]/shipment  — cancel it, before the courier collects it
//
// The seller is always the caller's own account: a seller can only ever book or
// cancel their own part of an order, never another seller's consignment.

const STATUS: Partial<Record<BookingFailure | "not_cancellable", number>> = {
  not_your_order: 404,
  not_found: 404,
  in_progress: 409,
  not_bookable: 409,
  not_cancellable: 409,
  package_not_stated: 422,
  no_pickup_address: 422,
  no_delivery_address: 422,
  no_seller_alternate_phone: 422,
  eway_bill_required: 422,
  not_serviceable: 422,
  rejected: 422,
  not_configured: 503,
  unreachable: 502
};

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireSeller();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  if (auth.suspended) return NextResponse.json({ ok: false, reason: "suspended" }, { status: 403 });
  const { id } = await params;

  // Optional { ewbn }: the e-way bill for a parcel worth over ₹50,000 (106).
  // Sent but malformed is refused here rather than quietly ignored.
  // Optional { warehouse_id }: ship from that warehouse (109) instead of the
  // main one. Checked against the seller's own warehouses inside the booking.
  const body = (await req.json().catch(() => ({}))) as { ewbn?: unknown; warehouse_id?: unknown };
  const given = typeof body?.ewbn === "string" && body.ewbn.trim() !== "";
  const ewayBillNo = given ? normalizeEwayBillNo(body.ewbn) : null;
  if (given && !ewayBillNo) {
    return NextResponse.json(
      { ok: false, reason: "invalid_eway_bill", message: "An e-way bill number is 12 digits." },
      { status: 400 }
    );
  }

  const warehouseId = typeof body?.warehouse_id === "string" && body.warehouse_id.trim() ? body.warehouse_id.trim() : null;
  if (warehouseId && !/^[0-9a-f-]{36}$/i.test(warehouseId)) {
    return NextResponse.json({ ok: false, reason: "invalid_warehouse", message: "Pick a warehouse from the list." }, { status: 400 });
  }

  const result = await bookSellerShipment(id, auth.userId, auth.userId, { ewayBillNo, warehouseId });
  if (result.ok) return NextResponse.json(result);
  return NextResponse.json(result, { status: STATUS[result.reason] ?? 400 });
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireSeller();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  if (auth.suspended) return NextResponse.json({ ok: false, reason: "suspended" }, { status: 403 });
  const { id } = await params;

  const result = await cancelSellerShipment(id, auth.userId);
  if (result.ok) return NextResponse.json(result);
  return NextResponse.json(result, { status: STATUS[result.reason] ?? 400 });
}
