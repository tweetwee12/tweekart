import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireSeller } from "@/features/seller/auth";
import { getSellerShippingLabels, MAX_LABELS_PER_SHEET } from "@/features/seller/labels";
import { ShippingLabel } from "@/features/seller/components/ShippingLabel";
import { PrintLabelsButton } from "./PrintLabelsButton";
import type { SellerOrderStatus } from "@/features/seller/types";
import { isEkartConfigured } from "@/lib/ekart";

export const dynamic = "force-dynamic";
// Carries consignee names and addresses — never index.
export const metadata: Metadata = { robots: { index: false, follow: false } };

const ORDER_STATUS = new Set(["placed", "confirmed", "packed", "shipped", "delivered", "cancelled"]);
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

/**
 * Print sheet: a pick list followed by one shipping label per order.
 *
 * Two entry points, both landing here:
 *   ?ids=a,b,c   — the orders the seller ticked on the Orders page
 *   ?status=&q=… — every order the Orders page's current filters match
 *
 * Delivery is the browser's own print dialog (→ "Save as PDF"), which is why
 * the page is laid out in millimetres rather than rendered server-side into a
 * PDF: no dependency, and the seller gets the paper size their printer
 * actually has.
 */
export default async function SellerOrderLabelsPage({
  searchParams
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const auth = await requireSeller();
  // With Ekart connected its label is the courier label, so this sheet is a packing slip.
  const courierManaged = isEkartConfigured();
  if (!auth.ok) return null;

  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");

  // `null` = no selection was made, so fall back to the filters. An `ids=` that
  // is present but empty or malformed stays a (failed) selection and prints
  // nothing — see LabelRequest.
  const idsParam = typeof sp.ids === "string" ? sp.ids : null;
  const ids =
    idsParam === null
      ? undefined
      : idsParam
          .split(",")
          .map(s => s.trim())
          .filter(Boolean);

  const q = str("q").trim();
  const statusRaw = str("status");
  const status = (ORDER_STATUS.has(statusRaw) ? statusRaw : "all") as SellerOrderStatus | "all";
  const from = isDate(str("from")) ? str("from") : "";
  const to = isDate(str("to")) ? str("to") : "";

  const { labels, pick_list, truncated } = await getSellerShippingLabels(auth.userId, {
    orderIds: ids,
    filter: { q: q || undefined, status, from: from || undefined, to: to || undefined }
  });

  // Preserve the filters the seller came in with, so "Back to orders" returns
  // to the same view rather than an unfiltered list.
  const back = new URLSearchParams();
  if (q) back.set("q", q);
  if (status !== "all") back.set("status", status);
  if (from) back.set("from", from);
  if (to) back.set("to", to);
  const backHref = `/seller/orders${back.toString() ? `?${back}` : ""}`;

  const units = labels.reduce((s, l) => s + l.units, 0);
  const codCount = labels.filter(l => !l.money.prepaid).length;

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: PRINT_CSS }} />

      <div className="tk-label-sheet space-y-5">
        <header className="print:hidden space-y-3">
          <Link
            href={backHref}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-600 hover:text-ink-800"
          >
            <ArrowLeft size={16} strokeWidth={1.75} /> Back to orders
          </Link>

          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="font-display font-extrabold text-3xl tracking-tight">{courierManaged ? "Packing slips" : "Shipping labels"}</h1>
              <p className="text-sm text-ink-600 mt-1">
                {labels.length === 0
                  ? "Nothing to label."
                  : `${labels.length} ${labels.length === 1 ? "label" : "labels"} · ${units} ${
                      units === 1 ? "piece" : "pieces"
                    } · ${codCount} COD`}
              </p>
            </div>
            {labels.length > 0 && <PrintLabelsButton count={labels.length} />}
          </div>

          {truncated && (
            <p className="text-[13px] font-semibold text-warning-700 bg-warning-50 border border-warning-500/30 rounded-md px-3 py-2">
              More orders matched than one sheet holds — showing the {MAX_LABELS_PER_SHEET} most recent. Narrow the
              date range on Orders and print the rest in a second pass.
            </p>
          )}

          {labels.length > 0 && (
            <p className="text-[13px] text-ink-600">
              Print on A4 — two labels per page, then cut along the border. Leave &ldquo;Background graphics&rdquo;
              off; the label is designed to print correctly without it. Choose &ldquo;Save as PDF&rdquo; in the print
              dialog to download the sheet instead.
            </p>
          )}
        </header>

        {labels.length === 0 ? (
          <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-ink-500 text-sm print:hidden">
            No labellable orders here. Cancelled orders and orders still awaiting payment have no parcel to label.
          </div>
        ) : (
          <>
            {/* Pick list — what to pull off the shelf before packing anything.
                Its own page, so it can live on the bench while the labels go on boxes. */}
            <section className="tk-pick bg-white border-2 border-ink-900 rounded-sm p-4">
              <div className="flex items-baseline justify-between border-b-2 border-ink-900 pb-2">
                <h2 className="font-display font-extrabold text-lg">Pick list</h2>
                <div className="text-[11px] text-ink-600">
                  {new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })} ·{" "}
                  {labels.length} {labels.length === 1 ? "order" : "orders"} · {units}{" "}
                  {units === 1 ? "piece" : "pieces"}
                </div>
              </div>
              <table className="w-full text-[12px] mt-2">
                <thead>
                  <tr className="text-[9px] uppercase tracking-widest text-ink-600 border-b border-ink-300">
                    <th className="text-left py-1.5 font-extrabold">Product</th>
                    <th className="text-left py-1.5 font-extrabold w-[110px]">SKU</th>
                    <th className="text-right py-1.5 font-extrabold w-[70px]">Orders</th>
                    <th className="text-right py-1.5 font-extrabold w-[80px]">Pick qty</th>
                    <th className="text-right py-1.5 font-extrabold w-[60px]">Packed</th>
                  </tr>
                </thead>
                <tbody>
                  {pick_list.map(row => (
                    <tr key={row.key} className="border-b border-ink-100 last:border-0">
                      <td className="py-1.5 pr-2">
                        <span className="font-bold">{row.product_name}</span>
                        {row.variant && <span className="text-ink-600"> · {row.variant}</span>}
                      </td>
                      <td className="py-1.5 font-mono text-ink-700 break-all">{row.sku ?? "—"}</td>
                      <td className="py-1.5 text-right text-ink-700" style={{ fontVariantNumeric: "tabular-nums" }}>
                        {row.orders}
                      </td>
                      <td
                        className="py-1.5 text-right font-display font-extrabold text-[15px]"
                        style={{ fontVariantNumeric: "tabular-nums" }}
                      >
                        {row.qty}
                      </td>
                      {/* Tick box for the packer — the sheet is a working document. */}
                      <td className="py-1.5 text-right">
                        <span className="inline-block w-3.5 h-3.5 border border-ink-900 rounded-[2px] align-middle" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <div className="tk-labels">
              {labels.map(label => (
                <ShippingLabel key={label.order_id} label={label} heading={courierManaged ? "Packing slip" : "Shipping label"} />
              ))}
            </div>
          </>
        )}
      </div>
    </>
  );
}

