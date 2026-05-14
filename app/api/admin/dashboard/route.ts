import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { getAdminDashboard } from "@/features/admin/server";

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  return NextResponse.json(await getAdminDashboard());
}
