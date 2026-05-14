import { NextResponse } from "next/server";
import { requireB2BUser } from "@/features/b2b/auth";
import { listB2BCatalog, type CatalogFilters } from "@/features/b2b/portal";

export async function GET(req: Request) {
  const auth = await requireB2BUser();
  if (!auth.ok) return NextResponse.json({ items: [] }, { status: 403 });

  const url = new URL(req.url);
  const sp = url.searchParams;
  const filters: CatalogFilters = {
    q: sp.get("q") ?? undefined,
    category: sp.get("category") ?? undefined,
    brand: sp.getAll("brand").length ? sp.getAll("brand") : undefined,
    condition: sp
      .getAll("condition")
      .filter((c): c is "new" | "refurbished" => c === "new" || c === "refurbished")
  };
  if (filters.condition?.length === 0) filters.condition = undefined;

  return NextResponse.json({ items: await listB2BCatalog(filters) });
}