/**
 * Print geometry, kept next to the page it governs rather than in globals.css —
 * nothing else in the app prints to a fixed physical size.
 *
 * A4 minus 10 mm margins leaves 277 mm of height, so two 135 mm labels plus the
 * gap fill a page exactly. The labels are a fixed height on purpose: a ragged
 * sheet cannot be guillotined in a stack, and sellers cut these apart.
 */
const PRINT_CSS = `
.tk-labels { display: grid; gap: 12px; }

@media print {
  @page { size: A4 portrait; margin: 10mm; }

  /* The panel rail and top bar are hidden globally (globals.css); what is left
     here is the root tab bar and the sheet's own geometry. */
  body { background: #fff; }
  nav[aria-label="Primary"] { display: none !important; }
  [data-panel-content] {
    display: block !important;
    min-height: 0 !important;
    background: #fff !important;
    margin: 0 !important;
    gap: 0 !important;
  }
  .tk-label-sheet { margin: 0; padding: 0; }
  .tk-label-sheet > * + * { margin-top: 0; }

  .tk-pick { break-after: page; page-break-after: always; border-width: 2px; }

  .tk-labels { display: block; }
  .tk-label {
    height: 135mm;
    margin: 0 0 7mm 0;
    break-inside: avoid;
    page-break-inside: avoid;
  }
  /* Every second label ends a page, so cuts land in the same place on each sheet. */
  .tk-label:nth-child(2n) { margin-bottom: 0; break-after: page; page-break-after: always; }
  .tk-label:last-child { break-after: auto; page-break-after: auto; }
}
`;
