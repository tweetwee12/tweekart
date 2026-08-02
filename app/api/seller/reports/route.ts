import { NextResponse } from "next/server";
import { requireSeller } from "@/features/seller/auth";
import { getSellerGrowthReport } from "@/features/seller/server";

export async function GET(req: Request) {
  const auth = await requireSeller();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  const url = new URL(req.url);
  const to = url.searchParams.get("to") ?? new Date().toISOString();
  const fromDefault = new Date(Date.now() - 30 * 86400 * 1000).toISOString();
  const from = url.searchParams.get("from") ?? fromDefault;
  return NextResponse.json(await getSellerGrowthReport(auth.userId, from, to));
}
