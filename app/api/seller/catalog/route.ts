import { NextResponse } from "next/server";
import { requireSeller } from "@/features/seller/auth";
import { listCatalogTemplates } from "@/features/seller/server";

export async function GET(req: Request) {
  const auth = await requireSeller();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: "forbidden" }, { status: 403 });
  const q = new URL(req.url).searchParams.get("q") ?? undefined;
  return NextResponse.json({ ok: true, items: await listCatalogTemplates(q) });
}
