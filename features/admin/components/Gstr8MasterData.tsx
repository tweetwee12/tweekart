import { Lock } from "lucide-react";
import { GST_STATES } from "@/lib/gst-state-codes";
import { FINANCIAL_YEARS, MONTHS } from "@/lib/gstr8/types";
import { TCS_RATE_CHANGE_ON, TCS_RATE_CURRENT, TCS_RATE_LEGACY } from "@/lib/tcs";

/**
 * The workbook's Master sheet: the code lists every dropdown is built from.
 *
 * Read-only here, and deliberately so. In the .xlsm this sheet is editable
 * because a spreadsheet has nowhere else to keep a list; here the same values
 * live in code (`lib/gst-state-codes.ts`, `lib/gstr8/types.ts`, `lib/tcs.ts`)
 * and are the GST department's own codes. Letting someone type a 39th state
 * would produce a return the portal rejects, so the sheet shows what the
 * pickers offer and says where it comes from.
 */
export function Gstr8MasterData() {
  const changeOn = TCS_RATE_CHANGE_ON.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC"
  });

  return (
    <section className="bg-white border border-ink-200 rounded-xl p-5 space-y-5">
      <div>
        <h2 className="font-display font-extrabold text-base flex items-center gap-2">
          <Lock size={16} strokeWidth={2} className="text-ink-500" />
          Master sheet
        </h2>
        <p className="text-[13px] text-ink-600 mt-1.5 max-w-3xl">
          Every list the pickers on the other sheets are built from. Read-only: these are the GST department&apos;s
          codes, not settings. They live in{" "}
          <code className="text-[12px]">lib/gst-state-codes.ts</code>,{" "}
          <code className="text-[12px]">lib/gstr8/types.ts</code> and <code className="text-[12px]">lib/tcs.ts</code>.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div>
          <h3 className="text-[11px] font-bold text-ink-600 uppercase tracking-wider">Tax period</h3>
          <ul className="mt-2 text-[13px] text-ink-700 space-y-0.5">
            {MONTHS.map(m => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="text-[11px] font-bold text-ink-600 uppercase tracking-wider">Financial year</h3>
          <ul className="mt-2 text-[13px] text-ink-700 space-y-0.5">
            {FINANCIAL_YEARS.map(y => (
              <li key={y} className="tabular-nums">
                {y}
              </li>
            ))}
          </ul>
          <h3 className="text-[11px] font-bold text-ink-600 uppercase tracking-wider mt-5">Action</h3>
          <ul className="mt-2 text-[13px] text-ink-700 space-y-0.5">
            <li>
              Add <span className="text-ink-500">&mdash; flag &ldquo;A&rdquo; in the JSON</span>
            </li>
            <li>
              Delete <span className="text-ink-500">&mdash; flag &ldquo;D&rdquo;</span>
            </li>
          </ul>
        </div>
        <div>
          <h3 className="text-[11px] font-bold text-ink-600 uppercase tracking-wider">TCS rate</h3>
          <table className="mt-2 text-[13px] w-full">
            <tbody>
              <tr className="border-b border-ink-100">
                <td className="py-1.5 pr-3 text-ink-600">Before {changeOn}</td>
                <td className="py-1.5 text-right tabular-nums font-semibold">
                  {(TCS_RATE_LEGACY * 100).toFixed(2)}%
                </td>
              </tr>
              <tr className="border-b border-ink-100">
                <td className="py-1.5 pr-3 text-ink-600">From {changeOn}</td>
                <td className="py-1.5 text-right tabular-nums font-semibold">
                  {(TCS_RATE_CURRENT * 100).toFixed(2)}%
                </td>
              </tr>
            </tbody>
          </table>
          <p className="text-[12px] text-ink-500 mt-2 leading-relaxed">
            Inter-state is all IGST; intra-state splits in equal halves across CGST and SGST. Validation accepts a
            total anywhere between 0.5% and 1% of the net amount, because a period spanning the change carries
            both rates and an amendment to an older period carries the old one.
          </p>
        </div>
      </div>

      <div>
        <h3 className="text-[11px] font-bold text-ink-600 uppercase tracking-wider">
          Place of supply &mdash; {GST_STATES.length} codes
        </h3>
        <div className="mt-2 grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-x-6 gap-y-0.5 text-[13px] text-ink-700">
          {GST_STATES.map(s => (
            <div key={s.code} className="flex gap-2">
              <span className="font-mono text-ink-500 tabular-nums">{s.code}</span>
              <span className="truncate">{s.name}</span>
            </div>
          ))}
        </div>
        <p className="text-[12px] text-ink-500 mt-2.5 max-w-3xl leading-relaxed">
          Codes 25, 28 and 39 are absent on purpose: Daman &amp; Diu and Dadra &amp; Nagar Haveli merged into 26,
          and Andhra Pradesh moved to 37 when the state was split. 96 and 97 were added in utility release 7.6.
        </p>
      </div>
    </section>
  );
}
