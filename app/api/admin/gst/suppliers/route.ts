import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { denyResponse } from "@/lib/api-guard";
import {
  listSuppliers,
  saveSuppliers,
  sellerSuppliers,
  type MasterSupplier,
  type SupplierKind
} from "@/features/admin/server/gstr8Suppliers";

// GET  /api/admin/gst/suppliers?kind=rd                 -> the sheet's rows
// GET  /api/admin/gst/suppliers?kind=rd&fromSellers=1   -> rows to merge in
// POST /api/admin/gst/suppliers   { kind, rows }        -> replace the sheet
//
// Admin only: these lists are every supplier the operator files against.

const isKind = (v: string): v is SupplierKind => v === "rd" || v === "unrd";

export async function GET(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return denyResponse(auth.reason);

  const url = new URL(req.url);
  const kind = url.searchParams.get("kind") ?? "";
  if (!isKind(kind)) return NextResponse.json({ ok: false, reason: "invalid_kind" }, { status: 400 });

  if (url.searchParams.get("fromSellers") === "1") {
    // Only the registered sheet has a source; an enrolment number exists
    // nowhere in this database, so there is nothing to import for UNRD.
    if (kind !== "rd") return NextResponse.json({ ok: false, reason: "no_source" }, { status: 400 });
    return NextResponse.json({ ok: true, rows: await sellerSuppliers() });
  }

  return NextResponse.json({ ok: true, rows: await listSuppliers(kind) });
}

export async function POST(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return denyResponse(auth.reason);

  const body = await req.json().catch(() => ({}));
  const kind = String(body?.kind ?? "");
  const rows = body?.rows;
  if (!isKind(kind)) return NextResponse.json({ ok: false, reason: "invalid_kind" }, { status: 400 });
  if (!Array.isArray(rows)) return NextResponse.json({ ok: false, reason: "bad_request" }, { status: 400 });
  if (rows.length > 20000) return NextResponse.json({ ok: false, reason: "too_many_rows" }, { status: 400 });

  const result = await saveSuppliers(kind, rows as MasterSupplier[], auth.userId);
  return NextResponse.json(result, { status: result.ok ? 200 : 500 });
}
