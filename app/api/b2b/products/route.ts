import { NextResponse } from "next/server";
import { requireB2BUser } from "@/features/b2b/auth";
import { listB2BCatalog, B2B_PAGE_SIZE, type CatalogFilters } from "@/features/b2b/portal";
import { denyResponse } from "@/lib/api-guard";

export async function GET(req: Request) {
  const auth = await requireB2BUser();
  // PRD §14.6 — B2B pricing (tier prices in the catalog response) is only
  // ever returned to verified b2b_buyer users. Anything else is a 401/403,
  // not a silent empty list (which would mask client bugs / unauthorized callers).
  if (!auth.ok) return denyResponse(auth.reason);

  const url = new URL(req.url);
  const sp = url.searchParams;
  const pageRaw = Number(sp.get("page"));
  const filters: CatalogFilters = {
    q: sp.get("q") ?? undefined,
    category: sp.get("category") ?? undefined,
    brand: sp.getAll("brand").length ? sp.getAll("brand") : undefined,
    condition: sp
      .getAll("condition")
      .filter((c): c is "new" | "refurbished" => c === "new" || c === "refurbished"),
    page: Number.isFinite(pageRaw) && pageRaw > 0 ? Math.floor(pageRaw) : 1
  };
  if (filters.condition?.length === 0) filters.condition = undefined;

  const { items, total } = await listB2BCatalog(filters);
  return NextResponse.json({ items, total, page: filters.page, pageSize: B2B_PAGE_SIZE });
}
