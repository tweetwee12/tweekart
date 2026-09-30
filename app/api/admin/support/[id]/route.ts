import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { replyAsSupport, type TicketStatus } from "@/features/support/server";

const STATUSES: TicketStatus[] = ["open", "awaiting_customer", "resolved", "closed"];

// POST /api/admin/support/[id]  { body?, status? } — reply and/or set status.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const status = STATUSES.includes(body?.status) ? (body.status as TicketStatus) : undefined;
  const result = await replyAsSupport(auth.userId, id, { body: typeof body?.body === "string" ? body.body : "", status });
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
