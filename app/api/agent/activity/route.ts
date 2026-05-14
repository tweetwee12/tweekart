import { NextResponse } from "next/server";
import { requireAgent } from "@/features/agent/auth";
import { recentReferrals, recentReferredOrders } from "@/features/agent/server";

export async function GET() {
  const auth = await requireAgent();
  if (!auth.ok) return NextResponse.json({ referrals: [], orders: [] }, { status: 403 });
  const [referrals, orders] = await Promise.all([
    recentReferrals(auth.agent.user_id),
    recentReferredOrders(auth.agent.user_id)
  ]);
  return NextResponse.json({ referrals, orders });
}
