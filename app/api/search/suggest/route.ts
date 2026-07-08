import { NextResponse } from "next/server";
import { getSearchSuggestions } from "@/features/search/suggest";

// GET /api/search/suggest?q=… — storefront typeahead. Cookieless + edge-cached.
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams.get("q") ?? "";
  const data = await getSearchSuggestions(q);
  return NextResponse.json(data, {
    headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" }
  });
}
