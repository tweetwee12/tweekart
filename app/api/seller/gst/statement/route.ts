import { NextResponse } from "next/server";
import { requireSeller } from "@/features/seller/auth";
import { denyResponse } from "@/lib/api-guard";
import { csvResponse } from "@/lib/csv";
import { getSellerGstStatement } from "@/features/seller/gst-statement";
import { monthRange, statementCsv, statementWorkbook } from "@/lib/gst-statement";
import { financialYearLabel } from "@/lib/gst-invoice";
import { XLSX_CONTENT_TYPE, buildXlsx } from "@/lib/xlsx";

/**
 * GET /api/seller/gst/statement?month=2026-10[&format=xlsx] — the signed-in
 * seller's GST statement for a month (migration 106). CSV: one row per invoice
 * and credit-note line. xlsx: a summary, one sheet per GSTR-1 table (7, 4, 5,
 * 9B, 12, 13) and the same lines. Only ever the caller's own documents.
 */
export async function GET(req: Request) {
  const auth = await requireSeller();
  if (!auth.ok) return denyResponse(auth.reason);

  const url = new URL(req.url);
  const month = url.searchParams.get("month") ?? "";
  const range = monthRange(month);
  if (!range) return NextResponse.json({ ok: false, reason: "invalid_month" }, { status: 400 });

  const { statement, seller, operatorGstin, tcs } = await getSellerGstStatement(auth.userId, range);
  if (url.searchParams.get("format") !== "xlsx") {
    return csvResponse(statementCsv(statement), `tweekart-gst-statement-${month}.csv`);
  }

  const bytes = buildXlsx(
    statementWorkbook(statement, {
      sellerName: seller?.name ?? null,
      sellerGstin: seller?.gstin ?? null,
      operatorGstin,
      monthLabel: range.label,
      financialYear: financialYearLabel(range.from),
      tcs
    })
  );
  return new Response(bytes as BodyInit, {
    headers: {
      "Content-Type": XLSX_CONTENT_TYPE,
      "Content-Disposition": `attachment; filename="tweekart-gst-statement-${month}.xlsx"`,
      "Cache-Control": "no-store"
    }
  });
}
