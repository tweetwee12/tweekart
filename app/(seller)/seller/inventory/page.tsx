import { requireSeller } from "@/features/seller/auth";
import { listSellerInventory } from "@/features/seller/server";
import { InventoryTable } from "@/features/seller/components/InventoryTable";

export const dynamic = "force-dynamic";

export default async function SellerInventoryPage() {
  const auth = await requireSeller();
  if (!auth.ok) return null;
  const items = await listSellerInventory(auth.userId);
  return (
    <div className="space-y-5">
      <h1 className="font-display font-extrabold text-3xl tracking-tight">Inventory</h1>
      <p className="text-sm text-ink-600">
        Stock across your catalogue, lowest first. Out-of-stock products stop selling immediately, even while approved.
        Changing stock here keeps the listing live — it is not sent back for review.
      </p>
      <InventoryTable items={items} suspended={auth.suspended} />
    </div>
  );
}
