import Link from "next/link";
import { Lock, LockOpen } from "lucide-react";
import { requireAdmin } from "@/features/admin/auth";
import { collectorGstin, getGstr8Working } from "@/features/admin/server/gstr8";
import { generatedForState, listFilingsAndChallans } from "@/features/admin/server/gstFilings";
import { getSellerGstRegister, summariseSellerRegister } from "@/features/admin/server/gstSellers";
import { PageHeader } from "@/components/panel/PageHeader";
import { Card, FilingChip, GstTabs, NotSetUp, fmtDay, fmtIst, inr } from "@/features/admin/components/gst/GstUi";
import { ChallanForm, DeleteChallanButton, LockToggle, RecordFilingForm } from "@/features/admin/components/gst/GstFilingForms";
import {
  GST_TRACKING_FROM,
  addMonths,
  comparePeriods,
  filingState,
  gstr8DueDate,
  gstr8LateFee,
  istToday,
  lateInterest,
  periodLabel,
  periodOf,
  round2,
  type Period
} from "@/lib/gst/compliance";
import { stateCodeFromGstin, stateNameFromCode } from "@/lib/gst-state-codes";

export const dynamic = "force-dynamic";

/**
 * Filings & challans: for one month, per TCS registration state — what the
 * orders say, what was filed (ARN, date, heads), what was paid (challans),
 * the difference between them, and interest and late fee where it applies.
 * Recording a filing locks that month's GSTR-8 draft.
 */
