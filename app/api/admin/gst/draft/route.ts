import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { denyResponse } from "@/lib/api-guard";
import { loadDraft, prefillFromOrders, saveDraft } from "@/features/admin/server/gstr8Draft";
import { isGstr8PeriodLocked } from "@/features/admin/server/gstFilings";
import { validateDraft } from "@/lib/gstr8/validate";
import { FINANCIAL_YEARS, MONTHS, type Gstr8Draft } from "@/lib/gstr8/types";

// GET  /api/admin/gst/draft?fy=2026-27&month=September            -> the saved draft
// GET  /api/admin/gst/draft?fy=…&month=…&prefill=1                -> Table 3 rows from orders
// POST /api/admin/gst/draft   { draft }                           -> save
//
// Admin only: a draft holds every seller's GSTIN and turnover for the month.

const validPeriod = (fy: string, month: string) =>
  (FINANCIAL_YEARS as readonly string[]).includes(fy) && (MONTHS as readonly string[]).includes(month);

export async function GET(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return denyResponse(auth.reason);

  const url = new URL(req.url);
  const fy = url.searchParams.get("fy") ?? "";
  const month = url.searchParams.get("month") ?? "";
  if (!validPeriod(fy, month)) {
    return NextResponse.json({ ok: false, reason: "invalid_period" }, { status: 400 });
  }

  if (url.searchParams.get("prefill") === "1") {
    const { rows, unrd, skipped } = await prefillFromOrders(fy, month);
    return NextResponse.json({ ok: true, rows, unrd, skipped });
  }

  const draft = await loadDraft(fy, month);
  return NextResponse.json({ ok: true, draft, validation: validateDraft(draft) });
}

export async function POST(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return denyResponse(auth.reason);

  const body = await req.json().catch(() => ({}));
  const draft = body?.draft as Gstr8Draft | undefined;
  if (!draft || typeof draft !== "object") {
    return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  }
  if (!validPeriod(draft.fy, draft.month)) {
    return NextResponse.json({ ok: false, reason: "invalid_period" }, { status: 400 });
  }
  for (const key of ["tcs", "unrd", "amend", "amendUnrd"] as const) {
    if (!Array.isArray(draft[key])) {
      return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
    }
  }
  // A cap, so a runaway client cannot push an unbounded document into jsonb.
  // The portal takes 15,000 records per upload; this is per sheet.
  if (["tcs", "unrd", "amend", "amendUnrd"].some(k => (draft[k as "tcs"] as unknown[]).length > 15000)) {
    return NextResponse.json({ ok: false, reason: "too_many_rows" }, { status: 400 });
  }

  // A month recorded as filed is locked (migration 105). The database trigger
  // refuses the write regardless; asking first returns a reason the grid can
  // put in words instead of a 500.
  if (await isGstr8PeriodLocked(draft.gstin, draft.fy, draft.month)) {
    return NextResponse.json({ ok: false, reason: "period_locked" }, { status: 409 });
  }

  const saved = await saveDraft(draft, auth.userId);
  if (!saved.ok) {
    const locked = /period_locked/.test(saved.reason);
    return NextResponse.json(locked ? { ok: false, reason: "period_locked" } : saved, { status: locked ? 409 : 500 });
  }

  // Validation is returned, never enforced on save: the utility lets you save a
  // half-finished sheet and tells you what is wrong. Only the JSON export gates.
  return NextResponse.json({ ok: true, validation: validateDraft(draft) });
}
