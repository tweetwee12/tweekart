import { NextResponse } from "next/server";
import { getAuthUserIdFromRequest } from "@/features/cart/server";
import { getCategoryAttributesBySlug } from "@/features/admin/server/categoryAttributes";

// GET /api/categories/[slug]/attributes — any authenticated user (seller,
// admin, agent all use this from the shared ProductForm to decide whether
// to show the variant builder for the selected category).
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return NextResponse.json({ ok: false, reason: "not_authenticated" }, { status: 401 });

  const { slug } = await params;
  const attributes = await getCategoryAttributesBySlug(slug);
  return NextResponse.json({ ok: true, attributes });
}
