import { NextResponse } from "next/server";
import { getAuthUserId } from "@/features/cart/server";
import { deleteAddress } from "@/features/addresses/server";

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getAuthUserId();
  if (!userId) return NextResponse.json({ ok: false }, { status: 401 });
  const { id } = await params;
  await deleteAddress(userId, id);
  return NextResponse.json({ ok: true });
}
