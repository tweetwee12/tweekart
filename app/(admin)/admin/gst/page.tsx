import Link from "next/link";
import { AlertTriangle, BadgeCheck, Download, FileSpreadsheet, IndianRupee, ShieldAlert, Users } from "lucide-react";
import { requireAdmin } from "@/features/admin/auth";
import { getGstReadiness, getGstr8Working, RETURNS_CAVEAT } from "@/features/admin/server/gstr8";
import { isFilable } from "@/features/admin/server/gstr8-json";
import { PageHeader } from "@/components/panel/PageHeader";
import { StatCard } from "@/components/panel/StatCard";
import { stateNameFromCode } from "@/lib/gst-state-codes";
import { GstTabs } from "@/features/admin/components/gst/GstUi";

export const dynamic = "force-dynamic";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];

const rupees = (n: number) =>
  `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * GST & TCS — the operator's own compliance surface.
 *
 * Two things live here: whether we *can* file (sellers' GSTINs proven, the
 * platform's own TCS registration configured), and what the numbers *would be*
 * for a given month. The second is a working sheet derived from orders, not a
 * ledger. Since migration 075 it is both: TCS is stamped per parcel and
 * deducted from the seller's settlement, so the figures here and the money
 * withheld are the same number.
 */
export default async function AdminGstPage({
  searchParams
}: {
  searchParams: Promise<{ y?: string; m?: string }>;
}) {
  const auth = await requireAdmin();
  if (!auth.ok) return null; // layout handles redirects

  const { y, m } = await searchParams;
  // Default to last month: GSTR-8 is filed by the 10th for the month just gone.
  const now = new Date();
  const prev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const year = clampYear(Number(y) || prev.getUTCFullYear());
  const month = clampMonth(Number(m) || prev.getUTCMonth() + 1);

  const [readiness, working] = await Promise.all([getGstReadiness(), getGstr8Working(year, month)]);

  const dueDate = new Date(Date.UTC(year, month, 10));
  const filable = readiness.collectorGstinSet && working.blockedRows === 0 && working.rows.length > 0;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="GST"
        title="GSTR-8 working sheet"
        description="Tweekart collects tax at source under section 52 and reports it monthly in GSTR-8, due the 10th of the following month. This page shows whether we can file, and what the return would say."
      />
      <GstTabs current="/admin/gst" />

      {/* Readiness — the things a person has to act on. */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          icon={Users}
          tone={readiness.verified === readiness.sellers ? "success" : "warning"}
          label="Sellers with a verified GSTIN"
          value={`${readiness.verified} / ${readiness.sellers}`}
          sub="Proven with the GST department"
          progress={readiness.sellers ? (readiness.verified / readiness.sellers) * 100 : 0}
        />
        <StatCard
          icon={ShieldAlert}
          tone={readiness.unverifiedWithGstin ? "warning" : "neutral"}
          label="GSTIN on file, unverified"
          value={String(readiness.unverifiedWithGstin)}
          sub="Can verify from their dashboard"
        />
        <StatCard
          icon={AlertTriangle}
          tone={readiness.noGstin ? "warning" : "neutral"}
          label="No GSTIN at all"
          value={String(readiness.noGstin)}
          sub="May be below the turnover threshold"
        />
        <StatCard
          icon={IndianRupee}
          tone={filable ? "success" : "warning"}
          label={`TCS liability · ${MONTHS[month - 1]} ${year}`}
          value={rupees(working.totals.tcs)}
          sub={
            // A total that silently omits rows is worse than no total: say what
            // it leaves out, in the same breath as the figure.
            working.totals.unsplitNet > 0
              ? `Excludes ${rupees(working.totals.unsplitNet)} of supplies with no tax split`
              : `At ${(working.rate * 100).toFixed(2)}% · due ${dueDate.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}`
          }
        />
      </section>

      {/* Blockers. Each is a sentence about what it stops, not a status word. */}
      {(!readiness.collectorGstinSet || !readiness.providerConfigured || readiness.sharedGstins.length > 0) && (
        <section className="rounded-xl border border-warning-500 bg-warning-50 p-5">
          <h2 className="font-display font-extrabold text-base flex items-center gap-2 text-ink-900">
            <AlertTriangle size={18} strokeWidth={1.75} className="text-warning-700" />
            Before this return can be filed
          </h2>
          <ul className="mt-3 space-y-2 text-[13px] text-ink-700">
            {!readiness.collectorGstinSet && (
              <li>
                {/* JSX drops a newline sitting directly after a closing tag, so the
                    space between these two sentences has to be explicit. */}
                <strong>The platform&apos;s own TCS registration has not been set up yet.</strong>{" "}
                Without it there is no way to tell an intra-state supply from an inter-state one, so the tax below
                cannot be split into IGST or CGST+SGST and every row is left blank.
              </li>
            )}
            {!readiness.providerConfigured && (
              <li>
                <strong>No GSP credentials are set</strong>, so sellers cannot verify their GSTIN with the GST
                department&apos;s OTP and the count above cannot move. Applications stay open while &ldquo;Require GST
                verification for new sellers&rdquo; is unticked on the Sellers page; a typed GSTIN is checked against the
                public GST register instead.
              </li>
            )}
            {readiness.sharedGstins.map(s => (
              <li key={s.gstin}>
                <strong>
                  GSTIN <span className="font-mono">{s.gstin}</span> is claimed by{" "}
                  {s.sellers.length} seller accounts
                </strong>{" "}
                — {s.sellers.map(x => `${x.business_name}${x.seller_code ? ` (${x.seller_code})` : ""}`).join(", ")}.
                A GSTIN can back only one account, so only one of them can ever verify, and their supplies would
                otherwise collapse into a single return row.
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* The working sheet. */}
      <section className="bg-white border border-ink-200 rounded-xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display font-extrabold text-base flex items-center gap-2">
              <FileSpreadsheet size={18} strokeWidth={1.75} className="text-orange-600" />
              GSTR-8 Table 3 working
            </h2>
            <p className="text-[13px] text-ink-600 mt-1 max-w-3xl">
              One row per seller GSTIN and place of supply, as the return is keyed. Derived from parcels delivered in
              the month. <strong>TCS shown here is withheld from seller settlements</strong> and reported in this
              return.
            </p>
          </div>
          <PeriodPicker year={year} month={month} />
        </div>

        <GenerateJson
          year={year}
          month={month}
          filable={working.rows.filter(isFilable).length}
          total={working.rows.length}
          hasCollectorGstin={readiness.collectorGstinSet}
        />

        {working.totals.unsplitNet > 0 && (
          <p className="mt-3 rounded-md bg-warning-50 border border-warning-500 text-warning-700 text-[13px] p-2.5 font-semibold">
            {rupees(working.totals.unsplitNet)} of net supplies carry no tax split, so the totals below are short of
            the real liability by roughly {rupees(working.totals.unsplitNet * working.rate)}. Fix the rows flagged
            under Seller before treating any figure here as the amount due.
          </p>
        )}

        {working.straddlesChange && (
          <p className="mt-3 rounded-md bg-warning-50 border border-warning-500 text-warning-700 text-[13px] p-2.5 font-semibold">
            This period straddles 10 July 2024, when TCS halved from 1% to 0.5%. Supplies before and after that
            date carry different rates; the single rate shown here is the later one.
          </p>
        )}

        {working.rows.length === 0 ? (
          <p className="text-sm text-ink-500 mt-4">No parcels were delivered and no returns refunded in {MONTHS[month - 1]} {year}.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-[13px] border-collapse">
              <thead>
                <tr className="text-left text-[11px] font-bold text-ink-600 uppercase tracking-wider border-b border-ink-200">
                  <th className="py-2 pr-3">Seller</th>
                  <th className="py-2 pr-3">GSTIN</th>
                  <th className="py-2 pr-3">POS</th>
                  <th className="py-2 pr-3 text-right">Gross (taxable)</th>
                  <th className="py-2 pr-3 text-right">Returns</th>
                  <th className="py-2 pr-3 text-right">Net</th>
                  <th className="py-2 pr-3 text-right">IGST</th>
                  <th className="py-2 pr-3 text-right">CGST</th>
                  <th className="py-2 pr-3 text-right">SGST</th>
                </tr>
              </thead>
              <tbody>
                {working.rows.map(r => (
                  <tr key={`${r.seller_id}-${r.pos_code ?? "x"}`} className="border-b border-ink-100 align-top">
                    <td className="py-2 pr-3">
                      <span className="font-semibold">{r.business_name}</span>
                      {r.issues.length > 0 && (
                        <span className="block text-[11px] text-warning-700 font-semibold mt-0.5">
                          {r.issues.join(" · ")}
                        </span>
                      )}
                    </td>
                    <td className="py-2 pr-3 font-mono whitespace-nowrap">
                      {r.gstin ?? <span className="text-danger-700">—</span>}
                      {r.gstin_verified && (
                        <BadgeCheck size={12} strokeWidth={2.5} className="inline ml-1 text-success-600" />
                      )}
                    </td>
                    <td className="py-2 pr-3 whitespace-nowrap">
                      {r.pos_code ? `${r.pos_code} · ${stateNameFromCode(r.pos_code)}` : (
                        <span className="text-danger-700">Unmapped</span>
                      )}
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">
                      {rupees(r.gross_unregistered + r.gross_registered)}
                      {r.gross_registered > 0 && (
                        <span className="block text-[11px] text-ink-500">of which to registered {rupees(r.gross_registered)}</span>
                      )}
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums text-ink-400">
                      {rupees(r.returns_unregistered + r.returns_registered)}
                      {r.returns_registered > 0 && (
                        <span className="block text-[11px] text-ink-500">of which registered {rupees(r.returns_registered)}</span>
                      )}
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums font-semibold">{rupees(r.net)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{r.igst ? rupees(r.igst) : "—"}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{r.cgst ? rupees(r.cgst) : "—"}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{r.sgst ? rupees(r.sgst) : "—"}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="font-bold border-t-2 border-ink-300">
                  <td className="py-2 pr-3" colSpan={3}>
                    {working.rows.length} rows · {working.totals.orders} orders
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums" colSpan={2} />
                  <td className="py-2 pr-3 text-right tabular-nums">{rupees(working.totals.net)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{rupees(working.totals.igst)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{rupees(working.totals.cgst)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{rupees(working.totals.sgst)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      {/* What the numbers do not yet account for. */}
      <section className="bg-white border border-ink-200 rounded-xl p-5">
        <h2 className="font-display font-extrabold text-base">How these figures are derived</h2>
        <ul className="mt-3 space-y-2 text-[13px] text-ink-700 list-disc pl-5">
          <li>
            <strong>Returns net off per seller.</strong> {RETURNS_CAVEAT}
          </li>
          <li>
            <strong>Counted when delivered.</strong> Value is taken from parcels delivered in the month (India
            time). A parcel that is placed, packed or shipped but not yet delivered is left out until the month it
            is delivered.
          </li>
          <li>
            <strong>Registered customers are the ones who gave a GSTIN.</strong> A customer who asks for a GST invoice at
            checkout gives their GSTIN; that order&apos;s value goes in the &ldquo;registered persons&rdquo; columns.
            Everyone else counts as unregistered.
          </li>
          <li>
            <strong>B2B orders are excluded.</strong> There Tweekart is the supplier of record rather than the
            operator, and section 52 covers supplies made by <em>other</em> suppliers through the platform.
          </li>
          <li>
            <strong>Taxable value, not the price paid.</strong> Prices are GST-inclusive, so the GST is extracted
            before TCS is applied — at each order line&apos;s own rate, fixed when it was ordered. Lines ordered
            before per-product rates went live, and products whose HSN has no rate set yet, use 18%.
          </li>
        </ul>
        <p className="text-[12px] text-ink-500 mt-3">
          Confirm the treatment of section 9(5) supplies with a CA before filing anything from this page.{" "}
          <Link href="/admin/sellers/master-sheet" className="text-orange-600 font-semibold hover:underline">
            Seller master sheet
          </Link>{" "}
          lists every seller&apos;s GSTIN.
        </p>
      </section>
    </div>
  );
}

/**
 * The GSTR-8 upload file, in place of keying the month into the portal's Excel
 * utility by hand.
 *
 * It says how many rows it will carry and how many it will leave behind before
 * it is pressed, because a file that quietly drops a seller is a short filing,
 * and nobody would know from the download. Rows are left behind for the reasons
 * already printed beside them in the table above.
 */
function GenerateJson({
  year,
  month,
  filable,
  total,
  hasCollectorGstin
}: {
  year: number;
  month: number;
  filable: number;
  total: number;
  hasCollectorGstin: boolean;
}) {
  const excluded = total - filable;
  const blocked = !hasCollectorGstin || filable === 0;

  return (
    <div className="mt-4 flex flex-wrap items-center gap-3 rounded-md border border-ink-200 bg-[var(--bg-page)] p-3">
      {blocked ? (
        <span className="h-10 px-4 inline-flex items-center rounded-md bg-ink-200 text-ink-500 text-sm font-bold cursor-not-allowed">
          <Download size={15} strokeWidth={2} className="mr-1.5" />
          Generate JSON
        </span>
      ) : (
        // A plain link, not fetch(): the browser's own download handling gets
        // the filename from Content-Disposition and writes the file with no
        // client-side blob juggling.
        <a
          href={`/api/admin/gst/export?y=${year}&m=${month}`}
          className="h-10 px-4 inline-flex items-center rounded-md bg-orange-500 text-white text-sm font-bold shadow-orange hover:bg-orange-600"
        >
          <Download size={15} strokeWidth={2} className="mr-1.5" />
          Generate JSON
        </a>
      )}
      <p className="text-[12px] text-ink-600 flex-1 min-w-[260px] leading-snug">
        {!hasCollectorGstin ? (
          <>The platform&apos;s TCS registration has to be set up first — the file is filed under it.</>
        ) : filable === 0 ? (
          <>No row can be filed yet. Every one is flagged above; fix those first.</>
        ) : (
          <>
            <strong>
              {filable} of {total} rows
            </strong>{" "}
            will be written.{" "}
            {excluded > 0 && (
              <span className="text-warning-700 font-semibold">
                {excluded} excluded for the reasons shown above — the file will be short by their value.{" "}
              </span>
            )}
            Verify before filing: open the GST offline utility, press &ldquo;Open Downloaded GSTR8 JSON File&rdquo;
            and select this file. If the rows land correctly, the format is right.
          </>
        )}
      </p>
    </div>
  );
}

/** Month/year links. Plain anchors so the page stays a server component. */
function PeriodPicker({ year, month }: { year: number; month: number }) {
  const at = (y: number, m: number) => `/admin/gst?y=${y}&m=${m}`;
  const prevM = month === 1 ? 12 : month - 1;
  const prevY = month === 1 ? year - 1 : year;
  const nextM = month === 12 ? 1 : month + 1;
  const nextY = month === 12 ? year + 1 : year;
  return (
    <div className="flex items-center gap-1.5 shrink-0">
      <Link
        href={at(prevY, prevM)}
        className="h-9 px-3 inline-flex items-center rounded-md border border-ink-200 text-[13px] font-bold hover:bg-ink-100"
      >
        ←
      </Link>
      <span className="h-9 px-3 inline-flex items-center rounded-md bg-ink-100 text-[13px] font-bold whitespace-nowrap">
        {MONTHS[month - 1]} {year}
      </span>
      <Link
        href={at(nextY, nextM)}
        className="h-9 px-3 inline-flex items-center rounded-md border border-ink-200 text-[13px] font-bold hover:bg-ink-100"
      >
        →
      </Link>
    </div>
  );
}

const clampMonth = (m: number) => (m >= 1 && m <= 12 ? Math.trunc(m) : 1);
const clampYear = (y: number) => (y >= 2017 && y <= 2100 ? Math.trunc(y) : new Date().getUTCFullYear());
