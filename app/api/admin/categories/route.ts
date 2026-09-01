import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { createCategory } from "@/features/admin/server/categories";

// POST /api/admin/categories  { name, parent_id?, image_url? }
// Creates a category or sub-category (parent_id set). Used by the Category
// management page and the homepage category strip editor's "add new" flow.
export async function POST(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const name = String(body?.name ?? "").trim();
  const parent_id = body?.parent_id ? String(body.parent_id) : null;
  const image_url = body?.image_url ? String(body.image_url) : null;

  const result = await createCategory(auth.userId, { name, parent_id, image_url });
  if (!result.ok) return NextResponse.json(result, { status: 400 });
  return NextResponse.json({ ok: true, category: result.category });
}
