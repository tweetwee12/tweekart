import Link from "next/link";
import { AlertTriangle, CalendarClock, CircleAlert, Info, IndianRupee, Landmark, PackageSearch, Users } from "lucide-react";
import { requireAdmin } from "@/features/admin/auth";
import { getComplianceDashboard } from "@/features/admin/server/gstCompliance";
import { PageHeader } from "@/components/panel/PageHeader";
import { StatCard } from "@/components/panel/StatCard";
import { Card, Chip, FilingChip, GstTabs, NotSetUp, fmtDay, inr } from "@/features/admin/components/gst/GstUi";
import { MONTH_NAMES, periodLabel, type Period } from "@/lib/gst/compliance";
import { stateNameFromCode } from "@/lib/gst-state-codes";

export const dynamic = "force-dynamic";

/**
 * GST compliance dashboard — the first page of the GST section: what is owed
 * this month and last, what falls due next, every month's filing status, and
 * the list of things to fix. Each figure links to the page that explains it.
 */
export default async function GstCompliancePage() {
  const auth = await requireAdmin();
  if (!auth.ok) return null;

  const d = await getComplianceDashboard();
  const dueNow = d.grid.filter(g => g.state.kind === "overdue").length;
  const nextGstr8 = d.deadlines.find(x => x.id.startsWith("gstr8-") && x.daysLeft >= 0);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="GST"
        title="GST compliance"
        description="TCS the platform collects under section 52, the GSTR-8 it files every month, and everything that has to be right before it can."
      />
      <GstTabs current="/admin/gst/compliance" />

      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          icon={IndianRupee}
          tone="neutral"
          label={`TCS so far · ${shortMonth(d.current)}`}
          value={inr(d.thisMonth.tcs)}
          sub={`${(d.rate * 100).toFixed(2)}% of ${inr(d.thisMonth.net)}`}
        />
        <StatCard
          icon={IndianRupee}
          tone={d.lastMonth.tcs > 0 ? "warning" : "neutral"}
          label={`TCS due · ${shortMonth(d.previous)}`}
          value={inr(d.lastMonth.tcs)}
          sub={nextGstr8 && nextGstr8.period.month === d.previous.month ? `By ${fmtDay(nextGstr8.due)}` : "Due the 10th"}
        />
        <StatCard
          icon={CalendarClock}
          tone={dueNow ? "danger" : "success"}
          label="Returns overdue"
          value={String(dueNow)}
          sub={dueNow ? "See filing status" : "None on record"}
        />
        <StatCard
          icon={Users}
          tone={d.sellers.inactive || d.sellers.shared ? "danger" : d.sellers.unchecked ? "warning" : "success"}
          label="Sellers to review"
          value={String(d.sellers.needsLook)}
          sub={`of ${d.sellers.sellers} active sellers`}
        />
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <div className="xl:col-span-2 space-y-5">
          <Card
            title="Needs attention"
            description="Each item is something a person has to do. The most serious are first."
          >
            {d.alerts.length === 0 ? (
              <p className="text-sm text-success-700 font-semibold">Nothing to fix right now.</p>
            ) : (
              <ul className="divide-y divide-ink-100">
                {d.alerts.map((a, i) => {
                  const Icon = a.level === "danger" ? AlertTriangle : a.level === "warning" ? CircleAlert : Info;
                  const color = a.level === "danger" ? "text-danger-700" : a.level === "warning" ? "text-warning-700" : "text-ink-500";
                  return (
                    <li key={i} className="py-2.5 flex gap-3">
                      <Icon size={17} strokeWidth={2} className={`shrink-0 mt-0.5 ${color}`} />
                      <div className="min-w-0 flex-1">
                        <div className="text-[13px] font-bold text-ink-900">{a.title}</div>
                        <div className="text-[12px] text-ink-600 mt-0.5">{a.detail}</div>
                      </div>
                      {a.href && (
                        <Link href={a.href} className="shrink-0 text-[12px] font-bold text-orange-600 hover:underline self-center">
                          Open
                        </Link>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card
            title="Filing status"
            description={
              <>
                Every month since launch, per state where the platform holds a TCS registration (and any state whose
                sellers had supplies that month). &ldquo;Orders now&rdquo; is what the GSTR-8 working sheet says today.
              </>
            }
            actions={
              <Link href="/admin/gst/filings" className="h-9 px-3 inline-flex items-center rounded-md border border-ink-200 text-[13px] font-bold hover:bg-ink-100">
                Record a filing
              </Link>
            }
          >
            {!d.filingsAvailable && <div className="mb-3"><NotSetUp migration="105" /></div>}
            {d.grid.length === 0 ? (
              <p className="text-[13px] text-ink-600">
                No TCS registration is recorded yet and no seller with a GSTIN has had a delivery, so there is no
                return to track. Once the platform is registered, set <span className="font-mono">COMPANY_GSTIN</span>{" "}
                and record each month&apos;s filing on{" "}
                <Link href="/admin/gst/filings" className="text-orange-600 font-semibold hover:underline">Filings &amp; challans</Link>.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-[13px]">
                  <thead>
                    <tr className="text-left text-[11px] font-bold text-ink-600 uppercase tracking-wider border-b border-ink-200">
                      <th className="py-2 pr-3">Month</th>
                      <th className="py-2 pr-3">State</th>
                      <th className="py-2 pr-3">Due</th>
                      <th className="py-2 pr-3 text-right">TCS (orders now)</th>
                      <th className="py-2 pr-3 text-right">Paid</th>
                      <th className="py-2 pr-3">ARN</th>
                      <th className="py-2 pr-3">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.grid.map(g => (
                      <tr key={`${g.period.year}-${g.period.month}-${g.state_code}`} className="border-b border-ink-100">
                        <td className="py-2 pr-3 whitespace-nowrap">
                          <Link href={`/admin/gst/filings?y=${g.period.year}&m=${g.period.month}`} className="font-semibold hover:text-orange-600">
                            {periodLabel(g.period)}
                          </Link>
                        </td>
                        <td className="py-2 pr-3 whitespace-nowrap">{g.state_code} · {g.state_name}</td>
                        <td className="py-2 pr-3 whitespace-nowrap">{fmtDay(g.due)}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{g.generated.net === 0 ? "Nil" : inr(g.generated.tcs)}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{g.challans.length ? inr(g.deposited) : "—"}</td>
                        <td className="py-2 pr-3 font-mono text-[12px]">{g.filing?.arn ?? "—"}</td>
                        <td className="py-2 pr-3"><FilingChip state={g.state} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card
            title={`TCS so far this month, by state · ${periodLabel(d.current)}`}
            description="Grouped by the state of the seller's GSTIN — the registration it is filed and paid under. Counted on delivery, as GSTR-8 is."
          >
            {d.thisMonth.byState.length === 0 ? (
              <p className="text-[13px] text-ink-600">No parcel from a seller with a GSTIN has been delivered this month yet.</p>
            ) : (
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="text-left text-[11px] font-bold text-ink-600 uppercase tracking-wider border-b border-ink-200">
                    <th className="py-2 pr-3">State</th>
                    <th className="py-2 pr-3 text-right">Sellers</th>
                    <th className="py-2 pr-3 text-right">Net taxable</th>
                    <th className="py-2 pr-3 text-right">TCS</th>
                  </tr>
                </thead>
                <tbody>
                  {d.thisMonth.byState.map(g => (
                    <tr key={g.state_code} className="border-b border-ink-100">
                      <td className="py-2 pr-3">{g.state_code} · {stateNameFromCode(g.state_code) ?? g.state_code}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{g.rows}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{inr(g.net)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums font-semibold">{inr(g.tcs)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {d.thisMonth.unregisteredNet > 0 && (
              <p className="text-[12px] text-ink-500 mt-2">
                Plus {inr(d.thisMonth.unregisteredNet)} from sellers with no GSTIN — no TCS, reported in Table 3.1.
              </p>
            )}
            <p className="text-[12px] text-ink-500 mt-2">
              <Link href="/admin/gst/tcs" className="text-orange-600 font-semibold hover:underline">TCS ledger</Link> has
              every parcel, by place of supply and by seller.
            </p>
          </Card>
        </div>

        <div className="space-y-5">
          <Card title="Due next">
            <ul className="space-y-3">
              {d.deadlines.map(x => (
                <li key={x.id} className="flex gap-3">
                  <div
                    className={`w-14 shrink-0 rounded-lg text-center py-1.5 ${
                      x.daysLeft < 0 ? "bg-danger-50 text-danger-700" : x.daysLeft <= 3 ? "bg-warning-50 text-warning-700" : "bg-ink-100 text-ink-700"
                    }`}
                  >
                    <div className="font-display font-extrabold text-lg leading-none tabular-nums">{Math.abs(x.daysLeft)}</div>
                    <div className="text-[10px] font-bold uppercase tracking-wider mt-0.5">
                      {x.daysLeft < 0 ? "days late" : x.daysLeft === 1 ? "day" : "days"}
                    </div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-[13px] font-bold text-ink-900">{x.title}</div>
                    <div className="text-[12px] text-ink-600">Due {fmtDay(x.due)}. {x.detail}</div>
                  </div>
                </li>
              ))}
            </ul>
          </Card>

          <Card title="Registrations">
            <dl className="text-[13px] space-y-2">
              <div>
                <dt className="text-[11px] font-bold uppercase tracking-wider text-ink-500">Platform TCS GSTIN</dt>
                <dd className="font-mono mt-0.5">{d.collectorGstin ?? <span className="text-danger-700 font-sans font-semibold">Not set</span>}</dd>
              </div>
              <div>
                <dt className="text-[11px] font-bold uppercase tracking-wider text-ink-500">Sellers with a GSTIN are in</dt>
                <dd className="mt-1 flex flex-wrap gap-1.5">
                  {d.supplierStates.length === 0 && <span className="text-ink-500">—</span>}
                  {d.supplierStates.map(s => (
                    <Chip key={s} tone={d.registeredStates.includes(s) ? "success" : "danger"}>
                      {stateNameFromCode(s) ?? s}
                      {d.registeredStates.includes(s) ? "" : " · not registered"}
                    </Chip>
                  ))}
                </dd>
              </div>
            </dl>
            <p className="text-[12px] text-ink-500 mt-3">
              A state counts as registered once its GSTIN is set as <span className="font-mono">COMPANY_GSTIN</span>, or
              a filing or challan is recorded under it.
            </p>
          </Card>

          <Card title="Catalogue tax">
            <div className="flex items-start gap-3">
              <span className="w-10 h-10 shrink-0 rounded-lg grid place-items-center bg-ink-100 text-ink-700">
                <PackageSearch size={18} strokeWidth={1.75} />
              </span>
              <ul className="text-[13px] space-y-1">
                <li><strong className="tabular-nums">{d.products.missingHsnLive}</strong> live products with no HSN</li>
                <li><strong className="tabular-nums">{d.products.notInMaster}</strong> with an HSN that does not exist</li>
                <li>
                  <strong className="tabular-nums">{d.products.unratedLive}</strong> of {d.products.live} live products on{" "}
                  {d.products.unratedCodes} HSN codes with no confirmed rate
                </li>
              </ul>
            </div>
            <Link href="/admin/gst/products" className="mt-3 inline-block text-[12px] font-bold text-orange-600 hover:underline">
              Product tax check
            </Link>
          </Card>

          <Card title="Tax settings in force">
            <dl className="text-[13px] grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5">
              <dt className="text-ink-600">TCS stamped on parcels</dt>
              <dd className="font-semibold tabular-nums">{(d.rate * 100).toFixed(2)}%</dd>
              {d.settings && (
                <>
                  <dt className="text-ink-600">Product GST when the HSN has no rate</dt>
                  <dd className="font-semibold tabular-nums">{d.settings.product_gst_pct}%</dd>
                  <dt className="text-ink-600">GST on your commission</dt>
                  <dd className="font-semibold tabular-nums">{d.settings.fee_gst_pct}%</dd>
                  <dt className="text-ink-600">Income-tax TDS on sellers</dt>
                  <dd className="font-semibold tabular-nums">
                    {d.settings.tds_pct}% · {d.settings.tds_no_pan_pct}% without PAN
                  </dd>
                </>
              )}
            </dl>
            <p className="text-[12px] text-ink-500 mt-3 flex gap-1.5">
              <Landmark size={14} strokeWidth={2} className="shrink-0 mt-0.5" />
              The TCS rate is fixed in code and in the database trigger that stamps it, so a change needs a release.
              Product rates are set per HSN code in the{" "}
              <Link href="/admin/hsn" className="text-orange-600 font-semibold hover:underline">HSN manager</Link>; the
              commission&apos;s GST in Finance → Rates.
            </p>
          </Card>
        </div>
      </div>

      <p className="text-[12px] text-ink-500">
        Figures, due dates, interest and late fee here follow the GST Act as written; none of it replaces your CA&apos;s
        review before you file or pay.
      </p>
    </div>
  );
}

/** "Nov 2026" — headline labels are one line and truncate. */
function shortMonth(p: Period): string {
  return `${MONTH_NAMES[p.month - 1].slice(0, 3)} ${p.year}`;
}
