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
      <h1 className="font-display font-extrabold text-3xl tracking-tight">Sellers</h1>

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
