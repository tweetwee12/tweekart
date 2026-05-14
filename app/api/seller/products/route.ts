import { NextResponse } from "next/server";
import { requireSeller } from "@/features/seller/auth";
import { createSellerProduct, listSellerProducts } from "@/features/seller/server";
import { validateProductDraft } from "@/features/seller/types";

export async function GET() {
  const auth = await requireSeller();
  if (!auth.ok) return NextResponse.json({ items: [] }, { status: 403 });
  return NextResponse.json({ items: await listSellerProducts(auth.userId) });
}

export async function POST(req: Request) {
  const auth = await requireSeller();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: "forbidden" }, { status: 403 });
  if (auth.suspended) return NextResponse.json({ ok: false, reason: "suspended" }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const result = validateProductDraft(body);
  if (!result.ok) return NextResponse.json({ ok: false, errors: result.errors }, { status: 400 });
  const created = await createSellerProduct(auth.userId, result.value);
  return NextResponse.json({ ok: true, ...created });
}
