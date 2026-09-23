import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { refreshHsnUsage, searchHsnCodes, setHsnRate } from "@/features/admin/server/hsn";
import { writeAuditLog } from "@/features/admin/audit";

// GET /api/admin/hsn?q=saree&kind=hsn&unrated=1 — the manager's search.
export async function GET(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: "forbidden" }, { status: 403 });

  const sp = new URL(req.url).searchParams;
  const kindRaw = sp.get("kind");
  try {
    const items = await searchHsnCodes({
      q: (sp.get("q") ?? "").trim().slice(0, 100),
      kind: kindRaw === "hsn" || kindRaw === "sac" ? kindRaw : null,
      limit: Math.min(Math.max(Number(sp.get("limit")) || 50, 1), 100),
      onlyUnrated: sp.get("unrated") === "1"
    });
    return NextResponse.json({ ok: true, items });
  } catch (err) {
    return NextResponse.json({ ok: false, reason: (err as Error).message }, { status: 500 });
  }
}

// PUT /api/admin/hsn  { code, gst_rate_pct: number|null, rate_note?, keywords? }
//
// Sets the GST rate (and optionally the search keywords) on one code.
// `gst_rate_pct: null` clears it — 0 is a real rate (nil-rated goods), so the
// two can never be conflated.
export async function PUT(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: "forbidden" }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  const code = String(body?.code ?? "").trim();
  const raw = body?.gst_rate_pct;
  const gst_rate_pct = raw === null || raw === "" || raw === undefined ? null : Number(raw);

  const result = await setHsnRate(auth.userId, code, {
    gst_rate_pct,
    rate_note: typeof body?.rate_note === "string" ? body.rate_note : null,
    keywords: typeof body?.keywords === "string" ? body.keywords : undefined
  });
  if (!result.ok) return NextResponse.json(result, { status: 400 });

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "hsn_code",
    entity_id: null,
    action: "hsn_rate_set",
    payload: { code, gst_rate_pct, rate_note: body?.rate_note ?? null, keywords: body?.keywords ?? null }
  });
  return NextResponse.json({ ok: true });
}

// POST /api/admin/hsn  { action: "refresh_usage" }
// Recounts how many listings use each code, for the manager's "in use" column.
export async function POST(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: "forbidden" }, { status: 403 });

  const body = await req.json().catch(() => ({}));
  if (body?.action !== "refresh_usage") {
    return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  }
  const touched = await refreshHsnUsage();
  return NextResponse.json({ ok: true, touched });
}
