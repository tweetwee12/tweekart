import { NextResponse } from "next/server";
import { requireAgent } from "@/features/agent/auth";
import { getCoinSummary } from "@/features/agent/server";

export async function GET() {
  const auth = await requireAgent();
  if (!auth.ok) return NextResponse.json({ reason: auth.reason }, { status: 403 });
  const summary = await getCoinSummary(auth.agent.user_id);
  return NextResponse.json({ agent: auth.agent, summary });
}
