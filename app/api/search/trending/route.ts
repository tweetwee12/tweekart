import { NextResponse } from "next/server";
import { getTrendingTerms } from "@/features/search/trending";

// GET /api/search/trending — popular search keywords (real, padded with a
// curated default). Edge-cacheable.
export async function GET() {
  const terms = await getTrendingTerms();
  return NextResponse.json(
    { terms },
    { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" } }
  );
}
