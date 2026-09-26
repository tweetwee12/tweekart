import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { listHsnPage, setHsnRatesBulk, type HsnRateEdit, type HsnRateFilter } from "@/features/admin/server/hsn";
import { writeAuditLog } from "@/features/admin/audit";

// The grid's endpoints. Separate from /api/admin/hsn, which serves the picker's
// relevance search and single-code edits: this one pages the whole master in a
// stable order and saves a screenful of rate edits at once.

const RATE_FILTERS: HsnRateFilter[] = ["all", "rated", "unrated", "in_use"];

// GET /api/admin/hsn/browse?q=&kind=hsn&rate=unrated&chapter=84&page=1&pageSize=50
export async function GET(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: "forbidden" }, { status: 403 });

  const sp = new URL(req.url).searchParams;
  const kind = sp.get("kind");
  const rate = sp.get("rate") as HsnRateFilter | null;
  const chapter = (sp.get("chapter") ?? "").trim();

  try {
    const page = await listHsnPage({
      q: (sp.get("q") ?? "").trim().slice(0, 100),
      kind: kind === "hsn" || kind === "sac" ? kind : null,
      rate: rate && RATE_FILTERS.includes(rate) ? rate : "all",
      chapter: /^\d{2}$/.test(chapter) ? chapter : null,
      page: Number(sp.get("page")) || 1,
      pageSize: Number(sp.get("pageSize")) || 50
    });
    return NextResponse.json({ ok: true, ...page });
  } catch (err) {
    return NextResponse.json({ ok: false, reason: (err as Error).message }, { status: 500 });
  }
}

// PATCH /api/admin/hsn/browse  { edits: [{ code, gst_rate_pct, rate_note?, keywords? }] }
export async function PATCH(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: "forbidden" }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const raw = body?.edits;
  if (!Array.isArray(raw) || raw.length === 0) {
    return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  }
  // A screenful at a time. The cap is a guard against a runaway client, not a
  // policy: the grid never holds more than one page of edits.
  if (raw.length > 200) return NextResponse.json({ ok: false, reason: "too_many_edits" }, { status: 400 });

  const edits: HsnRateEdit[] = raw.map((e: Record<string, unknown>) => {
    const r = e?.gst_rate_pct;
    return {
      code: String(e?.code ?? "").trim(),
      // "" and null both mean "no rate". 0 is a real rate and must survive.
      gst_rate_pct: r === null || r === "" || r === undefined ? null : Number(r),
      rate_note: typeof e?.rate_note === "string" ? e.rate_note : null,
      ...(typeof e?.keywords === "string" ? { keywords: e.keywords } : {})
    };
  });

  const result = await setHsnRatesBulk(auth.userId, edits);

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "hsn_code",
    entity_id: null,
    action: "hsn_rate_set",
    payload: {
      bulk: true,
      saved: result.saved,
      failed: result.failed.length,
      codes: edits.slice(0, 50).map(e => e.code)
    }
  });

  return NextResponse.json(result);
}
