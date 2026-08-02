"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Pencil, Heart } from "lucide-react";
import type { CustomerMasterRow } from "@/features/admin/server/customerMasterSheet";
import { rupees } from "@/lib/format";
import { DataCard, DataCardList, DataCardHeader, DataCardRow } from "@/components/DataCard";

const statusBadge: Record<string, string> = {
  active: "bg-success-50 text-success-700",
  suspended: "bg-danger-50 text-danger-700",
  pending: "bg-warning-50 text-warning-700"
};

const roleBadge: Record<string, string> = {
  customer: "bg-ink-100 text-ink-600",
  b2b_buyer: "bg-b2b-50 text-navy-800"
};

function WishlistCell({ r }: { r: CustomerMasterRow }) {
  if (r.wishlist_count === 0) return <span className="text-ink-400 text-[12.5px]">Empty</span>;
  const shown = r.wishlist_products.slice(0, 2).join(", ");
  const more = r.wishlist_count - Math.min(2, r.wishlist_products.length);
  return (
    <div className="text-[12.5px] leading-snug" title={r.wishlist_products.join(", ")}>
      <span className="inline-flex items-center gap-1 font-semibold">
        <Heart size={12} strokeWidth={2} className="text-orange-500" />
        {r.wishlist_count}
      </span>
      <div className="text-ink-500 max-w-[180px] truncate">
        {shown}
        {more > 0 && ` +${more} more`}
      </div>
    </div>
  );
}

function LifetimeCell({ r }: { r: CustomerMasterRow }) {
  return (
    <div className="text-[12.5px] leading-snug">
      <div className="font-semibold">{rupees(r.total_spent)}</div>
      <div className="text-ink-500">{r.orders_count} order{r.orders_count === 1 ? "" : "s"}</div>
    </div>
  );
}

function MonthlyCell({ r }: { r: CustomerMasterRow }) {
  if (r.monthly_orders_count === 0) return <span className="text-ink-400 text-[12.5px]">—</span>;
  return (
    <div className="text-[12.5px] leading-snug">
      <div className="font-semibold text-success-700">{rupees(r.monthly_spent)}</div>
      <div className="text-ink-500">{r.monthly_orders_count} order{r.monthly_orders_count === 1 ? "" : "s"}</div>
    </div>
  );
}

export function CustomerMasterSheetTable({ rows }: { rows: CustomerMasterRow[] }) {
  const router = useRouter();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [, startTransition] = useTransition();

  async function saveGst(userId: string) {
    setPendingId(userId);
    try {
      const res = await fetch(`/api/admin/users/${userId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ gst_number: draft.trim() || null })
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

  if (rows.length === 0) {
    return (
      <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-sm text-ink-500">
        No customers match these filters.
      </div>
    );
  }

  const gstCell = (r: CustomerMasterRow) => {
    const busy = pendingId === r.user_id;
    if (editingId === r.user_id) {
      return (
        <div className="flex items-center gap-1.5 justify-end">
          <input
            autoFocus
            value={draft}
            onChange={e => setDraft(e.target.value.toUpperCase())}
            disabled={busy}
            placeholder="e.g. 27AAECT1234A1Z5"
            className="h-8 w-36 px-2 rounded border border-ink-200 text-[12px] font-mono"
          />
          {busy ? (
            <Loader2 size={16} className="animate-spin text-ink-500" />
          ) : (
            <>
              <button type="button" onClick={() => saveGst(r.user_id)} className="h-8 px-2 rounded bg-navy-800 text-white text-[11px] font-bold">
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
          setEditingId(r.user_id);
          setDraft(r.gst_number ?? "");
        }}
        className="inline-flex items-center gap-1.5 text-[12.5px] font-mono text-ink-800 hover:text-orange-600"
      >
        {r.gst_number ?? <span className="text-ink-400 font-sans italic">Add GST</span>}
        <Pencil size={11} className="text-ink-400" />
      </button>
    );
  };

  return (
    <>
      {/* Mobile: stacked cards */}
      <DataCardList>
        {rows.map(r => (
          <DataCard key={r.user_id}>
            <DataCardHeader
              trailing={
                <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${statusBadge[r.status] ?? "bg-ink-100 text-ink-600"}`}>
                  {r.status}
                </span>
              }
            >
              <div className="font-semibold">{r.name ?? "—"}</div>
              <div className="text-[11px] text-ink-500">{r.email ?? "—"}</div>
              <span className={`inline-block mt-1 text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded ${roleBadge[r.role]}`}>
                {r.role === "b2b_buyer" ? "B2B" : "B2C"}
              </span>
            </DataCardHeader>
            <DataCardRow label="Phone">{r.phone ?? "—"}</DataCardRow>
            <DataCardRow label="Location">{[r.city, r.state].filter(Boolean).join(", ") || "—"}</DataCardRow>
            <DataCardRow label="GST">{gstCell(r)}</DataCardRow>
            <DataCardRow label="Wishlist"><WishlistCell r={r} /></DataCardRow>
            <DataCardRow label="Lifetime"><LifetimeCell r={r} /></DataCardRow>
            <DataCardRow label="This month"><MonthlyCell r={r} /></DataCardRow>
            <DataCardRow label="Last order">
              {r.last_order_at ? new Date(r.last_order_at).toLocaleDateString("en-IN") : "—"}
            </DataCardRow>
          </DataCard>
        ))}
      </DataCardList>

      {/* Desktop: table */}
      <div className="hidden md:block bg-white border border-ink-200 rounded-xl overflow-x-auto">
        <table className="w-full min-w-[1240px] text-sm">
          <thead className="bg-ink-100 text-ink-600 text-[11px] font-bold uppercase tracking-wider">
            <tr>
              <th className="text-left px-4 py-2.5">Customer</th>
              <th className="text-left px-4 py-2.5">Contact</th>
              <th className="text-left px-4 py-2.5">Status</th>
              <th className="text-right px-4 py-2.5">GST number</th>
              <th className="text-left px-4 py-2.5">Wishlist</th>
              <th className="text-left px-4 py-2.5">Lifetime</th>
              <th className="text-left px-4 py-2.5">This month</th>
              <th className="text-left px-4 py-2.5">Last order</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {rows.map(r => (
              <tr key={r.user_id}>
                <td className="px-4 py-3">
                  <div className="font-semibold text-ink-900">{r.name ?? "—"}</div>
                  <span className={`inline-block mt-0.5 text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded ${roleBadge[r.role]}`}>
                    {r.role === "b2b_buyer" ? "B2B" : "B2C"}
                  </span>
                </td>
                <td className="px-4 py-3 text-[12.5px]">
                  <div>{r.email ?? "—"}</div>
                  <div className="text-ink-500">{r.phone ?? "—"}</div>
                </td>
                <td className="px-4 py-3">
                  <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${statusBadge[r.status] ?? "bg-ink-100 text-ink-600"}`}>
                    {r.status}
                  </span>
                </td>
                <td className="px-4 py-3 text-right">{gstCell(r)}</td>
                <td className="px-4 py-3"><WishlistCell r={r} /></td>
                <td className="px-4 py-3"><LifetimeCell r={r} /></td>
                <td className="px-4 py-3"><MonthlyCell r={r} /></td>
                <td className="px-4 py-3 text-[12.5px] text-ink-600">
                  {r.last_order_at ? new Date(r.last_order_at).toLocaleDateString("en-IN") : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
