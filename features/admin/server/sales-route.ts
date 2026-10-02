import "server-only";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { denyResponse } from "@/lib/api-guard";
import { parseSalesQuery, type SalesQuery } from "../sales-query";

/**
 * Every /api/admin/sales endpoint: the admin check on the server (the role is
 * read from user_profiles, never from the request), the query parsed through
 * the same whitelist as the page, `{ ok: false, reason }` on failure, and no
 * caching anywhere — these responses carry customer and seller money.
 */
export function salesRoute<P = Record<string, string>>(
  handler: (ctx: { q: SalesQuery; params: P; adminId: string; req: Request }) => Promise<unknown>
) {
  return async (req: Request, ctx: { params: Promise<P> }) => {
    const auth = await requireAdmin();
    if (!auth.ok) return denyResponse(auth.reason);
    const sp = Object.fromEntries(new URL(req.url).searchParams.entries());
    try {
      const params = ctx?.params ? await ctx.params : ({} as P);
      const body = await handler({ q: parseSalesQuery(sp), params, adminId: auth.userId, req });
      if (body instanceof Response) return body;
      if (body === null) return NextResponse.json({ ok: false, reason: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
      return NextResponse.json({ ok: true, data: body }, { headers: { "Cache-Control": "no-store" } });
    } catch (e) {
      console.error("admin_sales_api_failed", { url: req.url, error: e instanceof Error ? e.message : String(e) });
      return NextResponse.json({ ok: false, reason: "server_error" }, { status: 500, headers: { "Cache-Control": "no-store" } });
    }
  };
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
