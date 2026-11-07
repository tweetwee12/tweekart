import { documentDate, inr2, type TaxSummary } from "@/lib/gst-invoice";
import { posLabel } from "@/lib/gst-state-codes";

/**
 * Pieces shared by the customer's invoice, the seller's copy and the credit
 * note (migration 106), so the three can never show one document two ways.
 */

const tnum = { fontVariantNumeric: "tabular-nums" as const };

/** Taxable value, then the GST per rate under the head it is charged under. */
export function TaxSummaryRows({ summary, taxableLabel = "Taxable value" }: { summary: TaxSummary; taxableLabel?: string }) {
  return (
    <dl className="space-y-1 text-[12px] text-ink-500">
      <Line label={taxableLabel} value={inr2(summary.taxable)} />
      {summary.rows.map(r =>
        r.rate === 0 ? (
          <Line key={r.rate} label="GST 0% (nil-rated items)" value={inr2(0)} />
        ) : summary.kind === "intra" ? (
          <div key={r.rate} className="space-y-1">
            <Line label={`CGST ${r.rate / 2}%`} value={inr2(r.cgst)} />
            <Line label={`SGST ${r.rate / 2}%`} value={inr2(r.sgst)} />
          </div>
        ) : summary.kind === "inter" ? (
          <Line key={r.rate} label={`IGST ${r.rate}%`} value={inr2(r.igst)} />
        ) : (
          // Seller's or delivery state not recognisable: one figure, no head guessed.
          <Line key={r.rate} label={`GST ${r.rate}% included`} value={inr2(r.gst)} />
        )
      )}
    </dl>
  );
}

/** The supplier: name, address and GSTIN (or why there is none). */
export function SupplierLines({
  name,
  address,
  gstin,
  enrolmentId,
  composition
}: {
  name: string;
  address: string | null;
  gstin: string | null;
  enrolmentId: string | null;
  composition: boolean;
}) {
  return (
    <>
      <div className="font-bold text-ink-800">{name}</div>
      {address && <div className="text-ink-600">{address}</div>}
      <div className="text-ink-600">
        {gstin ? `GSTIN ${gstin}` : `Not registered under GST${enrolmentId ? ` · Enrolment no. ${enrolmentId}` : ""}`}
      </div>
      {composition && (
        // Rule 5(1)(g) of the CGST Rules: required on a composition taxpayer's
        // bill of supply.
        <div className="text-ink-500">Composition taxable person, not eligible to collect tax on supplies.</div>
      )}
    </>
  );
}

/** "Invoice no. TK002/2627/1 · 6 Nov 2026", or why there is no number yet. */
export function DocumentNumberLine({
  chargesGst,
  number,
  date,
  cancelled
}: {
  chargesGst: boolean;
  number: string | null;
  date: string | null;
  cancelled: boolean;
}) {
  const kind = chargesGst ? "Invoice" : "Bill of supply";
  if (!number) {
    return <div className="text-ink-500">{kind} number is given when the seller accepts the order.</div>;
  }
  return (
    <div className="text-ink-700">
      {kind} no. <span className="font-mono font-semibold">{number}</span>
      {date ? ` · ${documentDate(date)}` : ""}
      {cancelled && (
        <span className="ml-1.5 text-[11px] font-bold px-1.5 py-0.5 rounded-pill bg-danger-50 text-danger-700">CANCELLED</span>
      )}
    </div>
  );
}

/** "Place of supply: 19-West Bengal" — the delivery state, with its GST code. */
export function PlaceOfSupply({ stateCode, stateName }: { stateCode: string | null; stateName: string | null | undefined }) {
  const label = stateCode ? posLabel(stateCode) : stateName || "—";
  return (
    <div className="text-ink-600">
      Place of supply: <span className="font-semibold text-ink-700">{label}</span>
    </div>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt>{label}</dt>
      <dd style={tnum}>{value}</dd>
    </div>
  );
}
