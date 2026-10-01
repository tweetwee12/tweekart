import { NextResponse } from "next/server";
import { isImageSearchConfigured } from "@/features/image-search/config";
import { enqueueAll, runIndexer } from "@/features/image-search/indexer";

// GET/POST /api/cron/image-index — one bounded catalogue-indexing run for
// search by photo (features/image-search/indexer.ts). Daily from vercel.json,
// and the backfill CLI (scripts/image-index.mjs) calls it in a loop until the
// queue and pending rows are empty. Guarded with CRON_SECRET.

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ ok: false, reason: "not_configured" }, { status: 500 });
  if ((req.headers.get("authorization") ?? "") !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, reason: "unauthorized" }, { status: 401 });
  }
  if (!isImageSearchConfigured()) return NextResponse.json({ ok: false, reason: "disabled" }, { status: 503 });
  // ?enqueue_all=1 — the backfill CLI's first call: queue every eligible product.
  const queued = new URL(req.url).searchParams.get("enqueue_all") === "1" ? await enqueueAll() : undefined;
  const stats = await runIndexer({ budgetMs: queued === undefined ? 50_000 : 40_000 });
  if ("error" in stats) return NextResponse.json({ ok: false, reason: stats.error }, { status: 502 });
  return NextResponse.json({ ok: true, ...(queued === undefined ? {} : { enqueued: queued }), ...stats });
}

export const GET = POST;
