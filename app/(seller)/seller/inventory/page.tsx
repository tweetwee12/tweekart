import { requireSeller } from "@/features/seller/auth";
import { listSellerInventory } from "@/features/seller/server";
import { InventoryTable } from "@/features/seller/components/InventoryTable";
import { InventoryControls } from "@/features/seller/components/InventoryControls";
import {
  INVENTORY_STOCK_TABS,
  INVENTORY_SORTS,
  type InventoryStockFilter,
  type InventorySort
} from "@/features/seller/types";

export const dynamic = "force-dynamic";

export default async function SellerInventoryPage({
  searchParams
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const auth = await requireSeller();
  if (!auth.ok) return null;

  const sp = await searchParams;
  const str = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const stockRaw = str("stock");
  const sortRaw = str("sort");
  const stock = (INVENTORY_STOCK_TABS as readonly string[]).includes(stockRaw)
    ? (stockRaw as InventoryStockFilter)
    : "all";
  const sort = (INVENTORY_SORTS as readonly string[]).includes(sortRaw) ? (sortRaw as InventorySort) : "stock_asc";
  const category = str("category");
  const q = str("q").trim();

  const { rows, counts, categories } = await listSellerInventory(auth.userId, { stock, category, q, sort });

  const filtered = q !== "" || category !== "" || stock !== "all";
  const emptyMessage =
    counts.all === 0 && !filtered
      ? "No products yet."
      : stock === "low"
        ? "No low-stock products."
        : stock === "out"
          ? "Nothing is out of stock."
          : "No products match these filters.";

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">Inventory</h1>
        <p className="text-sm text-ink-600 mt-1">
          Stock across your catalogue. Out-of-stock products stop selling immediately, even while approved. Changing stock
          here keeps the listing live — it is not sent back for review.
        </p>
      </div>

      <InventoryControls counts={counts} categories={categories} />

      {rows.length === 0 ? (
        <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-ink-500 text-sm">{emptyMessage}</div>
      ) : (
        <InventoryTable items={rows} suspended={auth.suspended} />
      )}
    </div>
  );
}
