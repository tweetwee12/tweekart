import { NextResponse } from "next/server";
import { getAuthUserIdFromRequest } from "@/features/cart/server";
import { addCustomerMessage } from "@/features/support/server";

// POST /api/support/tickets/[id]/messages  { body }
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return NextResponse.json({ ok: false, reason: "not_authenticated" }, { status: 401 });
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const result = await addCustomerMessage(userId, id, String(body?.body ?? ""));
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
