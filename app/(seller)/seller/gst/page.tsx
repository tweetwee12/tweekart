import Link from "next/link";
import { Download, FileSpreadsheet } from "lucide-react";
import { requireSeller } from "@/features/seller/auth";
import { getSellerGstStatement } from "@/features/seller/gst-statement";
import { PageHeader } from "@/components/panel/PageHeader";
import { monthRange, type PlaceRateRow } from "@/lib/gst-statement";
import { documentDate, financialYearLabel, indiaDate, inr2 } from "@/lib/gst-invoice";
import { posLabel } from "@/lib/gst-state-codes";
import { DISPUTE_KINDS, listSellerDisputes } from "@/features/seller/gstDisputes";
import { GstDisputeForm } from "@/features/seller/components/GstDisputeForm";
import { getSellerGstAlerts } from "@/features/seller/gstAlerts";
import { SellerGstAlerts } from "@/features/seller/components/SellerGstAlerts";
import { PrintDocumentButton } from "@/features/orders/components/PrintDocumentButton";

export const dynamic = "force-dynamic";

const tnum = { fontVariantNumeric: "tabular-nums" as const };

/** The last 12 months, newest first, as "YYYY-MM". */
function recentMonths(today: string): string[] {
  const [y, m] = today.split("-").map(Number);
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    return d.toISOString().slice(0, 7);
  });
}

/**
 * A seller's GST statement for one month (migration 106): what they need to
 * file their own GSTR-1 for sales made through Tweekart, and to check the TCS
 * Tweekart reports against their GSTIN. The previous month by default — the
 * one a return is due for.
 */
