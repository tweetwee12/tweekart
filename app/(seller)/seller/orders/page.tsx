import { requireSeller } from "@/features/seller/auth";
import { listSellerOrders } from "@/features/seller/server";
import { OrdersTable } from "@/features/seller/components/OrdersTable";

export const dynamic = "force-dynamic";

export default async function SellerOrdersPage() {
  const auth = await requireSeller();
  if (!auth.ok) return null;
  const items = await listSellerOrders(auth.userId);
  return (
    <div className="space-y-5">
      <h1 className="font-display font-extrabold text-3xl tracking-tight">Orders</h1>
      <p className="text-sm text-ink-600">
        Showing orders containing seller&apos;s products. Only the buyer&apos;s city is shown — full delivery details are released to the logistics partner.
      </p>
      <OrdersTable items={items} suspended={auth.suspended} />
    </div>
  );
}
