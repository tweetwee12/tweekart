import { NextResponse } from "next/server";
import { requireSeller } from "@/features/seller/auth";
import { denyResponse } from "@/lib/api-guard";
import { createDispute, parseDisputeInput } from "@/features/seller/gstDisputes";

// POST /api/seller/gst/disputes
//   { month: "2026-10", kind, description, order_no?, claimed_amount? }
// A seller reports a TCS/GST mismatch for a return period (migration 108).
// Scoped to the signed-in seller: an order number must be one of their own.
export async function POST(req: Request) {
  const auth = await requireSeller();
  if (!auth.ok) return denyResponse(auth.reason);
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const parsed = parseDisputeInput(body);
  if (!parsed.ok) return NextResponse.json(parsed, { status: 400 });
  const res = await createDispute(auth.userId, parsed.value);
  if (res.ok) return NextResponse.json(res);
  const status = res.reason === "not_set_up" ? 503 : res.reason === "too_many_open" ? 429 : 400;
  return NextResponse.json(res, { status });
}
