import { NextResponse } from "next/server";
import { getAuthUserIdFromRequest } from "@/features/cart/server";
import { escalateTicket } from "@/features/support/server";

// POST /api/support/tickets/[id]/escalate — once the response target has passed.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return NextResponse.json({ ok: false, reason: "not_authenticated" }, { status: 401 });
  const { id } = await params;
  const result = await escalateTicket(userId, id);
  return NextResponse.json(result, { status: result.ok ? 200 : 409 });
}
