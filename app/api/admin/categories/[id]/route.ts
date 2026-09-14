import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { requireAdmin } from "@/features/admin/auth";
import { updateCategory, deleteCategory } from "@/features/admin/server/categories";

// PATCH /api/admin/categories/[id]  { name?, image_url?, parent_id? }
// parent_id moves the category under another top-level category; null promotes
// it back to top level. Omit the key entirely to leave the parent alone.
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  const { id } = await params;
  const body = await req.json().catch(() => ({}));

  const result = await updateCategory(auth.userId, id, {
    name: typeof body?.name === "string" ? body.name : undefined,
    image_url: body?.image_url === undefined ? undefined : body.image_url ? String(body.image_url) : null,
    parent_id: body?.parent_id === undefined ? undefined : body.parent_id ? String(body.parent_id) : null
  });
  if (!result.ok) return NextResponse.json(result, { status: 400 });
  revalidateTag("catalog:facets");
  revalidateTag("cms:categories");
  return NextResponse.json({ ok: true });
}

// DELETE /api/admin/categories/[id] — refuses while sub-categories or
// products still reference it.
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });
  const { id } = await params;

  const result = await deleteCategory(auth.userId, id);
  if (!result.ok) return NextResponse.json(result, { status: 400 });
  revalidateTag("catalog:facets");
  revalidateTag("cms:categories");
  return NextResponse.json({ ok: true });
}
