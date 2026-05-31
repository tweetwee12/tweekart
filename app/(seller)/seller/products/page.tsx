import Link from "next/link";
import { Plus } from "lucide-react";
import { requireSeller } from "@/features/seller/auth";
import { listSellerProducts } from "@/features/seller/server";
import { ApprovalBadge } from "@/features/seller/components/StatusBadge";
import { rupees } from "@/lib/format";
import { DataCard, DataCardList, DataCardHeader, DataCardRow, DataCardActions } from "@/components/DataCard";

export const dynamic = "force-dynamic";

export default async function SellerProductsPage() {
  const auth = await requireSeller();
  if (!auth.ok) return null;
  const products = await listSellerProducts(auth.userId);
  const disabled = auth.suspended;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="font-display font-extrabold text-3xl tracking-tight">Seller&apos;s products</h1>
        <Link
          href="/seller/products/new"
          aria-disabled={disabled}
          className={`h-11 px-4 inline-flex items-center gap-2 rounded-md font-semibold shadow-orange text-white text-sm ${
            disabled ? "bg-ink-300 pointer-events-none" : "bg-orange-500 hover:bg-orange-600"
          }`}
        >
          <Plus size={16} strokeWidth={1.75} /> Add product
        </Link>
      </div>

      {products.length === 0 ? (
        <div className="bg-white border border-ink-200 rounded-xl p-8 text-center">
          <p className="font-display font-bold text-lg">No listings yet.</p>
          <p className="text-sm text-ink-500 mt-1">Add your first product to start selling.</p>
        </div>
      ) : (
        <>
        {/* Mobile: stacked cards */}
        <DataCardList>
          {products.map(p => (
            <DataCard key={`m-${p.id}`}>
              <DataCardHeader trailing={<ApprovalBadge status={p.approval_status} />}>
                <div className="font-semibold">{p.name}</div>
                <div className="text-[12px] text-ink-500 mt-0.5">
                  {p.category} · {p.condition === "refurbished" ? "Refurbished" : "New"}
                </div>
                {(p.sku || p.hsn_code) && (
                  <div className="text-[11px] text-ink-400 mt-0.5 font-mono">
                    {p.sku && <span>SKU {p.sku}</span>}
                    {p.sku && p.hsn_code && <span> · </span>}
                    {p.hsn_code && <span>HSN {p.hsn_code}</span>}
                  </div>
                )}
                {p.approval_status === "rejected" && p.rejection_reason && (
                  <p className="mt-1 text-[12px] text-danger-700 bg-danger-50 inline-block px-2 py-0.5 rounded">
                    Reason: {p.rejection_reason}
                  </p>
                )}
              </DataCardHeader>
              <DataCardRow label="Price">
                <span className="font-semibold" style={{ fontVariantNumeric: "tabular-nums" }}>{rupees(p.price)}</span>
              </DataCardRow>
              <DataCardRow label="Stock">
                <span className={`font-bold ${p.stock < 5 ? "text-warning-700" : ""}`} style={{ fontVariantNumeric: "tabular-nums" }}>{p.stock}</span>
              </DataCardRow>
              <DataCardActions>
                <Link href={`/seller/products/${p.id}`} className="text-orange-600 font-bold hover:text-orange-700">
                  {p.approval_status === "rejected" ? "Edit & resubmit" : "Edit"}
                </Link>
              </DataCardActions>
            </DataCard>
          ))}
        </DataCardList>

        {/* Desktop: table */}
        <div className="hidden md:block bg-white border border-ink-200 rounded-xl overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-ink-100 text-[12px] uppercase tracking-wider text-ink-600">
              <tr>
                <th className="text-left px-4 py-2.5">Product</th>
                <th className="text-left px-4 py-2.5">Status</th>
                <th className="text-right px-4 py-2.5">Price</th>
                <th className="text-right px-4 py-2.5">Stock</th>
                <th className="text-right px-4 py-2.5">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {products.map(p => (
                <tr key={p.id}>
                  <td className="px-4 py-3">
                    <div className="font-semibold">{p.name}</div>
                    <div className="text-[12px] text-ink-500 mt-0.5">
                      {p.category} · {p.condition === "refurbished" ? "Refurbished" : "New"}
                    </div>
                    {(p.sku || p.hsn_code) && (
                      <div className="text-[11px] text-ink-400 mt-0.5 font-mono">
                        {p.sku && <span>SKU {p.sku}</span>}
                        {p.sku && p.hsn_code && <span> · </span>}
                        {p.hsn_code && <span>HSN {p.hsn_code}</span>}
                      </div>
                    )}
                    {p.approval_status === "rejected" && p.rejection_reason && (
                      <p className="mt-1 text-[12px] text-danger-700 bg-danger-50 inline-block px-2 py-0.5 rounded">
                        Reason: {p.rejection_reason}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <ApprovalBadge status={p.approval_status} />
                  </td>
                  <td
                    className="px-4 py-3 text-right font-semibold"
                    style={{ fontVariantNumeric: "tabular-nums" }}
                  >
                    {rupees(p.price)}
                  </td>
                  <td
                    className={`px-4 py-3 text-right font-bold ${
                      p.stock < 5 ? "text-warning-700" : ""
                    }`}
                    style={{ fontVariantNumeric: "tabular-nums" }}
                  >
                    {p.stock}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link
                      href={`/seller/products/${p.id}`}
                      className="text-orange-600 font-bold hover:text-orange-700"
                    >
                      {p.approval_status === "rejected" ? "Edit & resubmit" : "Edit"}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}
    </div>
  );
}
