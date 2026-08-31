"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { rupees } from "@/lib/format";
import { LOW_STOCK_THRESHOLD, type SellerInventoryRow } from "../types";
import { ApprovalBadge } from "./StatusBadge";
import { DataCard, DataCardList, DataCardHeader, DataCardRow } from "@/components/DataCard";

function StockTag({ stock }: { stock: number }) {
  if (stock === 0) {
    return (
      <span className="text-[10px] font-bold px-2 py-0.5 rounded-pill bg-danger-50 text-danger-700">Out of stock</span>
    );
  }
  if (stock < LOW_STOCK_THRESHOLD) {
    return <span className="text-[10px] font-bold px-2 py-0.5 rounded-pill bg-warning-50 text-warning-700">Low</span>;
  }
  return null;
}

// Stock-only editor. Saving never re-submits the listing for approval — that
// is the whole point of the dedicated endpoint (see api/seller/products/[id]/stock).
function StockEditor({ product, suspended }: { product: SellerInventoryRow; suspended: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState(String(product.stock));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsed = Number(value);
  const valid = value.trim() !== "" && Number.isInteger(parsed) && parsed >= 0;
  const changed = valid && parsed !== product.stock;

  async function save() {
    if (!changed || suspended) return;
    setPending(true);
    setError(null);
    const res = await fetch(`/api/seller/products/${product.id}/stock`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stock: parsed })
    });
    const data = await res.json().catch(() => ({ ok: false }));
    setPending(false);
    if (!data.ok) {
      setError(
        data.reason === "suspended"
          ? "Account suspended"
          : data.reason === "invalid_stock"
            ? "Whole number, zero or more"
            : "Couldn't save"
      );
      return;
    }
    router.refresh();
  }

  return (
    <div className="flex flex-col items-end md:items-start gap-1">
      <div className="flex items-center gap-2">
        <input
          type="number"
          min={0}
          step={1}
          inputMode="numeric"
          value={value}
          disabled={suspended || pending}
          aria-label={`Stock for ${product.name}`}
          onChange={e => setValue(e.target.value)}
          onKeyDown={e => {
            if (e.key === "Enter") void save();
          }}
          className="w-20 h-9 px-2 rounded-md border border-ink-200 text-sm text-right font-semibold disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-orange-500"
          style={{ fontVariantNumeric: "tabular-nums" }}
        />
        {changed ? (
          <button
            type="button"
            disabled={pending || suspended}
            onClick={() => void save()}
            className="px-3 h-9 rounded-md bg-orange-500 text-white text-[13px] font-bold shadow-orange disabled:opacity-50 disabled:cursor-not-allowed hover:bg-orange-600"
          >
            {pending ? "…" : "Save"}
          </button>
        ) : (
          <StockTag stock={product.stock} />
        )}
      </div>
      {!valid && value.trim() !== "" && (
        <span className="text-[11px] font-semibold text-danger-700">Whole number, zero or more</span>
      )}
      {error && <span className="text-[11px] font-semibold text-danger-700">{error}</span>}
    </div>
  );
}

export function InventoryTable({ items, suspended }: { items: SellerInventoryRow[]; suspended: boolean }) {
  if (items.length === 0) {
    return (
      <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-ink-500 text-sm">
        No products yet.
      </div>
    );
  }

  return (
    <>
      {/* Mobile: stacked cards */}
      <DataCardList>
        {items.map(p => (
          <DataCard key={`m-${p.id}`}>
            <DataCardHeader trailing={<ApprovalBadge status={p.approval_status} />}>
              <div className="font-semibold text-ink-800">{p.name}</div>
              {p.category && <div className="text-[12px] text-ink-500 mt-0.5">{p.category}</div>}
              {p.sku && <div className="font-mono text-[11px] text-ink-400 mt-0.5">{p.sku}</div>}
            </DataCardHeader>
            <DataCardRow label="Stock">
              <StockEditor product={p} suspended={suspended} />
            </DataCardRow>
            <DataCardRow label="Price">
              <span style={{ fontVariantNumeric: "tabular-nums" }}>{rupees(p.price)}</span>
            </DataCardRow>
            <DataCardRow label="Live">{p.visible ? "Yes" : "No"}</DataCardRow>
          </DataCard>
        ))}
      </DataCardList>

      {/* Desktop: table */}
      <div className="hidden md:block bg-white border border-ink-200 rounded-xl overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="bg-ink-100 text-[12px] uppercase tracking-wider text-ink-600">
            <tr>
              <th className="text-left px-4 py-2.5">Product</th>
              <th className="text-left px-4 py-2.5">SKU</th>
              <th className="text-left px-4 py-2.5">Stock</th>
              <th className="text-right px-4 py-2.5">Price</th>
              <th className="text-left px-4 py-2.5">Status</th>
              <th className="text-left px-4 py-2.5">Live</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {items.map(p => (
              <tr key={p.id} className="align-top">
                <td className="px-4 py-3">
                  <div className="font-semibold text-ink-800">{p.name}</div>
                  {p.category && <div className="text-[12px] text-ink-500 mt-0.5">{p.category}</div>}
                </td>
                <td className="px-4 py-3 font-mono text-[12px] text-ink-500">{p.sku ?? "—"}</td>
                <td className="px-4 py-3">
                  <StockEditor product={p} suspended={suspended} />
                </td>
                <td className="px-4 py-3 text-right" style={{ fontVariantNumeric: "tabular-nums" }}>
                  {rupees(p.price)}
                </td>
                <td className="px-4 py-3">
                  <ApprovalBadge status={p.approval_status} />
                </td>
                <td className="px-4 py-3 text-ink-700">{p.visible ? "Yes" : "No"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
