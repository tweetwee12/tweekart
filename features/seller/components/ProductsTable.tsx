import Link from "next/link";
import { rupees } from "@/lib/format";
import { LOW_STOCK_THRESHOLD, type SellerProduct } from "../types";
import { ApprovalBadge } from "./StatusBadge";
import { DataCard, DataCardList, DataCardHeader, DataCardRow, DataCardActions } from "@/components/DataCard";
import { ProductImage } from "@/features/products/components/ProductImage";

const meta = (p: SellerProduct) => `${p.category} · ${p.condition === "refurbished" ? "Refurbished" : "New"}`;
const editLabel = (p: SellerProduct) => (p.approval_status === "rejected" ? "Edit & resubmit" : "Edit");

function Codes({ p }: { p: SellerProduct }) {
  if (!p.sku && !p.hsn_code) return null;
  return (
    <div className="text-[11px] text-ink-400 mt-0.5 font-mono">
      {p.sku && <span>SKU {p.sku}</span>}
      {p.sku && p.hsn_code && <span> · </span>}
      {p.hsn_code && <span>HSN {p.hsn_code}</span>}
    </div>
  );
}

export function ProductsTable({ products }: { products: SellerProduct[] }) {
  return (
    <>
      {/* Mobile: stacked cards */}
      <DataCardList>
        {products.map(p => (
          <DataCard key={`m-${p.id}`}>
            <DataCardHeader trailing={<ApprovalBadge status={p.approval_status} />}>
              <div className="flex items-start gap-3">
                <div className="w-12 h-12 shrink-0 rounded-md overflow-hidden border border-ink-200">
                  <ProductImage src={p.images[0]} alt={p.name} width={48} height={48} className="object-cover w-full h-full" />
                </div>
                <div className="min-w-0">
                  <div className="font-semibold">{p.name}</div>
                  <div className="text-[12px] text-ink-500 mt-0.5">{meta(p)}</div>
                  <Codes p={p} />
                  {p.approval_status === "rejected" && p.rejection_reason && (
                    <p className="mt-1 text-[12px] text-danger-700 bg-danger-50 inline-block px-2 py-0.5 rounded">
                      Reason: {p.rejection_reason}
                    </p>
                  )}
                </div>
              </div>
            </DataCardHeader>
            <DataCardRow label="Price">
              <span className="font-semibold" style={{ fontVariantNumeric: "tabular-nums" }}>{rupees(p.price)}</span>
            </DataCardRow>
            <DataCardRow label="Stock">
              <span
                className={`font-bold ${p.stock < LOW_STOCK_THRESHOLD ? "text-warning-700" : ""}`}
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {p.stock}
              </span>
            </DataCardRow>
            <DataCardActions>
              <Link href={`/seller/products/${p.id}`} className="text-orange-600 font-bold hover:text-orange-700">
                {editLabel(p)}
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
                  <div className="flex items-start gap-3">
                    <div className="w-11 h-11 shrink-0 rounded-md overflow-hidden border border-ink-200">
                      <ProductImage src={p.images[0]} alt={p.name} width={44} height={44} className="object-cover w-full h-full" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-semibold">{p.name}</div>
                      <div className="text-[12px] text-ink-500 mt-0.5">{meta(p)}</div>
                      <Codes p={p} />
                      {p.approval_status === "rejected" && p.rejection_reason && (
                        <p className="mt-1 text-[12px] text-danger-700 bg-danger-50 inline-block px-2 py-0.5 rounded">
                          Reason: {p.rejection_reason}
                        </p>
                      )}
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3">
                  <ApprovalBadge status={p.approval_status} />
                </td>
                <td className="px-4 py-3 text-right font-semibold" style={{ fontVariantNumeric: "tabular-nums" }}>
                  {rupees(p.price)}
                </td>
                <td
                  className={`px-4 py-3 text-right font-bold ${p.stock < LOW_STOCK_THRESHOLD ? "text-warning-700" : ""}`}
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {p.stock}
                </td>
                <td className="px-4 py-3 text-right">
                  <Link href={`/seller/products/${p.id}`} className="text-orange-600 font-bold hover:text-orange-700">
                    {editLabel(p)}
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
