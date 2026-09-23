import Link from "next/link";
import { requireAdmin } from "@/features/admin/auth";
import { loadDraft } from "@/features/admin/server/gstr8Draft";
import { listSuppliers } from "@/features/admin/server/gstr8Suppliers";
import { collectorGstin } from "@/features/admin/server/gstr8";
import { Gstr8Utility } from "@/features/admin/components/Gstr8Utility";
import { PageHeader } from "@/components/panel/PageHeader";
import { MONTHS } from "@/lib/gstr8/types";

export const dynamic = "force-dynamic";

/**
 * The GST portal's GSTR-8 Offline Utility, rebuilt here.
 *
 * Separate page from /admin/gst on purpose. That one DERIVES a month from
 * orders and cannot be edited; this one is the filing tool — typed by a person,
 * saved, validated and exported. "Fill Table 3 from orders" is the bridge
 * between them, so the derived figures are a starting point rather than
 * something to copy by hand.
 */
export default async function Gstr8UtilityPage({
  searchParams
}: {
  searchParams: Promise<{ fy?: string; month?: string }>;
}) {
  const auth = await requireAdmin();
  if (!auth.ok) return null; // layout handles redirects

  const { fy, month } = await searchParams;
  // Default to last month, as the return is filed by the 10th for the month
  // just gone. April–December sit in the FY's first calendar year.
  const prev = new Date();
  prev.setUTCMonth(prev.getUTCMonth() - 1);
  const pm = prev.getUTCMonth();
  const py = prev.getUTCFullYear();
  const defaultFy = pm >= 3 ? `${py}-${String((py + 1) % 100).padStart(2, "0")}` : `${py - 1}-${String(py % 100).padStart(2, "0")}`;

  const period = {
    fy: fy ?? defaultFy,
    month: month && (MONTHS as readonly string[]).includes(month) ? month : MONTHS[pm]
  };

  const [draft, rd, unrd] = await Promise.all([
    loadDraft(period.fy, period.month),
    listSuppliers("rd"),
    listSuppliers("unrd")
  ]);
  const hasGstin = !!collectorGstin();

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Money"
        title="GSTR-8 utility"
        description="The GST portal's offline utility, rebuilt here: the same four sheets, the same validation rules, and the same JSON to upload. Nothing is filed from this page — it produces the file you upload at gst.gov.in."
        actions={
          <Link
            href="/admin/gst"
            className="h-10 px-4 inline-flex items-center rounded-md border border-ink-300 text-sm font-bold hover:bg-ink-100"
          >
            GST &amp; TCS
          </Link>
        }
      />

      {!hasGstin && (
        <div className="rounded-xl border border-warning-500 bg-warning-50 p-4 text-[13px] text-ink-700">
          <strong>The platform&apos;s TCS registration has not been set up yet</strong>, so the return has no operator to be
          filed under. You can key rows in and save them, but the file cannot be generated until it is.
        </div>
      )}

      <Gstr8Utility initialDraft={draft} initialRd={rd} initialUnrd={unrd} />
    </div>
  );
}
