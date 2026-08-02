import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { resolveOrCreateCategory } from "@/features/admin/reference-data";

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 80);
}

// POST /api/admin/categories  { name: string }
// Creates a new category (or returns the existing one if the slug already
// exists) — used by the homepage category strip editor's "add new category"
// flow. Categories otherwise have no standalone create UI (see
// features/admin/reference-data.ts).
export async function POST(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const name = String(body?.name ?? "").trim();
  if (name.length < 2) return NextResponse.json({ ok: false, reason: "name_required" }, { status: 400 });

  const slug = slugify(name);
  if (!slug) return NextResponse.json({ ok: false, reason: "invalid_name" }, { status: 400 });

  const category = await resolveOrCreateCategory(slug, name);
  if (!category) return NextResponse.json({ ok: false, reason: "create_failed" }, { status: 500 });

  return NextResponse.json({ ok: true, category });
}
