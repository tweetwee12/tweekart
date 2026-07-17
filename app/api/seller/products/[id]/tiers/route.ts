import { NextResponse } from "next/server";
import { requireSeller } from "@/features/seller/auth";
import { replaceSellerProductTiers } from "@/features/seller/server";
import { denyResponse } from "@/lib/api-guard";

// POST /api/seller/products/[id]/tiers  { tiers: TierInput[] }
//
// Replaces the product's whole B2B tier ladder. Seller-scoped to the caller's
// own B2B-available products. An empty array clears the ladder.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireSeller();
  if (!auth.ok) return denyResponse(auth.reason);
  if (auth.suspended) return NextResponse.json({ ok: false, reason: "suspended" }, { status: 403 });

  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const result = await replaceSellerProductTiers(auth.userId, id, body?.tiers);
  if (result.ok) return NextResponse.json(result);

  const status = result.reason === "not_found" ? 404 : result.reason === "not_b2b" ? 409 : 400;
  return NextResponse.json(result, { status });
}
