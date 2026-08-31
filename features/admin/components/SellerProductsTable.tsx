"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Pencil, ImageOff } from "lucide-react";
import type { SellerMasterProductRow } from "@/features/admin/server/sellerMasterSheet";
import { rupees } from "@/lib/format";

const approvalBadge: Record<string, string> = {
  approved: "bg-success-50 text-success-700",
  pending: "bg-warning-50 text-warning-700",
  rejected: "bg-danger-50 text-danger-700"
};

export function SellerProductsTable({ products }: { products: SellerMasterProductRow[] }) {
  const router = useRouter();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [, startTransition] = useTransition();

  async function savePrice(productId: string) {
    const price = Math.round(Number(draft));
    if (!Number.isFinite(price) || price <= 0) {
      alert("Enter a price greater than 0.");
      return;
    }
    setPendingId(productId);
    try {
      const res = await fetch(`/api/admin/products/${productId}/price`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ price })
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) {
        alert(`Failed: ${out.reason ?? res.statusText}`);
      } else {
        setEditingId(null);
        startTransition(() => router.refresh());
      }
    } finally {
      setPendingId(null);
    }
  }

  if (products.length === 0) {
    return <p className="text-sm text-ink-500 p-5">This seller has no listings yet.</p>;
  }

  const priceCell = (p: SellerMasterProductRow) => {
    const busy = pendingId === p.id;
    if (editingId === p.id) {
      return (
        <div className="flex items-center gap-1.5 justify-end">
          <input
            autoFocus
            type="number"
            min={1}
            value={draft}
            onChange={e => setDraft(e.target.value)}
            disabled={busy}
            className="h-8 w-24 px-2 rounded border border-ink-200 text-[13px] text-right tabular-nums"
          />
          {busy ? (
            <Loader2 size={16} className="animate-spin text-ink-500" />
          ) : (
            <>
              <button type="button" onClick={() => savePrice(p.id)} className="h-8 px-2 rounded bg-navy-800 text-white text-[11px] font-bold">
                Save
              </button>
              <button type="button" onClick={() => setEditingId(null)} className="h-8 px-2 rounded border border-ink-200 text-[11px] font-bold text-ink-600">
                Cancel
              </button>
            </>
          )}
        </div>
      );
    }
    return (
      <button
        type="button"
        onClick={() => {
          setEditingId(p.id);
          setDraft(String(p.price));
        }}
        className="inline-flex items-center gap-1.5 tabular-nums text-ink-800 hover:text-orange-600"
      >
        {rupees(p.price)}
        <Pencil size={12} className="text-ink-400" />
      </button>
    );
  };

  return (
    <table className="w-full min-w-[1360px] text-sm mt-3">
      <thead className="bg-ink-100 text-ink-600 text-[11px] font-bold uppercase tracking-wider">
        <tr>
          <th className="text-left px-4 py-2.5">Image</th>
          <th className="text-left px-4 py-2.5">Product name</th>
          <th className="text-left px-4 py-2.5">Description</th>
          <th className="text-left px-4 py-2.5">SKU</th>
          <th className="text-left px-4 py-2.5">HSN</th>
          <th className="text-left px-4 py-2.5">Category</th>
          <th className="text-right px-4 py-2.5">Price</th>
          <th className="text-right px-4 py-2.5">Stock</th>
          <th className="text-right px-4 py-2.5">Sales (this month)</th>
          <th className="text-right px-4 py-2.5">Sales (total)</th>
          <th className="text-left px-4 py-2.5">Status</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-ink-100">
        {products.map(p => (
          <tr key={p.id}>
            <td className="px-4 py-3">
              <span className="block w-12 h-12 rounded-md border border-ink-100 bg-white overflow-hidden shrink-0 flex items-center justify-center">
                {p.images?.[0] ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.images[0]} alt="" className="w-full h-full object-cover" loading="lazy" />
                ) : (
                  <ImageOff size={16} className="text-ink-300" />
                )}
              </span>
            </td>
            <td className="px-4 py-3 font-semibold max-w-[200px] truncate">{p.name}</td>
            <td className="px-4 py-3 text-ink-600 max-w-[240px] truncate" title={p.description ?? ""}>
              {p.description || "—"}
            </td>
            <td className="px-4 py-3 font-mono text-[12.5px] text-ink-600">{p.sku ?? "—"}</td>
            <td className="px-4 py-3 font-mono text-[12.5px] text-ink-600">{p.hsn_code ?? "—"}</td>
            <td className="px-4 py-3 text-ink-600">{p.category}</td>
            <td className="px-4 py-3 text-right">{priceCell(p)}</td>
            <td className="px-4 py-3 text-right tabular-nums">{p.stock}</td>
            <td className="px-4 py-3 text-right tabular-nums">{rupees(p.monthly_sales)}</td>
            <td className="px-4 py-3 text-right tabular-nums font-semibold text-success-700">{rupees(p.total_sales)}</td>
            <td className="px-4 py-3">
              <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${approvalBadge[p.approval_status] ?? "bg-ink-100 text-ink-600"}`}>
                {p.approval_status}
                {p.approval_status === "approved" && !p.visible ? " · hidden" : ""}
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
