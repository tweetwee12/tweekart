import { NextResponse } from "next/server";
import { requireSeller } from "@/features/seller/auth";
import { updateSellerPackage } from "@/features/seller/server";
import { denyResponse } from "@/lib/api-guard";

// POST /api/seller/products/[id]/package
//   { package_size, package_length_cm, package_width_cm, package_height_cm, package_weight_kg }
//
// Box size and weight without re-review, like /stock: an approved listing stays
// approved and live. Everything else still goes through the product form.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireSeller();
  if (!auth.ok) return denyResponse(auth.reason);
  if (auth.suspended) return NextResponse.json({ ok: false, reason: "suspended" }, { status: 403 });

  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
  const result = await updateSellerPackage(auth.userId, id, {
    package_size: body?.package_size,
    package_length_cm: num(body?.package_length_cm) as number,
    package_width_cm: num(body?.package_width_cm) as number,
    package_height_cm: num(body?.package_height_cm) as number,
    package_weight_kg: num(body?.package_weight_kg) as number
  });
  if (result.ok) return NextResponse.json(result);
  return NextResponse.json(result, { status: result.reason === "not_found" ? 404 : 400 });
}