export default async function SellerGstStatementPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const auth = await requireSeller();
  if (!auth.ok) return null;

  const months = recentMonths(indiaDate());
  const sp = await searchParams;
  const month = sp.month && months.includes(sp.month) ? sp.month : months[1];
  const range = monthRange(month)!;
  const [{ available, statement: s, seller, operatorGstin, tcs }, disputes, gstAlerts] = await Promise.all([
    getSellerGstStatement(auth.userId, range),
    listSellerDisputes(auth.userId),
    getSellerGstAlerts(auth.userId)
  ]);
  const monthLabel = (ym: string) =>
    new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
  const chargesGst = !!seller?.charges_gst;
  const hasDocs = s.invoices.length > 0 || s.creditNotes.length > 0;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Finance"
        title="GST statement"
        description="Your sales through Tweekart for one month, as your invoices and credit notes show them — for your GSTR-1, and to check the TCS in your GSTR-2B."
        actions={
          hasDocs ? (
            <div className="flex flex-wrap gap-2 print:hidden">
              <a
                href={`/api/seller/gst/statement?month=${month}&format=xlsx`}
                className="inline-flex items-center gap-1.5 h-10 px-4 rounded-md border border-ink-200 bg-white text-sm font-semibold text-ink-700 hover:bg-ink-100"
              >
                <FileSpreadsheet size={16} strokeWidth={1.75} /> Excel
              </a>
              <a
                href={`/api/seller/gst/statement?month=${month}`}
                className="inline-flex items-center gap-1.5 h-10 px-4 rounded-md border border-ink-200 bg-white text-sm font-semibold text-ink-700 hover:bg-ink-100"
              >
                <Download size={16} strokeWidth={1.75} /> CSV
              </a>
              <PrintDocumentButton label="Print / save PDF" />
            </div>
          ) : null
        }
      />

      {/* On paper: whose statement, for which month. The month picker is hidden there. */}
      <p className="hidden print:block text-sm font-semibold text-ink-800">
        {seller?.name ?? "Seller"} · {range.label}
      </p>

      <div className="print:hidden">
        <SellerGstAlerts alerts={gstAlerts} />
      </div>

      <nav aria-label="Month" className="flex flex-wrap gap-1.5 print:hidden">
        {months.map(m => (
          <Link
            key={m}
            href={`/seller/gst?month=${m}`}
            aria-current={m === month ? "page" : undefined}
            className={`h-8 px-3 inline-flex items-center rounded-pill text-[12px] font-semibold border ${
              m === month ? "bg-navy-800 text-white border-navy-800" : "bg-white text-ink-700 border-ink-200 hover:bg-ink-100"
            }`}
          >
            {monthRange(m)!.label}
          </Link>
        ))}
      </nav>

      <section className="bg-white border border-ink-200 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
        <Fact label="Your GSTIN" value={seller?.gstin ?? "Not registered under GST"} mono={!!seller?.gstin} />
        <Fact
          label="Tweekart's GSTIN (GSTR-1 Table 14)"
          value={operatorGstin ?? "Not available yet — ask support"}
          mono={!!operatorGstin}
        />
        <Fact label="Financial year" value={financialYearLabel(range.from)} />
      </section>

      {!available ? (
        <Empty text="Invoice numbers are being set up. Check back shortly." />
      ) : !hasDocs ? (
        <Empty text={`No invoices or credit notes dated in ${range.label}.`} />
      ) : (
        <>
          {!chargesGst && (
            <p className="text-[13px] text-ink-600 bg-[var(--bg-page)] rounded-md px-4 py-3">
              You issue bills of supply, so no GST is shown. The values are your turnover through Tweekart.
            </p>
          )}

          <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Tile label="Invoices" value={String(s.invoices.filter(i => !i.cancelled).length)} />
            <Tile label="Taxable value" value={inr2(s.totals.taxable)} />
            <Tile label="GST" value={inr2(s.totals.cgst + s.totals.sgst + s.totals.igst)} />
            <Tile label="Credit notes" value={inr2(s.creditNotes.reduce((t, c) => t + c.value, 0))} />
          </section>

          <Card
            title="Sales to consumers (GSTR-1 Table 7)"
            note={`By place of supply and rate, for customers without a GSTIN${s.b2cl.length ? " — except the large inter-state invoices below (Table 5)" : ""}. Report the net figures.`}
          >
            {s.byPlaceAndRate.length === 0 ? (
              <p className="text-[13px] text-ink-600">None this month.</p>
            ) : (
              <PlaceRateTable rows={s.byPlaceAndRate} />
            )}
            {s.creditByPlaceAndRate.length > 0 && (
              <>
                <div className="mt-4 text-[12px] font-bold text-ink-600">Less credit notes</div>
                <PlaceRateTable rows={s.creditByPlaceAndRate} />
                <div className="mt-2 flex flex-wrap justify-end gap-x-4 text-[12px] text-ink-700 font-semibold" style={tnum}>
                  <span>Net taxable {inr2(s.b2cNet.taxable)}</span>
                  <span>CGST {inr2(s.b2cNet.cgst)}</span>
                  <span>SGST {inr2(s.b2cNet.sgst)}</span>
                  <span>IGST {inr2(s.b2cNet.igst)}</span>
                </div>
              </>
            )}
          </Card>

          {s.b2b.length > 0 && (
            <Card title="Sales to GST-registered buyers (GSTR-1 Table 4)" note="Invoice by invoice, with the buyer's GSTIN, so they can claim the GST you charged.">
              <Table
                head={["Buyer GSTIN", "Invoice", "Date", "Place of supply", "Rate", "Taxable", "GST", "Invoice value"]}
                rows={s.b2b.map(r => [
                  r.buyer_gstin,
                  r.invoice_no,
                  documentDate(r.invoice_date),
                  r.pos_code ? posLabel(r.pos_code) : "Unknown",
                  `${r.rate}%`,
                  inr2(r.taxable),
                  inr2(r.cgst + r.sgst + r.igst),
                  inr2(r.value)
                ])}
              />
            </Card>
          )}

          {s.b2cl.length > 0 && (
            <Card title="Large inter-state sales to consumers (GSTR-1 Table 5)" note="Invoices over ₹1 lakh to a customer in another state, without a GSTIN — reported one by one, not in Table 7.">
              <Table
                head={["Invoice", "Date", "Place of supply", "Rate", "Taxable", "IGST", "Invoice value"]}
                rows={s.b2cl.map(r => [
                  r.invoice_no,
                  documentDate(r.invoice_date),
                  r.pos_code ? posLabel(r.pos_code) : "Unknown",
                  `${r.rate}%`,
                  inr2(r.taxable),
                  inr2(r.igst),
                  inr2(r.value)
                ])}
              />
            </Card>
          )}

          {s.cdnr.length > 0 && (
            <Card title="Credit notes to registered buyers (GSTR-1 Table 9B)" note="Returns from buyers who gave a GSTIN — reported note by note.">
              <Table
                head={["Buyer GSTIN", "Credit note", "Date", "Against invoice", "Rate", "Taxable", "GST", "Note value"]}
                rows={s.cdnr.map(r => [
                  r.buyer_gstin,
                  r.credit_note_no,
                  documentDate(r.credit_note_date),
                  r.invoice_no ?? "—",
                  `${r.rate}%`,
                  inr2(r.taxable),
                  inr2(r.cgst + r.sgst + r.igst),
                  inr2(r.value)
                ])}
              />
            </Card>
          )}

          {chargesGst && (
            <Card
              title="Through Tweekart (GSTR-1 Table 14)"
              note={`Everything above, net of every credit note, against Tweekart's GSTIN${operatorGstin ? ` ${operatorGstin}` : ""}. It should match what Tweekart reports for you in its GSTR-8.`}
            >
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                <Fact label="Net taxable value" value={inr2(s.net.taxable)} />
                <Fact label="CGST" value={inr2(s.net.cgst)} />
                <Fact label="SGST" value={inr2(s.net.sgst)} />
                <Fact label="IGST" value={inr2(s.net.igst)} />
              </div>
              {s.b2cl.length + s.cdnr.length === 0 && s.creditNotes.some(c => c.gstr1_table === "7 (B2C)") && (
                <p className="mt-3 text-[12px] text-ink-500">
                  A credit note against an invoice you reported in Table 5 goes in Table 9B (unregistered) instead of coming off Table 7.
                </p>
              )}
            </Card>
          )}

          <Card title="HSN summary" note="GSTR-1 Table 12, per line to the paisa (invoices round GST to the rupee per rate).">
            <Table
              head={["HSN", "Rate", "Qty", "Taxable", "CGST", "SGST", "IGST"]}
              rows={s.hsn.map(r => [r.hsn ?? "—", `${r.rate}%`, String(r.qty), inr2(r.taxable), inr2(r.cgst), inr2(r.sgst), inr2(r.igst)])}
            />
          </Card>

          <Card title="Documents issued" note="GSTR-1 Table 13.">
            <Table
              head={["Document", "From", "To", "Total", "Cancelled"]}
              rows={[
                [
                  chargesGst ? "Invoices" : "Bills of supply",
                  s.documents.invoices.from ?? "—",
                  s.documents.invoices.to ?? "—",
                  String(s.documents.invoices.total),
                  String(s.documents.invoices.cancelled)
                ],
                ...(s.documents.creditNotes.total
                  ? [
                      [
                        "Credit notes",
                        s.documents.creditNotes.from ?? "—",
                        s.documents.creditNotes.to ?? "—",
                        String(s.documents.creditNotes.total),
                        "0"
                      ]
                    ]
                  : [])
              ]}
            />
          </Card>

          <Card title="Invoices" note="Every invoice dated this month, and the GSTR-1 table it goes in.">
            <Table
              head={["Number", "Date", "Order", "Place of supply", "GSTR-1", "Taxable", "GST", "Value"]}
              rows={s.invoices.map(i => [
                i.cancelled ? `${i.invoice_no} (cancelled)` : i.invoice_no,
                documentDate(i.invoice_date),
                i.order_no,
                i.pos_code ? posLabel(i.pos_code) : "Unknown",
                i.cancelled ? "13 (cancelled)" : `${i.gstr1_table}${i.buyer_gstin ? ` · ${i.buyer_gstin}` : ""}`,
                inr2(i.taxable),
                inr2(i.cgst + i.sgst + i.igst),
                inr2(i.value)
              ])}
            />
          </Card>

          {s.creditNotes.length > 0 && (
            <Card title="Credit notes">
              <Table
                head={["Number", "Date", "Against invoice", "GSTR-1", "Taxable", "GST", "Value"]}
                rows={s.creditNotes.map(c => [
                  c.credit_note_no,
                  documentDate(c.credit_note_date),
                  c.invoice_no ?? "—",
                  c.gstr1_table,
                  inr2(c.taxable),
                  inr2(c.cgst + c.sgst + c.igst),
                  inr2(c.value)
                ])}
              />
              <Link href="/seller/sales/credit-notes" className="mt-3 inline-block text-[13px] font-semibold text-orange-600 hover:text-orange-700 print:hidden">
                Open your credit notes →
              </Link>
            </Card>
          )}
        </>
      )}

      {available && (
        <Card
          title="TCS withheld"
          note="On parcels delivered this month — the month Tweekart reports them in its GSTR-8. Once filed, it appears in your GSTR-2B under TDS/TCS credit received; accept it there."
        >
          <div className="grid grid-cols-3 gap-3 text-sm">
            <Fact label="Parcels delivered" value={String(tcs.parcels)} />
            <Fact label="Taxable value" value={inr2(tcs.taxable)} />
            <Fact label="TCS withheld" value={inr2(tcs.tcs)} />
          </div>
        </Card>
      )}

      {disputes.available && (
        <div className="print:hidden">
          <Card
            title="Something doesn't match?"
            note="If the TCS here, or in your GSTR-2B, differs from your own records, report it. Tweekart checks it and replies here."
          >
            <GstDisputeForm month={month} months={months.map(m => ({ value: m, label: monthLabel(m) }))} />
            {disputes.items.length > 0 && (
              <ul className="mt-4 divide-y divide-ink-100 border-t border-ink-100">
                {disputes.items.map(d => (
                  <li key={d.id} className="py-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[12px] text-ink-500">{d.case_no}</span>
                      <span className="font-semibold text-ink-800">{DISPUTE_KINDS[d.kind]}</span>
                      <span className="text-ink-500">
                        · {monthLabel(`${d.period_year}-${String(d.period_month).padStart(2, "0")}`)}
                        {d.order_no ? ` · ${d.order_no}` : ""}
                      </span>
                      <span
                        className={`ml-auto inline-flex h-5 px-2 items-center rounded-pill text-[10px] font-extrabold uppercase tracking-wider ${
                          d.status === "open"
                            ? "bg-warning-50 text-warning-700"
                            : d.status === "resolved"
                              ? "bg-success-50 text-success-700"
                              : "bg-ink-100 text-ink-600"
                        }`}
                      >
                        {d.status === "open" ? "Open" : d.status === "resolved" ? "Resolved" : "Not upheld"}
                      </span>
                    </div>
                    <p className="text-ink-700 mt-1 whitespace-pre-line">{d.description}</p>
                    {d.admin_reply && (
                      <p className="mt-2 rounded-md bg-ink-50 p-2.5 text-ink-800 whitespace-pre-line">
                        <span className="font-bold">Tweekart: </span>
                        {d.admin_reply}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}

function PlaceRateTable({ rows }: { rows: PlaceRateRow[] }) {
  return (
    <Table
      head={["Place of supply", "Rate", "Taxable", "CGST", "SGST", "IGST"]}
      rows={rows.map(r => [
        r.pos_code ? posLabel(r.pos_code) : "Unknown",
        `${r.rate}%`,
        inr2(r.taxable),
        inr2(r.cgst),
        inr2(r.sgst),
        inr2(r.igst)
      ])}
    />
  );
}

function Table({ head, rows }: { head: string[]; rows: string[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] text-[13px]">
        <thead className="text-[11px] uppercase tracking-wider text-ink-500">
          <tr>
            {head.map((h, i) => (
              <th key={h} className={`py-2 px-2 ${i === 0 ? "text-left" : "text-right"}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-100">
          {rows.map((r, ri) => (
            <tr key={ri}>
              {r.map((c, ci) => (
                <td key={ci} className={`py-2 px-2 ${ci === 0 ? "text-left font-mono text-ink-800" : "text-right text-ink-700"}`} style={tnum}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Card({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="bg-white border border-ink-200 rounded-xl p-5">
      <h2 className="font-display font-bold text-lg text-ink-800">{title}</h2>
      {note && <p className="text-[12px] text-ink-500 mt-0.5 mb-3">{note}</p>}
      {!note && <div className="mb-3" />}
      {children}
    </section>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-white border border-ink-200 rounded-xl p-4">
      <div className="text-[11px] font-bold uppercase tracking-wider text-ink-500">{label}</div>
      <div className="mt-1 font-display font-extrabold text-xl text-ink-800" style={tnum}>
        {value}
      </div>
    </div>
  );
}

function Fact({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <div className="text-[11px] font-bold uppercase tracking-wider text-ink-500">{label}</div>
      <div className={`mt-0.5 text-ink-800 font-semibold ${mono ? "font-mono" : ""}`} style={tnum}>
        {value}
      </div>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-sm text-ink-500">{text}</div>;
}
