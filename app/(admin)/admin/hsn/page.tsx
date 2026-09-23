import Link from "next/link";
import { getHsnStats, searchHsnCodes } from "@/features/admin/server/hsn";
import { HsnManager } from "@/features/admin/components/HsnManager";

export const dynamic = "force-dynamic";

export const metadata = { title: "HSN manager" };

export default async function AdminHsnPage() {
  // The default view is the codes the catalogue actually uses — 78 of 22,614.
  const [rows, stats] = await Promise.all([
    searchHsnCodes({ q: "", kind: "hsn", limit: 60 }),
    getHsnStats()
  ]);

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">HSN manager</h1>
        <p className="text-sm text-ink-600 mt-1 max-w-3xl">
          The official CBIC HSN and SAC list, searchable by keyword. Set the GST rate for a code here and it shows on
          the product form when a seller picks it. The list itself is imported from the government spreadsheet —
          see <code className="text-[12px]">_dbtools/import-hsn.mjs</code> to refresh it.{" "}
          <Link href="/admin/finance" className="font-semibold text-orange-600 hover:text-orange-700">
            Chapter-level defaults
          </Link>{" "}
          still apply to any code without a rate of its own.
        </p>
      </header>

      <HsnManager initial={rows.filter(r => r.usage_count > 0)} stats={stats} />
    </div>
  );
}
