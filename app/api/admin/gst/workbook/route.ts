import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { writeAuditLog } from "@/features/admin/audit";
import { loadDraft, prefillFromOrders } from "@/features/admin/server/gstr8Draft";
import { listSuppliers, sellerSuppliers } from "@/features/admin/server/gstr8Suppliers";
import { buildGstr8Workbook } from "@/features/admin/server/gstr8-workbook";
import { denyResponse } from "@/lib/api-guard";
import { FINANCIAL_YEARS, MONTHS } from "@/lib/gstr8/types";

// GET /api/admin/gst/workbook?fy=2026-27&month=September
//
// The GST portal's GSTR-8 Offline Utility (.xlsm, v7.7) filled in for one
// period, for the CA to complete, validate and generate JSON from in the
// workbook itself. Unlike Generate JSON it is not gated on validation: the
// point is that someone finishes it.
//
// Contents: the period's saved draft (all four tables); Table 3 built from the
// month's orders when the draft has none yet; both Suppliers Masters as saved,
// the registered one falling back to the sellers' GSTINs when it is empty.
export const maxDuration = 60;

export async function GET(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return denyResponse(auth.reason);

  const url = new URL(req.url);
  const fy = url.searchParams.get("fy") ?? "";
  const month = url.searchParams.get("month") ?? "";
  if (!(FINANCIAL_YEARS as readonly string[]).includes(fy) || !(MONTHS as readonly string[]).includes(month)) {
    return NextResponse.json({ ok: false, reason: "invalid_period" }, { status: 400 });
  }

  try {
    const draft = await loadDraft(fy, month);
    let tcsSource: "draft" | "orders" = "draft";
    if (draft.tcs.length === 0 || draft.unrd.length === 0) {
      const pre = await prefillFromOrders(fy, month, { allowMissingCollector: true });
      if (draft.tcs.length === 0 && pre.rows.length > 0) {
        draft.tcs = pre.rows;
        tcsSource = "orders";
      }
      // Table 3.1 — sellers with no GSTIN, by enrolment number (migration 102).
      if (draft.unrd.length === 0 && pre.unrd.length > 0) draft.unrd = pre.unrd;
    }
    const [savedRd, suppliersUnrd] = await Promise.all([listSuppliers("rd"), listSuppliers("unrd")]);
    const suppliersRd = savedRd.length > 0 ? savedRd : await sellerSuppliers();

    const file = await buildGstr8Workbook({ draft, suppliersRd, suppliersUnrd });

    await writeAuditLog({
      actor_user_id: auth.userId,
      entity_type: "gstr8_export",
      entity_id: null,
      action: "export",
      payload: {
        source: "workbook",
        period: `${fy} ${month}`,
        tcs_source: tcsSource,
        tcs: draft.tcs.length,
        unrd: draft.unrd.length,
        amend: draft.amend.length,
        amend_unrd: draft.amendUnrd.length,
        suppliers_rd: suppliersRd.length,
        suppliers_unrd: suppliersUnrd.length
      }
    });

    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    const who = draft.gstin || "Tweekart";
    const filename = `GSTR8_${who}_${month}_${fy}_${today}.xlsm`;
    return new NextResponse(Buffer.from(file), {
      headers: {
        "Content-Type": "application/vnd.ms-excel.sheet.macroEnabled.12",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store"
      }
    });
  } catch (e) {
    console.error("[gstr8] workbook build failed:", e);
    return NextResponse.json({ ok: false, reason: "build_failed" }, { status: 500 });
  }
}
