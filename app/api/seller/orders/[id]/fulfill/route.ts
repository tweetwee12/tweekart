import { NextResponse } from "next/server";
import { requireSeller } from "@/features/seller/auth";
import { transitionOrderStatus } from "@/features/seller/server";

// POST /api/seller/orders/[id]/fulfill  { next: "packed" | "shipped" | ... }
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireSeller();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  if (auth.suspended) return NextResponse.json({ ok: false, reason: "suspended" }, { status: 403 });
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const next = body?.next;
  const result = await transitionOrderStatus(auth.userId, id, next);
  return NextResponse.json(result, { status: result.ok ? 200 : 409 });
}
