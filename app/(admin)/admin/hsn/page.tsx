import Link from "next/link";
import { getHsnStats } from "@/features/admin/server/hsn";
import { HsnRateGrid } from "@/features/admin/components/HsnRateGrid";
import { InvalidHsnFixer } from "@/features/admin/components/InvalidHsnFixer";

export const dynamic = "force-dynamic";

export const metadata = { title: "HSN manager" };

export default async function AdminHsnPage() {
  const stats = await getHsnStats();
  const unrated = stats.total - stats.rated;

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">HSN manager</h1>
        <p className="text-sm text-ink-600 mt-1 max-w-3xl">
          The official CBIC HSN and SAC list. Type a GST rate into any row and save the screen &mdash; the rate then
          shows on the product form when a seller picks that code.{" "}
          <Link href="/admin/finance" className="font-semibold text-orange-600 hover:text-orange-700">
            Chapter-level defaults
          </Link>{" "}
          still apply to any code without a rate of its own, and the grid shows which rate a row would inherit.
        </p>
        <p className="text-[13px] text-ink-500 mt-2 tabular-nums">
          {stats.rated.toLocaleString("en-IN")} of {stats.total.toLocaleString("en-IN")} codes rated &middot;{" "}
          {unrated.toLocaleString("en-IN")} still to do &middot; {stats.in_use.toLocaleString("en-IN")} used by live
          listings
        </p>
      </header>

      <HsnRateGrid stats={stats} />

      {/* Listings whose HSN is not in the master at all — typos the old product
          form let through when it only checked the digit count. Shown only when
          there are some: an empty panel here is just noise above the grid. */}
      {stats.unknown_codes.length > 0 && (
        <section>
          <h2 className="font-display font-extrabold text-base">
            Listings on codes that don&apos;t exist ({stats.unknown_codes.length})
          </h2>
          <p className="text-[13px] text-ink-600 mt-1 max-w-3xl">
            These listings carry an HSN that isn&apos;t in the CBIC master, so no rate can ever resolve for them.
            Pick the right code for each.
          </p>
          <div className="mt-3">
            <InvalidHsnFixer />
          </div>
        </section>
      )}
    </div>
  );
}
