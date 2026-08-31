import { NextResponse } from "next/server";
import { getFilterFacets } from "@/features/products/queries";

// GET /api/products/facets — public, cached category + brand options for the
// listing filter UI. Mirrors what FilterControls.tsx/MobileFilterBar.tsx read
// server-side on web, exposed as JSON so any client can build the same
// brand/category filter chips.
export async function GET() {
  const facets = await getFilterFacets();
  return NextResponse.json(facets, { headers: { "Cache-Control": "s-maxage=300, stale-while-revalidate=600" } });
}
