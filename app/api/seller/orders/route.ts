import { NextResponse } from "next/server";
import { requireSeller } from "@/features/seller/auth";
import { listSellerOrders } from "@/features/seller/server";

export async function GET() {
  const auth = await requireSeller();
  if (!auth.ok) return NextResponse.json({ items: [] }, { status: 403 });
  return NextResponse.json({ items: await listSellerOrders(auth.userId) });
}
