import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { getAuthUserId } from "@/features/cart/server";
import { upsertReview } from "@/features/reviews/server";
import { validateReviewDraft } from "@/features/reviews/types";

// POST /api/reviews  { product_slug, rating, title?, body? }
export async function POST(req: Request) {
  const userId = await getAuthUserId();
  if (!userId) return NextResponse.json({ ok: false, reason: "not_authenticated" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const slug = String(body?.product_slug ?? "");
  if (!slug) return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });

  const v = validateReviewDraft(body);
  if (!v.ok) return NextResponse.json({ ok: false, errors: v.errors }, { status: 400 });

  const sb = await supabaseServer();
  const { data: product } = await sb.from("products").select("id, approval_status, visible").eq("slug", slug).maybeSingle();
  if (!product) return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404 });
  if (product.approval_status !== "approved" || !product.visible) {
    return NextResponse.json({ ok: false, reason: "unavailable" }, { status: 409 });
  }

  const result = await upsertReview(userId, product.id, v.value);
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}
