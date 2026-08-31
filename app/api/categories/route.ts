import { NextResponse } from "next/server";
import { getCategoryTaxonomy } from "@/features/categories/server";

// GET /api/categories — public, cached category taxonomy (falls back to
// DEFAULT_TAXONOMY until an admin saves a custom one).
export async function GET() {
  const mains = await getCategoryTaxonomy();
  return NextResponse.json({ mains }, { headers: { "Cache-Control": "s-maxage=300, stale-while-revalidate=600" } });
}
