import { NextResponse } from "next/server";
import { requireSeller } from "@/features/seller/auth";
import { bookSellerShipment, cancelSellerShipment, type BookingFailure } from "@/features/shipping/booking";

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
  not_serviceable: 422,
  rejected: 422,
  not_configured: 503,
  unreachable: 502
};

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireSeller();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  if (auth.suspended) return NextResponse.json({ ok: false, reason: "suspended" }, { status: 403 });
  const { id } = await params;

  const result = await bookSellerShipment(id, auth.userId, auth.userId);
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
