"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pause, Play, Trash2 } from "lucide-react";
import { rupees } from "@/lib/format";
import type { SellerMasterRow } from "@/features/admin/server/sellerMasterSheet";
import type { DeleteSellerSuccess } from "@/features/admin/seller-delete";
import { DataCard, DataCardList, DataCardHeader, DataCardRow, DataCardActions } from "@/components/DataCard";
import { RejectionDialog } from "./RejectionDialog";
import { SellerDeleteDialog, SellerDeletedBanner } from "./SellerDeleteDialog";

function formatAddress(r: SellerMasterRow): string {
  return [r.address_line1, r.city, [r.state, r.pincode].filter(Boolean).join(" ")].filter(Boolean).join(", ") || "—";
}

const statusBadge: Record<string, string> = {
  active: "bg-success-50 text-success-700",
  suspended: "bg-danger-50 text-danger-700",
  pending: "bg-warning-50 text-warning-700"
};

function ProductsCell({ r }: { r: SellerMasterRow }) {
  return (
    <div className="text-[12.5px] leading-snug">
      <span className="font-semibold text-success-700">{r.products_active} active</span>
      {r.products_pending > 0 && <span className="text-warning-700"> · {r.products_pending} pending</span>}
      {r.products_rejected > 0 && <span className="text-ink-500"> · {r.products_rejected} rejected</span>}
    </div>
  );
}

function InventoryCell({ r }: { r: SellerMasterRow }) {
  return (
    <div className="text-[12.5px] leading-snug">
      <span className="font-semibold">{r.inventory_units.toLocaleString("en-IN")} units</span>
      {r.low_stock_count > 0 && (
        <span className="ml-1.5 inline-block text-[10.5px] font-bold px-1.5 py-0.5 rounded-pill bg-warning-50 text-warning-700">
          {r.low_stock_count} low
        </span>
      )}
    </div>
  );
}

function PayoutsCell({ r }: { r: SellerMasterRow }) {
  return (
    <div className="text-[12.5px] leading-snug">
      <div>
        <span className="text-ink-500">Paid </span>
        <span className="font-semibold">{rupees(r.payouts_paid)}</span>
      </div>
      {r.payouts_pending > 0 && (
        <div>
          <span className="text-ink-500">Owed </span>
          <span className="font-semibold text-warning-700">{rupees(r.payouts_pending)}</span>
        </div>
      )}
    </div>
  );
}

function ReturnsCell({ r }: { r: SellerMasterRow }) {
  if (r.returns_count === 0) return <span className="text-ink-400 text-[12.5px]">None</span>;
  return (
    <div className="text-[12.5px] leading-snug">
      <span className="font-semibold">{r.returns_count}</span>
      {r.returns_refunded > 0 && <span className="text-ink-500"> · {rupees(r.returns_refunded)} refunded</span>}
    </div>
  );
}

