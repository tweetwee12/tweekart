import Link from "next/link";
import { AlertTriangle, CircleAlert, Download, Info } from "lucide-react";
import { requireAdmin } from "@/features/admin/auth";
import { getReconciliation } from "@/features/admin/server/gstReconciliation";
import { DISPUTE_KINDS, listAdminDisputes } from "@/features/seller/gstDisputes";
import { PageHeader } from "@/components/panel/PageHeader";
import { Card, Chip, GstTabs, NotSetUp, fmtDay, fmtIst, inr } from "@/features/admin/components/gst/GstUi";
import { DisputeAnswer } from "@/features/admin/components/gst/DisputeAnswer";
import { ISSUE_LABEL, type IssueCode, type Level } from "@/lib/gst/reconcile";
import { periodLabel } from "@/lib/gst/compliance";

export const dynamic = "force-dynamic";

const SHOW = 200;

/**
 * Reconciliation: does every figure agree with every other one? Orders ↔
 * invoices ↔ TCS ↔ settlements ↔ ledger ↔ payouts, TCS withheld ↔ GSTR-8 ↔
 * filed ↔ deposited per month and state, and the sellers' own disputes.
 * Filters are plain links (?check=…&level=…), so the page stays a server
 * component and every view is shareable.
 */
export default async function ReconciliationPage({ searchParams }: { searchParams: Promise<{ check?: string; level?: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return null;
  const sp = await searchParams;
  const [rec, disputes] = await Promise.all([getReconciliation(), listAdminDisputes()]);

  const check = sp.check && sp.check in ISSUE_LABEL ? (sp.check as IssueCode) : null;
  const level = sp.level === "danger" || sp.level === "warning" || sp.level === "info" ? (sp.level as Level) : null;
  const shown = rec.issues.filter(i => (!check || i.code === check) && (!level || i.level === level));
  const byCode = new Map<IssueCode, { n: number; level: Level; amount: number }>();
  for (const i of rec.issues) {
    const e = byCode.get(i.code) ?? { n: 0, level: i.level, amount: 0 };
    e.n += 1;
    e.amount += Math.abs(i.amount ?? 0);
    if (i.level === "danger") e.level = "danger";
    byCode.set(i.code, e);
  }
  const counts = { danger: 0, warning: 0, info: 0 } as Record<Level, number>;
  for (const i of rec.issues) counts[i.level] += 1;
  const openDisputes = disputes.items.filter(d => d.status === "open").length;
  const L = rec.ledger;

  const link = (q: { check?: string | null; level?: string | null }) => {
    const p = new URLSearchParams();
    if (q.check) p.set("check", q.check);
    if (q.level) p.set("level", q.level);
    const s = p.toString();
    return `/admin/gst/reconciliation${s ? `?${s}` : ""}#mismatches`;
  };

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="GST"
        title="Reconciliation"
        description="Every place the same money is recorded, checked against the others: orders, invoices, TCS, settlements, the ledger, payouts, the GSTR-8 filed and the tax deposited."
        actions={
          <a
            href="/api/admin/gst/reconciliation/export"
            className="h-10 px-4 inline-flex items-center rounded-md border border-ink-300 text-sm font-bold hover:bg-ink-100"
          >
            <Download size={15} strokeWidth={2} className="mr-1.5" />
            Mismatches CSV
          </a>
        }
      />
      <GstTabs current="/admin/gst/reconciliation" />

      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          ["Errors", counts.danger, "danger"],
          ["Warnings", counts.warning, "warning"],
          ["Notes", counts.info, "info"],
          ["Open seller disputes", openDisputes, openDisputes ? "warning" : "neutral"]
        ].map(([l, v, tone]) => (
          <div key={String(l)} className="bg-white border border-ink-200 rounded-xl p-4">
            <div className="text-[11px] font-bold uppercase tracking-wider text-ink-500">{l}</div>
            <div
              className={`font-display font-extrabold text-2xl tabular-nums ${
                tone === "danger" && Number(v) > 0 ? "text-danger-700" : tone === "warning" && Number(v) > 0 ? "text-warning-700" : "text-navy-800"
              }`}
            >
              {v}
            </div>
          </div>
        ))}
      </section>
      <p className="text-[12px] text-ink-500 -mt-2">
        {rec.parcelsChecked} parcel{rec.parcelsChecked === 1 ? "" : "s"} since launch checked
        {rec.truncated ? ` (the newest ${rec.parcelsChecked}; older ones are not)` : ""}, plus every payout and the whole
        ledger. Checked {fmtIst(rec.generatedAt, true)}.
      </p>

      <Card
        title="TCS: withheld, reported, filed, paid"
        description="Per month and per state of the seller's GSTIN. Withheld = TCS stamped on parcels delivered that month. GSTR-8 = what the working sheet says now (after returns). Filed and paid come from Filings & challans."
      >
        {!rec.filingsAvailable && <div className="mb-3"><NotSetUp migration="105" /></div>}
        {rec.months.length === 0 ? (
          <p className="text-[13px] text-ink-600">No seller with a GSTIN has had a delivery yet, and nothing has been filed.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-left text-[11px] font-bold text-ink-600 uppercase tracking-wider border-b border-ink-200">
                  <th className="py-2 pr-3">Month</th>
                  <th className="py-2 pr-3">State</th>
                  <th className="py-2 pr-3 text-right">Withheld</th>
                  <th className="py-2 pr-3 text-right">GSTR-8 now</th>
                  <th className="py-2 pr-3 text-right">Filed</th>
                  <th className="py-2 pr-3 text-right">Paid</th>
                  <th className="py-2 pr-3">Agrees?</th>
                </tr>
              </thead>
              <tbody>
                {rec.months.map(m => {
                  const owed = m.filed ?? m.gstr8;
                  const notes: string[] = [];
                  // Withheld exceeds GSTR-8 by the returns netted off: expected.
                  if (m.gstr8 - m.withheld > 0.5) notes.push("GSTR-8 above TCS withheld");
                  if (m.filed !== null && Math.abs(m.filed - m.gstr8) > 0.5) notes.push("filed ≠ orders now");
                  if (owed > 0 && m.deposited + 0.5 < owed) notes.push("not fully paid");
                  if (m.deposited > owed + 0.5) notes.push("paid more than owed");
                  return (
                    <tr key={`${m.period.year}-${m.period.month}-${m.state_code}`} className="border-b border-ink-100 align-top">
                      <td className="py-2 pr-3 whitespace-nowrap">
                        <Link href={`/admin/gst/filings?y=${m.period.year}&m=${m.period.month}`} className="font-semibold hover:text-orange-600">
                          {periodLabel(m.period)}
                        </Link>
                        <div className="text-[11px] text-ink-500">due {fmtDay(m.due)}</div>
                      </td>
                      <td className="py-2 pr-3 whitespace-nowrap">{m.state_code} · {m.state_name}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{inr(m.withheld)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{inr(m.gstr8)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{m.filed === null ? "—" : inr(m.filed)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{inr(m.deposited)}</td>
                      <td className="py-2 pr-3">
                        {notes.length === 0 ? <Chip tone="success">Agrees</Chip> : notes.map(n => <div key={n}><Chip tone="warning">{n}</Chip></div>)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-[12px] text-ink-500 mt-2">
          Withheld and GSTR-8 differ by the month&apos;s returns: GSTR-8 subtracts returns refunded in the month (of
          goods delivered any time), while withheld counts only that month&apos;s deliveries. GSTR-8 above withheld
          means TCS is reported that was never withheld from the seller.
        </p>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card title="Ledger: TCS" description="The tcs_payable account against the settlements that fed it.">
          <dl className="text-[13px] grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5">
            <dt className="text-ink-600">TCS withheld on posted settlements</dt>
            <dd className="tabular-nums font-semibold">{inr(L.tcsOnPostedSettlements)}</dd>
            <dt className="text-ink-600">Credited to TCS payable by sales</dt>
            <dd className={`tabular-nums font-semibold ${Math.abs(L.tcsFromSales - L.tcsOnPostedSettlements) > 0.5 ? "text-danger-700" : ""}`}>{inr(L.tcsFromSales)}</dd>
            <dt className="text-ink-600">Taken back (refunds to no-GSTIN sellers, reversals)</dt>
            <dd className="tabular-nums font-semibold">− {inr(L.tcsDebits)}</dd>
            <dt className="text-ink-600 font-bold">TCS payable now</dt>
            <dd className="tabular-nums font-bold">{inr(L.tcsBalance)}</dd>
            <dt className="text-ink-600">Deposited by challan, all months</dt>
            <dd className="tabular-nums font-semibold">{inr(L.tcsDeposited)}</dd>
            <dt className="text-ink-600 font-bold">Held, not yet deposited</dt>
            <dd className={`tabular-nums font-bold ${L.tcsBalance - L.tcsDeposited > 0.5 ? "text-warning-700" : ""}`}>{inr(L.tcsBalance - L.tcsDeposited)}</dd>
          </dl>
        </Card>
        <Card title="Ledger: sellers and bank" description="What sellers are owed against what has been paid out.">
          <dl className="text-[13px] grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5">
            <dt className="text-ink-600">Owed to sellers now (ledger balance)</dt>
            <dd className="tabular-nums font-semibold">{inr(L.sellerPayable)}</dd>
            <dt className="text-ink-600">Payouts generated, not yet paid</dt>
            <dd className="tabular-nums font-semibold">{inr(L.payoutsOpen)}</dd>
            <dt className="text-ink-600">Paid out to banks, all time</dt>
            <dd className="tabular-nums font-semibold">{inr(L.payoutsPaid)}</dd>
          </dl>
          <p className="text-[12px] text-ink-500 mt-3">
            Each paid payout is checked for a UTR and for the ledger entry that took it off the seller&apos;s balance;
            the bank statement itself is not read — match the UTRs on{" "}
            <Link href="/admin/finance" className="text-orange-600 font-semibold hover:underline">Payments &amp; payouts</Link>.
          </p>
        </Card>
      </div>

      <Card
        id="mismatches"
        title="Mismatches"
        description="Each row is one thing that disagrees, linked to the order or payout it is about. Pick a check to see only those."
      >
        {rec.issues.length === 0 ? (
          <p className="text-[13px] text-success-700 font-semibold">Everything checked agrees.</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-1.5 mb-3">
              <Link
                href={link({})}
                className={`h-8 px-3 inline-flex items-center rounded-pill text-[12px] font-bold border ${
                  !check && !level ? "bg-navy-800 text-white border-navy-800" : "bg-white text-ink-700 border-ink-200 hover:bg-ink-100"
                }`}
              >
                All <span className="ml-1 opacity-70 tabular-nums">{rec.issues.length}</span>
              </Link>
              {[...byCode.entries()].map(([code, e]) => (
                <Link
                  key={code}
                  href={link({ check: code })}
                  className={`h-8 px-3 inline-flex items-center rounded-pill text-[12px] font-bold border ${
                    check === code
                      ? "bg-navy-800 text-white border-navy-800"
                      : e.level === "danger"
                        ? "bg-danger-50 text-danger-700 border-danger-200 hover:bg-danger-100"
                        : "bg-white text-ink-700 border-ink-200 hover:bg-ink-100"
                  }`}
                >
                  {ISSUE_LABEL[code]} <span className="ml-1 opacity-70 tabular-nums">{e.n}</span>
                </Link>
              ))}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="text-left text-[11px] font-bold text-ink-600 uppercase tracking-wider border-b border-ink-200">
                    <th className="py-2 pr-3" />
                    <th className="py-2 pr-3">Check</th>
                    <th className="py-2 pr-3">Order / payout</th>
                    <th className="py-2 pr-3">Seller</th>
                    <th className="py-2 pr-3 text-right">Amount</th>
                    <th className="py-2 pr-3">Detail</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.slice(0, SHOW).map((i, idx) => {
                    const Icon = i.level === "danger" ? AlertTriangle : i.level === "warning" ? CircleAlert : Info;
                    return (
                      <tr key={`${i.code}-${i.order_id ?? i.payout_id ?? i.seller_id ?? idx}-${idx}`} className="border-b border-ink-100 align-top">
                        <td className="py-2 pr-2">
                          <Icon
                            size={15}
                            strokeWidth={2}
                            className={i.level === "danger" ? "text-danger-700" : i.level === "warning" ? "text-warning-700" : "text-ink-400"}
                          />
                        </td>
                        <td className="py-2 pr-3 font-semibold">{ISSUE_LABEL[i.code]}</td>
                        <td className="py-2 pr-3 whitespace-nowrap font-mono text-[12px]">
                          {i.order_id ? (
                            <Link href={`/admin/orders/${i.order_id}`} className="hover:text-orange-600">{i.order_no}</Link>
                          ) : i.payout_id ? (
                            <Link href="/admin/finance" className="hover:text-orange-600">payout {i.payout_id.slice(0, 8)}</Link>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="py-2 pr-3">{i.seller_name ?? "—"}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{i.amount !== undefined ? inr(i.amount) : "—"}</td>
                        <td className="py-2 pr-3 text-ink-700">{i.detail}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {shown.length > SHOW && (
              <p className="text-[12px] text-ink-500 mt-2">Showing {SHOW} of {shown.length}. The CSV has all of them.</p>
            )}
          </>
        )}
      </Card>

      <Card
        id="disputes"
        title="Seller disputes"
        description="Sellers report a TCS or GST mismatch from their GST statement page. Your reply is what they read there."
      >
        {!disputes.available ? (
          <NotSetUp migration="108" />
        ) : disputes.items.length === 0 ? (
          <p className="text-[13px] text-ink-600">No seller has reported a mismatch.</p>
        ) : (
          <ul className="divide-y divide-ink-100">
            {disputes.items.map(d => (
              <li key={d.id} className="py-3 grid grid-cols-1 lg:grid-cols-[1fr_minmax(260px,380px)] gap-3">
                <div className="text-[13px] min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[12px] text-ink-500">{d.case_no}</span>
                    <Chip tone={d.status === "open" ? "warning" : d.status === "resolved" ? "success" : "neutral"}>{d.status}</Chip>
                    <span className="font-semibold">{d.seller_name}</span>
                    <span className="text-ink-500">
                      · {DISPUTE_KINDS[d.kind]} · {periodLabel({ year: d.period_year, month: d.period_month })}
                    </span>
                  </div>
                  <p className="mt-1 text-ink-800 whitespace-pre-line">{d.description}</p>
                  <div className="mt-1 text-[12px] text-ink-500 flex flex-wrap gap-x-4">
                    {d.order_id && (
                      <Link href={`/admin/orders/${d.order_id}`} className="font-mono hover:text-orange-600">{d.order_no ?? d.order_id.slice(0, 8)}</Link>
                    )}
                    {d.claimed_amount !== null && <span>Expected {inr(d.claimed_amount)}</span>}
                    <span>Raised {fmtIst(d.created_at, true)}</span>
                    <Link
                      href={`/admin/gst/tcs?y=${d.period_year}&m=${d.period_month}&seller=${d.seller_id}`}
                      className="text-orange-600 font-semibold hover:underline"
                    >
                      Their TCS that month
                    </Link>
                  </div>
                  {d.status !== "open" && d.admin_reply && (
                    <p className="mt-2 rounded-md bg-ink-50 p-2 text-ink-700 whitespace-pre-line">
                      <span className="font-bold">Reply: </span>
                      {d.admin_reply}
                    </p>
                  )}
                </div>
                <DisputeAnswer id={d.id} status={d.status} reply={d.admin_reply} />
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
