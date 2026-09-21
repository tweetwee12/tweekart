import { NextResponse } from "next/server";
import { listProducts } from "@/features/products/queries";
import type { Condition, ListingFilters } from "@/lib/types";

// GET /api/products?brand=Apple&brand=Samsung&condition=refurbished&priceMin=10000&priceMax=80000&sort=price-asc&page=1&pageSize=50
export async function GET(req: Request) {
  const url = new URL(req.url);
  const sp = url.searchParams;

  const all = (k: string) => sp.getAll(k);
  const one = (k: string) => sp.get(k) ?? undefined;

  const condition = all("condition").filter((c): c is Condition => c === "new" || c === "refurbished");

  const filters: ListingFilters = {
    q: one("q"),
    brand: all("brand").length ? all("brand") : undefined,
    processor: all("processor").length ? all("processor") : undefined,
    condition: condition.length ? condition : undefined,
    priceMin: one("priceMin") ? Number(one("priceMin")) : undefined,
    priceMax: one("priceMax") ? Number(one("priceMax")) : undefined,
    category: one("category"),
    sort: (one("sort") as ListingFilters["sort"]) ?? "relevance",
    page: one("page") ? Number(one("page")) : 1,
    // Clamped to MAX_PAGE_SIZE inside listProducts, so a hand-crafted
    // ?pageSize=100000 can't turn this into a full-catalogue dump.
    pageSize: one("pageSize") ? Number(one("pageSize")) : undefined
  };

  try {
    const { items, total } = await listProducts(filters);
    return NextResponse.json({ items, total }, { headers: { "Cache-Control": "s-maxage=60, stale-while-revalidate=300" } });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
