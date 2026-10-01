import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { imageSearchConfig as cfg, isImageSearchConfigured } from "@/features/image-search/config";
import { serviceHealthy } from "@/features/image-search/client";
import { enqueueAll, indexStatus, retryFailed, runIndexer } from "@/features/image-search/indexer";

// Admin: search-by-photo index status and controls.
//   GET                          → status (counts, queue, failures, service health)
//   POST { action: "run" }       → one bounded indexing run (≈50 s)
//   POST { action: "retry" }     → give failed rows fresh attempts
//   POST { action: "enqueue_all" } → queue every eligible product (backfill / re-sync)
//   POST { action: "activate" }  → make this model version the searched one

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: "forbidden" }, { status: 403 });
  const [status, healthy] = await Promise.all([indexStatus(), serviceHealthy()]);
  return NextResponse.json({ ok: true, configured: isImageSearchConfigured(), service_healthy: healthy, ...status });
}

export async function POST(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: "forbidden" }, { status: 403 });
  if (!isImageSearchConfigured()) return NextResponse.json({ ok: false, reason: "disabled" }, { status: 503 });
  const { action } = (await req.json().catch(() => ({}))) as { action?: string };
  switch (action) {
    case "run": {
      const r = await runIndexer({ budgetMs: 50_000 });
      return "error" in r ? NextResponse.json({ ok: false, reason: r.error }, { status: 502 }) : NextResponse.json({ ok: true, ...r });
    }
    case "retry":
      return NextResponse.json({ ok: true, retried: await retryFailed() });
    case "enqueue_all":
      return NextResponse.json({ ok: true, queued: await enqueueAll() });
    case "activate": {
      const sb = supabaseAdmin();
      await sb.from("image_index_models").update({ status: "retired" }).eq("status", "active").neq("version", cfg.modelVersion);
      const { error } = await sb
        .from("image_index_models")
        .update({ status: "active", activated_at: new Date().toISOString() })
        .eq("version", cfg.modelVersion);
      return error ? NextResponse.json({ ok: false, reason: error.message }, { status: 500 }) : NextResponse.json({ ok: true });
    }
    default:
      return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  }
}
