import { NextResponse } from "next/server";
import { requireSeller } from "@/features/seller/auth";
import { resubmitSellerProduct } from "@/features/seller/server";
import { validateProductDraft } from "@/features/seller/types";
import { hsnMasterError } from "@/features/hsn/master";
import { pickupBlockFor } from "@/features/shipping/pickup";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireSeller();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  if (auth.suspended) return NextResponse.json({ ok: false, reason: "suspended" }, { status: 403 });
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const result = validateProductDraft(body);
  if (!result.ok) return NextResponse.json({ ok: false, errors: result.errors }, { status: 400 });
  // Only a code from the CBIC master: it prints on tax invoices.
  const hsnError = await hsnMasterError(result.value.hsn_code);
  if (hsnError) return NextResponse.json({ ok: false, errors: { hsn_code: hsnError } }, { status: 400 });
  // Same gate as creation: a re-submitted listing still has to be collectible.
  const blocked = await pickupBlockFor(auth.userId);
  if (blocked) return NextResponse.json({ ok: false, ...blocked }, { status: 409 });
  const saved = await resubmitSellerProduct(auth.userId, id, result.value);
  if (!saved.ok) return NextResponse.json(saved, { status: 404 });
  return NextResponse.json({ ok: true });
}
