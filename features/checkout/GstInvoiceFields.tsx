"use client";

import { BUYER_GST_MESSAGE, parseBuyerGst } from "@/lib/gst/buyer-gstin";

export type GstInvoiceDraft = { on: boolean; gstin: string; business_name: string };

/**
 * "Need a GST invoice?" at checkout. Ticked, it asks for the customer's GSTIN
 * and registered business name; they are printed on every invoice of the order
 * so the business can claim the GST as input tax credit. Checked as typed
 * (shape and check digit) — the server checks again before placing the order.
 */
export function GstInvoiceFields({ value, onChange }: { value: GstInvoiceDraft; onChange: (v: GstInvoiceDraft) => void }) {
  const parsed = value.on ? parseBuyerGst({ gstin: value.gstin, business_name: value.business_name }) : null;
  // Only complain about a field once something has been typed in it.
  const gstinError =
    parsed && !parsed.ok && value.gstin.trim() && (parsed.error === "gstin_format" || parsed.error === "gstin_check_digit")
      ? BUYER_GST_MESSAGE[parsed.error]
      : null;
  return (
    <section className="bg-white border border-ink-200 rounded-xl p-5">
      <label className="flex items-start gap-2.5 cursor-pointer">
        <input
          type="checkbox"
          checked={value.on}
          onChange={e => onChange({ ...value, on: e.target.checked })}
          className="w-4 h-4 mt-0.5 accent-[var(--tk-orange-500)]"
        />
        <span>
          <span className="block text-sm font-bold text-ink-900">Need a GST invoice?</span>
          <span className="block text-[12px] text-ink-500">For a registered business: your GSTIN goes on the invoice so you can claim the GST.</span>
        </span>
      </label>
      {value.on && (
        <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block">
            <span className="block text-[12px] font-bold text-ink-600 mb-1">GSTIN</span>
            <input
              value={value.gstin}
              onChange={e => onChange({ ...value, gstin: e.target.value.toUpperCase() })}
              maxLength={20}
              autoComplete="off"
              placeholder="19ABCDE1234F1Z5"
              className={`w-full h-10 px-3 rounded-md border bg-white text-sm font-mono ${gstinError ? "border-danger-500" : "border-ink-300"}`}
            />
            {gstinError && <span className="block text-[12px] font-semibold text-danger-700 mt-1">{gstinError}</span>}
          </label>
          <label className="block">
            <span className="block text-[12px] font-bold text-ink-600 mb-1">Business name (as registered)</span>
            <input
              value={value.business_name}
              onChange={e => onChange({ ...value, business_name: e.target.value })}
              maxLength={100}
              className="w-full h-10 px-3 rounded-md border border-ink-300 bg-white text-sm"
            />
          </label>
        </div>
      )}
    </section>
  );
}

/** What to send with the order: the parsed details, null for none, or the problem to show. */
export function gstInvoicePayload(v: GstInvoiceDraft): { ok: true; value: { gstin: string; business_name: string } | null } | { ok: false; message: string } {
  if (!v.on) return { ok: true, value: null };
  const parsed = parseBuyerGst({ gstin: v.gstin, business_name: v.business_name });
  if (!parsed.ok) return { ok: false, message: BUYER_GST_MESSAGE[parsed.error] };
  if (!parsed.value) return { ok: false, message: BUYER_GST_MESSAGE.gstin_required };
  return { ok: true, value: parsed.value };
}
