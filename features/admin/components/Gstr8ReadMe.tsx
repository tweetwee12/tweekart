import { FileSpreadsheet, ListChecks, TriangleAlert, Upload } from "lucide-react";

/**
 * The workbook's Read Me sheet.
 *
 * Written in our own words rather than copied across, for two reasons: the
 * original is GSTN's text, and half of it describes buttons that only exist in
 * Excel ("Launch the GSTR-8 Excel based Offline Tool", "Open saved version").
 * Instructions that name actions a reader cannot find are worse than none. The
 * structure follows the original — what the tool is, how to prepare a return,
 * how to handle the portal's errors — so anyone who has used the workbook finds
 * the same sections in the same order.
 */
export function Gstr8ReadMe({ hasCollectorGstin }: { hasCollectorGstin: boolean }) {
  return (
    <section className="bg-white border border-ink-200 rounded-xl p-5 space-y-5">
      <div>
        <h2 className="font-display font-extrabold text-base flex items-center gap-2">
          <FileSpreadsheet size={18} strokeWidth={1.75} className="text-orange-600" />
          Read Me
        </h2>
        <p className="text-[13px] text-ink-700 mt-2 max-w-3xl leading-relaxed">
          This is the GST portal&apos;s GSTR-8 Offline Utility rebuilt inside the admin panel. It prepares the
          return and produces the JSON you upload at{" "}
          <a
            href="https://www.gst.gov.in"
            target="_blank"
            rel="noreferrer"
            className="text-orange-600 font-semibold hover:underline"
          >
            gst.gov.in
          </a>
          . <strong>Nothing is filed from here.</strong> Filing still happens on the portal, and the return is due
          on the 10th of the month after the period.
        </p>
      </div>

      <div>
        <h3 className="text-[13px] font-extrabold text-ink-900 flex items-center gap-1.5">
          <ListChecks size={15} strokeWidth={2} className="text-ink-500" />
          Preparing a return
        </h3>
        <ol className="mt-2 space-y-1.5 text-[13px] text-ink-700 list-decimal pl-5 max-w-3xl">
          <li>
            Pick the <strong>financial year</strong> and <strong>tax period</strong> at the top. Each period keeps
            its own draft, so switching away and back loses nothing.
          </li>
          <li>
            <strong>Table 3 is usually already filled.</strong> A job runs on the 1st of each month and prepares the
            previous month from orders, so the return is normally there to review rather than to key in. It never
            touches a period anyone has worked on, so anything you have edited is safe.
          </li>
          <li>
            Press <strong>Fill Table 3 from orders</strong> to bring in the month&apos;s supplies yourself, then check
            them.
            It replaces Table 3 rather than adding to it, so pressing it twice cannot double a month. Rows that
            could not be filed are left out and the reason for each is on{" "}
            <strong>GST &amp; TCS</strong>.
          </li>
          <li>
            Fill any other sheet that applies. <strong>3.1 UNRD</strong> is for supplies by unregistered sellers;{" "}
            <strong>4 Amend</strong> and <strong>4.1 Amend-UNRD</strong> correct a period you have already filed.
            A sheet with nothing to declare stays empty.
          </li>
          <li>
            Watch the validation bar. Cells are checked as you type and a failing one turns red with the reason on
            it — the same rules and the same wording the portal&apos;s utility uses.
          </li>
          <li>
            Press <strong>Save draft</strong> as you go, and <strong>Generate JSON</strong> when every sheet is
            clean. Upload that file on the portal, preview it there, and file.
          </li>
        </ol>
      </div>

      <div>
        <h3 className="text-[13px] font-extrabold text-ink-900 flex items-center gap-1.5">
          <Upload size={15} strokeWidth={2} className="text-ink-500" />
          If the portal reports errors
        </h3>
        <p className="mt-2 text-[13px] text-ink-700 max-w-3xl leading-relaxed">
          The portal returns a file of records it could not process. Open the sheet those rows came from, correct
          them here, save, and generate a fresh JSON to upload. Importing the portal&apos;s error file directly is
          not built yet &mdash; for now the errors have to be read on the portal and fixed here.
        </p>
      </div>

      <div className="rounded-md border border-warning-500 bg-warning-50 p-3.5">
        <h3 className="text-[13px] font-extrabold text-ink-900 flex items-center gap-1.5">
          <TriangleAlert size={15} strokeWidth={2} className="text-warning-700" />
          Before you file anything from this tool
        </h3>
        <ul className="mt-2 space-y-1.5 text-[13px] text-ink-700 list-disc pl-5">
          {!hasCollectorGstin && (
            <li>
              <strong>The platform&apos;s TCS registration has not been set up yet</strong>, so there is no operator for the
              return to be filed under.
              Drafts save, but no JSON can be generated.
            </li>
          )}
          <li>
            <strong>Check the JSON format once.</strong> Most of it is read out of the portal utility&apos;s own
            generator, but the placement of <code>pos</code>, and the array name for amendments to unregistered
            supplies, are not confirmed. Generate a file, open the real utility, and use &ldquo;Open Downloaded
            GSTR8 JSON File&rdquo; to import it. If every row lands in the right column, the format is right.
          </li>
          <li>
            <strong>TCS is withheld from seller settlements</strong> at 0.5% of taxable value, stamped on each
            parcel when its lines land. The figures on GST &amp; TCS are tax actually held, not an estimate.
          </li>
          <li>
            <strong>A return still covers a whole order.</strong> Its refund is split across that order&apos;s
            lines by value and nets off the right seller, but there is no item picker on the customer side yet,
            so a partial return cannot be expressed.
          </li>
        </ul>
      </div>
    </section>
  );
}
