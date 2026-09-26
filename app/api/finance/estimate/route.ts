import { NextResponse } from "next/server";
import { requireSeller } from "@/features/seller/auth";
import { denyResponse } from "@/lib/api-guard";
import { estimateEarnings } from "@/features/finance/server";

// POST /api/finance/estimate  { price, category_slug?, product_id?, weight_kg?, length_cm?, width_cm?, height_cm? }
// (also /api/v1/finance/estimate). The seller earnings calculator on Add /
// Edit Product: what a sale at this price settles to, by the same
// finance_breakdown() every real order uses (migration 083).
export async function POST(req: Request) {
  const auth = await requireSeller();
  if (!auth.ok) return denyResponse(auth.reason);
  const body = await req.json().catch(() => ({}));
  const price = Number(body?.price);
  if (!Number.isFinite(price) || price <= 0 || price > 10_000_000) {
    return NextResponse.json({ ok: false, reason: "invalid_price" }, { status: 400 });
  }
  const categorySlug = typeof body?.category_slug === "string" && body.category_slug ? body.category_slug : null;
  const productId = typeof body?.product_id === "string" && /^[0-9a-f-]{36}$/i.test(body.product_id) ? body.product_id : null;
  // The package size as typed in the form, so an unsaved product gets a delivery rate too.
  const dim = (k: string) => Number(body?.[k]);
  const pkg = ["weight_kg", "length_cm", "width_cm", "height_cm"].every(k => dim(k) > 0 && dim(k) < 1000)
    ? { weightKg: dim("weight_kg"), lengthCm: dim("length_cm"), widthCm: dim("width_cm"), heightCm: dim("height_cm") }
    : null;
  const estimate = await estimateEarnings(auth.userId, { price, categorySlug, productId, pkg });
  return NextResponse.json({ ok: true, estimate }, { headers: { "Cache-Control": "no-store" } });
}
