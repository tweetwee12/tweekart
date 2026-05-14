import { NextResponse } from "next/server";
import { requireAgent } from "@/features/agent/auth";
import { listLedger } from "@/features/agent/server";

export async function GET() {
  const auth = await requireAgent();
  if (!auth.ok) return NextResponse.json({ items: [] }, { status: 403 });
  return NextResponse.json({ items: await listLedger(auth.agent.user_id) });
}
