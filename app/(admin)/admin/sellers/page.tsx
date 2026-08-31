import Link from "next/link";
import { ClipboardList } from "lucide-react";
import { listAdminSellers, listSellerApplications } from "@/features/admin/server";
import { SellersTable } from "@/features/admin/components/SellerControls";
import { SellerApplicationsList } from "@/features/admin/components/SellerApplicationsList";

export const dynamic = "force-dynamic";

export default async function AdminSellersPage() {
  const [sellers, apps] = await Promise.all([
    listAdminSellers(),
    listSellerApplications("pending")
  ]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="font-display font-extrabold text-3xl tracking-tight">Sellers</h1>
        <Link
          href="/admin/sellers/master-sheet"
          className="inline-flex items-center gap-1.5 h-10 px-4 rounded-md border border-ink-300 text-sm font-bold text-ink-700 hover:bg-ink-100"
        >
          <ClipboardList size={16} strokeWidth={1.75} />
          Open master sheet
        </Link>
      </div>

      <section className="space-y-3">
        <h2 className="font-display font-extrabold text-lg">Pending applications</h2>
        <SellerApplicationsList applications={apps as Parameters<typeof SellerApplicationsList>[0]["applications"]} />
      </section>

      <section className="space-y-3">
        <h2 className="font-display font-extrabold text-lg">All sellers</h2>
        <SellersTable sellers={sellers as unknown as Parameters<typeof SellersTable>[0]["sellers"]} />
      </section>
    </div>
  );
}
