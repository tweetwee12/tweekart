import { NextResponse } from "next/server";
import { requireAgent } from "@/features/agent/auth";
import { recentSellerSignups, recentSellerReferralOrders } from "@/features/agent/server";

export async function GET() {
  const auth = await requireAgent();
  if (!auth.ok) return NextResponse.json({ signups: [], orders: [] }, { status: 403 });
  const [signups, orders] = await Promise.all([
    recentSellerSignups(auth.agent.user_id),
    recentSellerReferralOrders(auth.agent.user_id)
  ]);
  return NextResponse.json({ signups, orders });
}
