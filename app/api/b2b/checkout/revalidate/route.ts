import { NextResponse } from "next/server";
import { requireB2BUser } from "@/features/b2b/auth";
import { readB2BCart } from "@/features/b2b/cart";

export async function POST() {
  const auth = await requireB2BUser();
  if (!auth.ok) return NextResponse.json({ reason: auth.reason }, { status: 403 });
  return NextResponse.json(await readB2BCart(auth.userId));
}
