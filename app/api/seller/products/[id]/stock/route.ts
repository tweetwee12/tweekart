import { NextResponse } from "next/server";
import { requireSeller } from "@/features/seller/auth";
import { updateSellerStock } from "@/features/seller/server";
import { denyResponse } from "@/lib/api-guard";

// POST /api/seller/products/[id]/stock  { stock: number }
//
// Restock without re-review: leaves approval_status/visible alone, so an
// approved listing stays live. Product-content edits still go through the
// product form, which re-submits for approval.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireSeller();
  if (!auth.ok) return denyResponse(auth.reason);
  if (auth.suspended) return NextResponse.json({ ok: false, reason: "suspended" }, { status: 403 });

  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const result = await updateSellerStock(auth.userId, id, body?.stock);
  if (result.ok) return NextResponse.json(result);
  return NextResponse.json(result, { status: result.reason === "not_found" ? 404 : 400 });
}
