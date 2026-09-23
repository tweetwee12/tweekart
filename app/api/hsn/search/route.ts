import { NextResponse } from "next/server";
import { getAuthUserIdFromRequest } from "@/features/cart/server";
import { searchHsnCodes } from "@/features/admin/server/hsn";

// GET /api/hsn/search?q=saree&kind=hsn&limit=12
//
// Keyword or code search over the HSN/SAC master (migration 076), for the
// picker on the seller and admin product forms. Any authenticated user: the
// master is public reference data, not scoped to anyone — but it is not open to
// anonymous callers either, since it is only ever used from inside a form.
export async function GET(req: Request) {
  const userId = await getAuthUserIdFromRequest(req);
  if (!userId) return NextResponse.json({ ok: false, reason: "not_authenticated" }, { status: 401 });

  const sp = new URL(req.url).searchParams;
  const q = (sp.get("q") ?? "").trim().slice(0, 100);
  const kindRaw = sp.get("kind");
  const kind = kindRaw === "hsn" || kindRaw === "sac" ? kindRaw : null;
  const limit = Math.min(Math.max(Number(sp.get("limit")) || 12, 1), 50);

  // An empty query would return the manager's default listing, which is not
  // what a picker wants — it should show nothing until asked.
  if (q.length < 2) return NextResponse.json({ ok: true, items: [] });

  try {
    const items = await searchHsnCodes({ q, kind, limit });
    return NextResponse.json({ ok: true, items });
  } catch (err) {
    return NextResponse.json({ ok: false, reason: (err as Error).message }, { status: 500 });
  }
}
