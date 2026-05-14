import { requireB2BUser } from "@/features/b2b/auth";
import { listBuyerOrders } from "@/features/b2b/portal";
import { B2BOrdersList } from "@/features/b2b/components/B2BOrdersList";

export const dynamic = "force-dynamic";

export default async function B2BOrdersPage() {
  const auth = await requireB2BUser();
  if (!auth.ok) return null;
  const items = await listBuyerOrders(auth.userId);

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">B2B orders</h1>
        <p className="text-sm text-ink-600 mt-1">
          Track verification, fulfillment, and delivery. Reorder with one click.
        </p>
      </header>
      <B2BOrdersList items={items} />
    </div>
  );
}
