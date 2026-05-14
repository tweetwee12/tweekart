import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { listReviews } from "@/features/reviews/server";

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const sb = await supabaseServer();
  const { data: product } = await sb.from("products").select("id").eq("slug", slug).maybeSingle();
  if (!product) return NextResponse.json({ items: [] }, { status: 404 });
  return NextResponse.json({ items: await listReviews(product.id) });
}
