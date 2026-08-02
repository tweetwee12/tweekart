import { NextResponse } from "next/server";
import { requireB2BUser } from "@/features/b2b/auth";
import { getB2BSearchSuggestions } from "@/features/b2b/suggest";
import { denyResponse } from "@/lib/api-guard";

// GET /api/b2b/search/suggest?q=… — wholesale-catalog typeahead. Gated to
// verified B2B buyers (like /api/b2b/products) since it surfaces the B2B-only
// catalog; responses are per-user, never cached.
export async function GET(req: Request) {
  const auth = await requireB2BUser();
  if (!auth.ok) return denyResponse(auth.reason);

  const q = new URL(req.url).searchParams.get("q") ?? "";
  const data = await getB2BSearchSuggestions(q);
  return NextResponse.json(data, { headers: { "Cache-Control": "private, no-store" } });
}
