import { NextResponse } from "next/server";
import { productPage } from "@/features/sdui/screens";

// GET /api/sdui/products?<listing filters>&page=N&pageSize=M
// Infinite-scroll pages for an SDUI product_grid: its `next` field points here.
// Returns { items: ProductCard[], next: string | null }.
export async function GET(req: Request) {
  const page = await productPage(new URL(req.url).searchParams);
  return NextResponse.json(page, { headers: { "Cache-Control": "s-maxage=60, stale-while-revalidate=300" } });
}
