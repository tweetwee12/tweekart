import { NextResponse } from "next/server";
import { getProductBySlug } from "@/features/products/queries";

// GET /api/products/[slug]
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const product = await getProductBySlug(slug);
  if (!product) return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404 });
  return NextResponse.json({ ok: true, product }, { headers: { "Cache-Control": "s-maxage=60, stale-while-revalidate=300" } });
}
