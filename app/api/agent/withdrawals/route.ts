import { NextResponse } from "next/server";
import { requireAgent } from "@/features/agent/auth";
import { createWithdrawal, listWithdrawals } from "@/features/agent/server";
import { validateWithdrawalDestination } from "@/features/agent/types";

export async function GET() {
  const auth = await requireAgent();
  if (!auth.ok) return NextResponse.json({ items: [] }, { status: 403 });
  return NextResponse.json({ items: await listWithdrawals(auth.agent.user_id) });
}

export async function POST(req: Request) {
  const auth = await requireAgent();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: auth.reason }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const amount = Math.floor(Number(body?.amount ?? 0));
  const destResult = validateWithdrawalDestination(body?.destination);
  if (!destResult.ok) {
    return NextResponse.json({ ok: false, reason: "bad_destination", errors: destResult.errors }, { status: 400 });
  }
  const result = await createWithdrawal(auth.agent.user_id, amount, destResult.value);
  return NextResponse.json(result, { status: result.ok ? 200 : 409 });
}
