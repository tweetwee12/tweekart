import { NextResponse } from "next/server";
import { requireB2BUser } from "@/features/b2b/auth";
import { listActiveBankAccounts } from "@/features/b2b/checkout";

export async function GET() {
  const auth = await requireB2BUser();
  if (!auth.ok) return NextResponse.json({ items: [] }, { status: 403 });
  return NextResponse.json({ items: await listActiveBankAccounts() });
}
