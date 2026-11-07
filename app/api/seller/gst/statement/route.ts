import { NextResponse } from "next/server";
import { requireSeller } from "@/features/seller/auth";
import { denyResponse } from "@/lib/api-guard";
import { csvResponse } from "@/lib/csv";
import { getSellerGstStatement } from "@/features/seller/gst-statement";
import { monthRange, statementCsv } from "@/lib/gst-statement";

/**
 * GET /api/seller/gst/statement?month=2026-10 — the signed-in seller's GST
 * statement for a month as CSV: one row per invoice and credit-note line
 * (migration 106). Only ever the caller's own documents.
 */
export async function GET(req: Request) {
  const auth = await requireSeller();
  if (!auth.ok) return denyResponse(auth.reason);

  const month = new URL(req.url).searchParams.get("month") ?? "";
  const range = monthRange(month);
  if (!range) return NextResponse.json({ ok: false, reason: "invalid_month" }, { status: 400 });

  const { statement } = await getSellerGstStatement(auth.userId, range);
  return csvResponse(statementCsv(statement), `tweekart-gst-statement-${month}.csv`);
}