export default async function GstFilingsPage({ searchParams }: { searchParams: Promise<{ y?: string; m?: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return null;

  const today = istToday();
  const current = periodOf(today);
  const sp = await searchParams;
  const asked = { year: Math.trunc(Number(sp.y)), month: Math.trunc(Number(sp.m)) };
  const fallback = addMonths(current, -1);
  const period: Period =
    asked.year >= 2017 && asked.month >= 1 && asked.month <= 12 && comparePeriods(asked, current) < 0 ? asked : fallback;

  const [working, data, register] = await Promise.all([
    getGstr8Working(period.year, period.month),
    listFilingsAndChallans(),
    getSellerGstRegister()
  ]);
  const supplierStates = summariseSellerRegister(register).supplierStates;
  const collector = collectorGstin();
  const collectorState = stateCodeFromGstin(collector);

  // States shown: any registration we know of, plus any state whose sellers
  // had supplies this month (registered or not — that is the point).
  const states = new Set<string>();
  if (collectorState) states.add(collectorState);
  for (const f of data.filings) states.add(f.state_code);
  for (const c of data.challans) states.add(c.state_code);
  for (const r of working.rows) if (r.gstin && r.net !== 0) states.add(r.gstin.slice(0, 2));
  const stateList = [...states].sort();
  const due = gstr8DueDate(period);

  const prev = addMonths(period, -1);
  const next = addMonths(period, 1);
  const canPrev = comparePeriods(prev, GST_TRACKING_FROM) >= 0;
  const canNext = comparePeriods(next, current) < 0;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="GST"
        title="Filings & challans"
        description="Record each GSTR-8 once it is filed and each challan once it is paid. A recorded month is locked, so the draft that was filed stops changing."
        actions={
          <div className="flex items-center gap-1.5">
            {canPrev ? (
              <Link href={`/admin/gst/filings?y=${prev.year}&m=${prev.month}`} className="h-9 px-3 inline-flex items-center rounded-md border border-ink-200 text-[13px] font-bold hover:bg-ink-100" aria-label="Previous month">←</Link>
            ) : (
              <span className="h-9 px-3 inline-flex items-center rounded-md border border-ink-100 text-[13px] font-bold text-ink-300">←</span>
            )}
            <span className="h-9 px-3 inline-flex items-center rounded-md bg-ink-100 text-[13px] font-bold whitespace-nowrap">{periodLabel(period)}</span>
            {canNext ? (
              <Link href={`/admin/gst/filings?y=${next.year}&m=${next.month}`} className="h-9 px-3 inline-flex items-center rounded-md border border-ink-200 text-[13px] font-bold hover:bg-ink-100" aria-label="Next month">→</Link>
            ) : (
              <span className="h-9 px-3 inline-flex items-center rounded-md border border-ink-100 text-[13px] font-bold text-ink-300">→</span>
            )}
          </div>
        }
      />
      <GstTabs current="/admin/gst/filings" />

      {!data.available && <NotSetUp migration="105" />}

      {stateList.length === 0 && (
        <Card title={`${periodLabel(period)} · nothing to file yet`}>
          <p className="text-[13px] text-ink-600">
            No TCS registration is recorded, and no seller with a GSTIN had a delivery this month. When the platform
            is registered, enter its GSTIN below with the first filing — a nil return is still a return.
          </p>
          {supplierStates.length > 0 && (
            <p className="text-[13px] text-ink-600 mt-2">
              Sellers with a GSTIN are located in {supplierStates.map(s => stateNameFromCode(s) ?? s).join(", ")}; a TCS
              registration is needed in each.
            </p>
          )}
          {data.available && (
            <div className="mt-4 border-t border-ink-100 pt-4">
              <RecordFilingForm
                period={period}
                due={due}
                prefill={{ state_code: "new", gstin: collector ?? "", net: 0, igst: 0, cgst: 0, sgst: 0, exists: false }}
              />
            </div>
          )}
        </Card>
      )}

      {stateList.map(state => {
        const gen = generatedForState(working, state);
        const filing = data.filings.find(f => f.state_code === state && f.period_year === period.year && f.period_month === period.month) ?? null;
        const challans = data.challans.filter(c => c.state_code === state && c.period_year === period.year && c.period_month === period.month);
        const paidTax = round2(challans.reduce((t, c) => t + c.tax_igst + c.tax_cgst + c.tax_sgst, 0));
        const paidInterest = round2(challans.reduce((t, c) => t + c.interest, 0));
        const paidLateFee = round2(challans.reduce((t, c) => t + c.late_fee, 0));
        const st = filingState(due, filing?.filed_on ?? null, today);
        const gstin = filing?.gstin ?? challans[0]?.gstin ?? (collectorState === state ? collector ?? "" : "");
        const liability = filing ? round2(filing.filed_igst + filing.filed_cgst + filing.filed_sgst) : gen.tcs;
        // Interest, as it stands: on what is still unpaid up to today, plus
        // what each challan already paid late (section 50(1)).
        const lateOnPaid = challans.reduce((t, c) => t + lateInterest(c.tax_igst + c.tax_cgst + c.tax_sgst, due, c.deposited_on).interest, 0);
        const unpaid = Math.max(0, round2(liability - paidTax));
        const lateOnUnpaid = lateInterest(unpaid, due, today).interest;
        const fee = filing ? gstr8LateFee(due, filing.filed_on) : gstr8LateFee(due, today);
        const heads = filing
          ? { igst: filing.filed_igst, cgst: filing.filed_cgst, sgst: filing.filed_sgst }
          : gen.igst + gen.cgst + gen.sgst > 0
            ? { igst: gen.igst, cgst: gen.cgst, sgst: gen.sgst }
            : // No split possible yet (no TCS GSTIN): put it all under IGST for the
              // challan form to start from; the admin corrects it.
              { igst: gen.tcs, cgst: 0, sgst: 0 };

        return (
          <Card
            key={state}
            title={`${periodLabel(period)} · ${state} ${stateNameFromCode(state) ?? ""}`}
            description={<>GSTR-8 and TCS due {fmtDay(due)}.</>}
            actions={<FilingChip state={st} />}
          >
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="text-left text-[11px] font-bold text-ink-600 uppercase tracking-wider border-b border-ink-200">
                    <th className="py-2 pr-3" />
                    <th className="py-2 pr-3 text-right">Net value</th>
                    <th className="py-2 pr-3 text-right">IGST</th>
                    <th className="py-2 pr-3 text-right">CGST</th>
                    <th className="py-2 pr-3 text-right">SGST</th>
                    <th className="py-2 pr-3 text-right">TCS</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b border-ink-100">
                    <td className="py-2 pr-3 font-semibold">Orders now</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{inr(gen.net)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{gen.igst ? inr(gen.igst) : "—"}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{gen.cgst ? inr(gen.cgst) : "—"}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{gen.sgst ? inr(gen.sgst) : "—"}</td>
                    <td className="py-2 pr-3 text-right tabular-nums font-semibold">{inr(gen.tcs)}</td>
                  </tr>
                  {filing && "net" in filing.generated && (
                    <tr className="border-b border-ink-100 text-ink-500">
                      <td className="py-2 pr-3">Orders when filed</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{inr(filing.generated.net)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{filing.generated.igst ? inr(filing.generated.igst) : "—"}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{filing.generated.cgst ? inr(filing.generated.cgst) : "—"}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{filing.generated.sgst ? inr(filing.generated.sgst) : "—"}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{inr(filing.generated.tcs)}</td>
                    </tr>
                  )}
                  {filing && (
                    <tr className="border-b border-ink-100">
                      <td className="py-2 pr-3 font-semibold">Filed</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{inr(filing.filed_net)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{inr(filing.filed_igst)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{inr(filing.filed_cgst)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{inr(filing.filed_sgst)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums font-semibold">{inr(liability)}</td>
                    </tr>
                  )}
                  <tr>
                    <td className="py-2 pr-3 font-semibold">Paid by challan</td>
                    <td className="py-2 pr-3" />
                    <td className="py-2 pr-3 text-right tabular-nums">{inr(round2(challans.reduce((t, c) => t + c.tax_igst, 0)))}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{inr(round2(challans.reduce((t, c) => t + c.tax_cgst, 0)))}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{inr(round2(challans.reduce((t, c) => t + c.tax_sgst, 0)))}</td>
                    <td className={`py-2 pr-3 text-right tabular-nums font-semibold ${paidTax + 0.5 < liability ? "text-danger-700" : "text-success-700"}`}>
                      {inr(paidTax)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {filing && Math.abs(filing.filed_net - gen.net) >= 1 && (
              <p className="mt-3 rounded-md bg-warning-50 border border-warning-500 text-warning-700 text-[13px] font-semibold p-2.5">
                The orders now say {inr(gen.net)}, but {inr(filing.filed_net)} was filed — a delivery recorded or re-dated
                after filing, or a corrected address or GSTIN (returns no longer change a filed month; they count in the
                month they happen). A filed GSTR-8 cannot be revised; the difference goes in a later month&apos;s Table 4
                (amendments). Confirm with your CA.
              </p>
            )}
            {gen.blocked_rows > 0 && (
              <p className="mt-3 text-[13px] text-warning-700 font-semibold">
                {gen.blocked_rows} row{gen.blocked_rows === 1 ? "" : "s"} for this state cannot be filed as they stand —{" "}
                <Link href={`/admin/gst?y=${period.year}&m=${period.month}`} className="underline">see the working sheet</Link>.
              </p>
            )}

            <dl className="mt-4 grid grid-cols-2 lg:grid-cols-4 gap-3 text-[13px]">
              <div className="rounded-lg bg-ink-50 p-3">
                <dt className="text-[11px] font-bold uppercase tracking-wider text-ink-500">Still to pay</dt>
                <dd className={`font-display font-extrabold text-lg tabular-nums ${unpaid > 0.5 ? "text-danger-700" : "text-navy-800"}`}>{inr(unpaid)}</dd>
              </div>
              <div className="rounded-lg bg-ink-50 p-3">
                <dt className="text-[11px] font-bold uppercase tracking-wider text-ink-500">Interest (18% a year)</dt>
                <dd className="font-display font-extrabold text-lg tabular-nums text-navy-800">₹{(lateOnPaid + lateOnUnpaid).toLocaleString("en-IN")}</dd>
                <dd className="text-[11px] text-ink-500">Paid so far ₹{paidInterest.toLocaleString("en-IN")}</dd>
              </div>
              <div className="rounded-lg bg-ink-50 p-3">
                <dt className="text-[11px] font-bold uppercase tracking-wider text-ink-500">Late fee</dt>
                <dd className="font-display font-extrabold text-lg tabular-nums text-navy-800">₹{fee.total.toLocaleString("en-IN")}</dd>
                <dd className="text-[11px] text-ink-500">
                  {fee.days > 0 ? `${fee.days} day${fee.days === 1 ? "" : "s"} late` : "None"} · paid ₹{paidLateFee.toLocaleString("en-IN")}
                </dd>
              </div>
              <div className="rounded-lg bg-ink-50 p-3">
                <dt className="text-[11px] font-bold uppercase tracking-wider text-ink-500">Draft</dt>
                <dd className="font-semibold mt-1 flex items-center gap-1.5">
                  {filing?.locked_at ? (
                    <>
                      <Lock size={14} strokeWidth={2} className="text-success-700" /> Locked
                    </>
                  ) : (
                    <>
                      <LockOpen size={14} strokeWidth={2} className="text-ink-500" /> Editable
                    </>
                  )}
                </dd>
              </div>
            </dl>

            {filing && (
              <div className="mt-4 rounded-lg border border-ink-200 p-3 text-[13px] space-y-2">
                <div className="flex flex-wrap gap-x-6 gap-y-1">
                  <span>
                    ARN <span className="font-mono font-semibold">{filing.arn}</span>
                  </span>
                  <span>Filed {fmtDay(filing.filed_on)}</span>
                  <span>
                    GSTIN <span className="font-mono">{filing.gstin}</span>
                  </span>
                  <span className="text-ink-500">Recorded {fmtIst(filing.created_at, true)}</span>
                </div>
                {filing.note && <p className="text-ink-600">{filing.note}</p>}
                {!filing.locked_at && filing.unlock_reason && (
                  <p className="text-warning-700 font-semibold">
                    Unlocked {fmtIst(filing.unlocked_at, true)}: {filing.unlock_reason}
                  </p>
                )}
                <LockToggle filingId={filing.id} locked={!!filing.locked_at} />
              </div>
            )}

            {challans.length > 0 && (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-[13px]">
                  <thead>
                    <tr className="text-left text-[11px] font-bold text-ink-600 uppercase tracking-wider border-b border-ink-200">
                      <th className="py-2 pr-3">CPIN</th>
                      <th className="py-2 pr-3">CIN</th>
                      <th className="py-2 pr-3">Paid on</th>
                      <th className="py-2 pr-3 text-right">Tax</th>
                      <th className="py-2 pr-3 text-right">Interest</th>
                      <th className="py-2 pr-3 text-right">Late fee</th>
                      <th className="py-2 pr-3" />
                    </tr>
                  </thead>
                  <tbody>
                    {challans.map(c => (
                      <tr key={c.id} className="border-b border-ink-100 align-top">
                        <td className="py-2 pr-3 font-mono">{c.cpin}</td>
                        <td className="py-2 pr-3 font-mono">{c.cin ?? "—"}</td>
                        <td className="py-2 pr-3 whitespace-nowrap">{fmtDay(c.deposited_on)}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{inr(c.tax_igst + c.tax_cgst + c.tax_sgst)}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{inr(c.interest)}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{inr(c.late_fee)}</td>
                        <td className="py-2 pr-3 text-right"><DeleteChallanButton id={c.id} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {data.available && (
              <div className="mt-5 grid grid-cols-1 2xl:grid-cols-2 gap-5">
                <details className="rounded-lg border border-ink-200 p-3" open={!filing}>
                  <summary className="cursor-pointer text-[13px] font-bold text-ink-900">
                    {filing ? "Correct the filing record" : "Record the filing"}
                  </summary>
                  <div className="mt-3">
                    <RecordFilingForm
                      period={period}
                      due={due}
                      prefill={{
                        state_code: state,
                        gstin,
                        net: filing?.filed_net ?? gen.net,
                        igst: filing?.filed_igst ?? gen.igst,
                        cgst: filing?.filed_cgst ?? gen.cgst,
                        sgst: filing?.filed_sgst ?? gen.sgst,
                        exists: !!filing
                      }}
                    />
                  </div>
                </details>
                <details className="rounded-lg border border-ink-200 p-3" open={!!filing && unpaid > 0.5}>
                  <summary className="cursor-pointer text-[13px] font-bold text-ink-900">Add a challan (PMT-06)</summary>
                  <div className="mt-3">
                    <ChallanForm period={period} due={due} gstin={gstin} liability={{ ...heads, total: liability }} />
                  </div>
                </details>
              </div>
            )}
          </Card>
        );
      })}

      {data.available && data.filings.length + data.challans.length > 0 && (
        <Card title="Every recorded filing" description="All months, newest first.">
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-left text-[11px] font-bold text-ink-600 uppercase tracking-wider border-b border-ink-200">
                  <th className="py-2 pr-3">Month</th>
                  <th className="py-2 pr-3">State</th>
                  <th className="py-2 pr-3">ARN</th>
                  <th className="py-2 pr-3">Filed</th>
                  <th className="py-2 pr-3 text-right">TCS filed</th>
                  <th className="py-2 pr-3 text-right">Paid</th>
                  <th className="py-2 pr-3">Lock</th>
                </tr>
              </thead>
              <tbody>
                {data.filings.map(f => {
                  const p = { year: f.period_year, month: f.period_month };
                  const paid = round2(
                    data.challans
                      .filter(c => c.state_code === f.state_code && c.period_year === f.period_year && c.period_month === f.period_month)
                      .reduce((t, c) => t + c.tax_igst + c.tax_cgst + c.tax_sgst, 0)
                  );
                  return (
                    <tr key={f.id} className="border-b border-ink-100">
                      <td className="py-2 pr-3">
                        <Link href={`/admin/gst/filings?y=${f.period_year}&m=${f.period_month}`} className="font-semibold hover:text-orange-600">
                          {periodLabel(p)}
                        </Link>
                      </td>
                      <td className="py-2 pr-3">{f.state_code} · {stateNameFromCode(f.state_code)}</td>
                      <td className="py-2 pr-3 font-mono">{f.arn}</td>
                      <td className="py-2 pr-3 whitespace-nowrap">{fmtDay(f.filed_on)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{inr(f.filed_igst + f.filed_cgst + f.filed_sgst)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{inr(paid)}</td>
                      <td className="py-2 pr-3">{f.locked_at ? "Locked" : "Unlocked"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <p className="text-[12px] text-ink-500">
        Interest is 18% a year on tax paid after the 10th (section 50(1)); the late fee is ₹100 a day under each of
        the CGST and State Acts, each capped at ₹5,000 (section 47(1)). Filing itself happens on the GST portal — upload
        the JSON from the GSTR-8 working sheet or utility. Check every figure with your CA.
      </p>
    </div>
  );
}