export function SellerMasterSheetTable({ rows }: { rows: SellerMasterRow[] }) {
  const router = useRouter();
  const [suspendTarget, setSuspendTarget] = useState<SellerMasterRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SellerMasterRow | null>(null);
  const [deleted, setDeleted] = useState<DeleteSellerSuccess | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function setSuspended(sellerId: string, suspended: boolean, reason = "") {
    setBusyId(sellerId);
    setError(null);
    try {
      const res = await fetch(`/api/admin/sellers/${sellerId}/suspend`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ suspended, reason })
      });
      if (!res.ok) setError(`Couldn't ${suspended ? "suspend" : "unsuspend"} the seller. Please try again.`);
    } catch {
      setError("Couldn't reach the server. Please try again.");
    } finally {
      setBusyId(null);
      setSuspendTarget(null);
      router.refresh();
    }
  }

  // Suspend for active sellers, unsuspend for suspended ones. A pending seller
  // gets neither: unsuspending sets 'active', which would skip their approval.
  const actions = (r: SellerMasterRow) => (
    <>
      {r.status === "suspended" ? (
        <button
          type="button"
          disabled={busyId === r.seller_id}
          onClick={() => setSuspended(r.seller_id, false)}
          className="inline-flex items-center gap-1 h-8 px-3 rounded bg-success-500 text-white text-[12px] font-bold hover:bg-success-700 disabled:opacity-50 whitespace-nowrap"
        >
          <Play size={13} strokeWidth={1.75} /> Unsuspend
        </button>
      ) : r.status === "active" ? (
        <button
          type="button"
          onClick={() => setSuspendTarget(r)}
          className="inline-flex items-center gap-1 h-8 px-3 rounded border border-danger-500 text-danger-700 text-[12px] font-bold hover:bg-danger-50 whitespace-nowrap"
        >
          <Pause size={13} strokeWidth={1.75} /> Suspend
        </button>
      ) : null}
      {/* Secondary styling on purpose: this can't be undone, and the dialog
          refuses any seller with sales — suspend those instead. */}
      <button
        type="button"
        onClick={() => setDeleteTarget(r)}
        aria-label={`Delete ${r.business_name}`}
        className="inline-flex items-center gap-1 h-8 px-3 rounded border border-ink-200 text-ink-600 text-[12px] font-bold hover:border-danger-500 hover:text-danger-700 hover:bg-danger-50 whitespace-nowrap"
      >
        <Trash2 size={13} strokeWidth={1.75} /> Delete
      </button>
    </>
  );

  return (
    <>
      {deleted && <SellerDeletedBanner result={deleted} onDismiss={() => setDeleted(null)} />}
      {error && (
        <p className="mb-3 bg-danger-50 border border-danger-100 text-danger-700 text-[13px] font-semibold rounded-xl px-4 py-3">
          {error}
        </p>
      )}

      {rows.length === 0 && (
        <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-sm text-ink-500">
          No sellers match these filters.
        </div>
      )}

      {rows.length > 0 && (
      <>
      {/* Mobile: stacked cards */}
      <DataCardList>
        {rows.map(r => (
          <DataCard key={r.seller_id}>
            <DataCardHeader
              trailing={
                <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${statusBadge[r.status] ?? "bg-ink-100 text-ink-600"}`}>
                  {r.status}
                </span>
              }
            >
              <div className="font-semibold">{r.business_name}</div>
              <div className="text-[11px] text-ink-500">{r.email ?? "—"}</div>
            </DataCardHeader>
            <DataCardRow label="Phone">{r.phone ?? "—"}</DataCardRow>
            <DataCardRow label="Address">{formatAddress(r)}</DataCardRow>
            <DataCardRow label="Products"><ProductsCell r={r} /></DataCardRow>
            <DataCardRow label="Inventory"><InventoryCell r={r} /></DataCardRow>
            <DataCardRow label="This month">{rupees(r.monthly_sales)}</DataCardRow>
            <DataCardRow label="Payouts"><PayoutsCell r={r} /></DataCardRow>
            <DataCardRow label="Returns"><ReturnsCell r={r} /></DataCardRow>
            <DataCardActions>
              <Link
                href={`/admin/sellers/master-sheet/${r.seller_id}`}
                className="inline-flex items-center h-8 px-3 rounded border border-ink-200 text-[12px] font-bold text-ink-700 hover:bg-ink-100"
              >
                View dashboard
              </Link>
              {actions(r)}
            </DataCardActions>
          </DataCard>
        ))}
      </DataCardList>

      {/* Desktop: table */}
      <div className="hidden md:block bg-white border border-ink-200 rounded-xl overflow-x-auto">
        <table className="w-full min-w-[1640px] text-sm">
          <thead className="bg-ink-100 text-ink-600 text-[11px] font-bold uppercase tracking-wider">
            <tr>
              <th className="text-left px-4 py-2.5">Seller</th>
              <th className="text-left px-4 py-2.5">Contact</th>
              <th className="text-left px-4 py-2.5">Address</th>
              <th className="text-left px-4 py-2.5">Status</th>
              <th className="text-left px-4 py-2.5">Products</th>
              <th className="text-left px-4 py-2.5">Inventory</th>
              <th className="text-right px-4 py-2.5">This month</th>
              <th className="text-left px-4 py-2.5">Payouts</th>
              <th className="text-left px-4 py-2.5">Returns</th>
              <th className="text-right px-4 py-2.5"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-100">
            {rows.map(r => (
              <tr key={r.seller_id}>
                <td className="px-4 py-3">
                  <div className="font-semibold text-ink-900">{r.business_name}</div>
                  <div className="text-[11px] text-ink-500">
                    Joined {r.joined_at.slice(0, 10)}
                  </div>
                </td>
                <td className="px-4 py-3 text-[12.5px]">
                  <div>{r.email ?? "—"}</div>
                  <div className="text-ink-500">{r.phone ?? "—"}</div>
                </td>
                <td className="px-4 py-3 text-[12.5px] text-ink-600 max-w-[220px]">{formatAddress(r)}</td>
                <td className="px-4 py-3">
                  <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${statusBadge[r.status] ?? "bg-ink-100 text-ink-600"}`}>
                    {r.status}
                  </span>
                </td>
                <td className="px-4 py-3"><ProductsCell r={r} /></td>
                <td className="px-4 py-3"><InventoryCell r={r} /></td>
                <td className="px-4 py-3 text-right font-semibold" style={{ fontVariantNumeric: "tabular-nums" }}>
                  {rupees(r.monthly_sales)}
                </td>
                <td className="px-4 py-3"><PayoutsCell r={r} /></td>
                <td className="px-4 py-3"><ReturnsCell r={r} /></td>
                <td className="px-4 py-3 text-right">
                  <div className="inline-flex items-center gap-2 justify-end">
                    <Link
                      href={`/admin/sellers/master-sheet/${r.seller_id}`}
                      className="inline-flex items-center h-8 px-3 rounded border border-ink-200 text-[12px] font-bold text-ink-700 hover:bg-ink-100 whitespace-nowrap"
                    >
                      View
                    </Link>
                    {actions(r)}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      </>
      )}

      <SellerDeleteDialog
        open={!!deleteTarget}
        sellerId={deleteTarget?.seller_id ?? ""}
        businessName={deleteTarget?.business_name ?? ""}
        onClose={() => setDeleteTarget(null)}
        onDeleted={result => {
          setDeleteTarget(null);
          setDeleted(result);
          router.refresh();
        }}
      />
      <RejectionDialog
        open={!!suspendTarget}
        title={`Suspend ${suspendTarget?.business_name ?? ""}?`}
        description="This blocks the seller from all write actions. The reason is audit-logged and shown internally."
        ctaLabel="Suspend seller"
        onClose={() => setSuspendTarget(null)}
        onConfirm={async reason => {
          if (suspendTarget) await setSuspended(suspendTarget.seller_id, true, reason);
        }}
      />
    </>
  );
}
