"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { MapPin, Pause, Play, Trash2 } from "lucide-react";
import { RejectionDialog } from "./RejectionDialog";
import { PickupAddressDialog } from "./PickupAddressDialog";
import { SellerDeleteDialog } from "./SellerDeleteDialog";
import { describeDeletion, type DeleteSellerSuccess } from "../seller-delete";
import { DataCard, DataCardList, DataCardHeader, DataCardActions } from "@/components/DataCard";

type Row = {
  user_id: string;
  business_name: string;
  commission_pct: number;
  pickup_line1: string | null;
  pickup_city: string | null;
  pickup_state: string | null;
  pickup_pincode: string | null;
  ekart_pickup_alias: string | null;
  courier_name?: string | null;
  profile: { status: "active" | "suspended" } | null;
};

export function SellersTable({ sellers }: { sellers: Row[] }) {
  const router = useRouter();
  const [suspendTarget, setSuspendTarget] = useState<Row | null>(null);
  const [pickupTarget, setPickupTarget] = useState<Row | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Row | null>(null);
  // Kept after the row disappears, so the admin sees what was actually removed
  // rather than the seller silently vanishing from the table.
  const [deleted, setDeleted] = useState<DeleteSellerSuccess | null>(null);

  async function toggleSuspend(userId: string, suspend: boolean, reason?: string) {
    await fetch(`/api/admin/sellers/${userId}/suspend`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ suspended: suspend, reason: reason ?? "" })
    });
    setSuspendTarget(null);
    router.refresh();
  }

  const statusBadge = (suspended: boolean) => (
    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-pill ${
      suspended ? "bg-danger-50 text-danger-700" : "bg-success-50 text-success-700"
    }`}>
      {suspended ? "Suspended" : "Active"}
    </span>
  );

  // Where couriers collect this seller's parcels. A missing pincode is called
  // out, because no courier can be quoted or booked without one.
  const pickupCell = (s: Row) => (
    <button
      type="button"
      onClick={() => setPickupTarget(s)}
      className="inline-flex items-start gap-1 text-left text-[13px] hover:text-ink-900"
    >
      <MapPin size={14} strokeWidth={1.75} className="text-ink-400 shrink-0 mt-0.5" />
      {s.pickup_pincode ? (
        <span>
          <span className="text-ink-700">{[s.pickup_city, s.pickup_pincode].filter(Boolean).join(" · ")}</span>
          <span className="block text-[11px] text-ink-500">
            {s.ekart_pickup_alias ? `Ekart: ${s.ekart_pickup_alias}` : "Not on Ekart yet"}
          </span>
        </span>
      ) : (
        <span className="font-semibold text-danger-700">No pickup address</span>
      )}
    </button>
  );

  const actionCell = (s: Row, suspended: boolean) => (
    <div className="inline-flex items-center gap-2 justify-end flex-wrap">
      {suspended ? (
        <button
          type="button"
          onClick={() => toggleSuspend(s.user_id, false)}
          className="inline-flex items-center gap-1 h-9 px-3 rounded-md bg-success-500 text-white text-[13px] font-bold hover:bg-success-700"
        >
          <Play size={14} strokeWidth={1.75} /> Unsuspend
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setSuspendTarget(s)}
          className="inline-flex items-center gap-1 h-9 px-3 rounded-md border border-danger-500 text-danger-700 text-[13px] font-bold hover:bg-danger-50"
        >
          <Pause size={14} strokeWidth={1.75} /> Suspend
        </button>
      )}
      {/* Secondary styling on purpose: suspending is the everyday action, and
          this one can't be undone. The dialog refuses any seller with sales. */}
      <button
        type="button"
        onClick={() => setDeleteTarget(s)}
        aria-label={`Delete ${s.business_name}`}
        className="inline-flex items-center gap-1 h-9 px-3 rounded-md border border-ink-200 text-ink-600 text-[13px] font-bold hover:border-danger-500 hover:text-danger-700 hover:bg-danger-50"
      >
        <Trash2 size={14} strokeWidth={1.75} /> Delete
      </button>
    </div>
  );

  return (
    <>
      {deleted && (
        <div className="mb-3 bg-success-50 border border-success-100 rounded-xl px-4 py-3 flex items-start justify-between gap-3">
          <p className="text-[13px] text-ink-800">
            <span className="font-bold">{deleted.business_name}</span> was deleted.{" "}
            {describeDeletion(deleted)}
            {deleted.auth_user_error && (
              <span className="block mt-1 font-semibold text-warning-700">
                The account data is gone, but their login could not be removed ({deleted.auth_user_error}). It
                grants nothing without a profile — retry from Users if you want it cleared.
              </span>
            )}
          </p>
          <button
            type="button"
            onClick={() => setDeleted(null)}
            className="text-[12px] font-bold text-ink-500 hover:text-ink-900 shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Mobile: stacked cards */}
      <DataCardList>
        {sellers.length === 0 && (
          <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-sm text-ink-500">No sellers yet.</div>
        )}
        {sellers.map(s => {
          const suspended = s.profile?.status === "suspended";
          return (
            <DataCard key={`m-${s.user_id}`}>
              <DataCardHeader trailing={statusBadge(suspended)}>
                <div className="font-semibold">{s.business_name}</div>
                <div className="font-mono text-[11px] text-ink-500 break-all">{s.user_id}</div>
              </DataCardHeader>
              <div className="py-1">{pickupCell(s)}</div>
              <DataCardActions>{actionCell(s, suspended)}</DataCardActions>
            </DataCard>
          );
        })}
      </DataCardList>

      {/* Desktop: table */}
      <div className="hidden md:block bg-white border border-ink-200 rounded-xl overflow-x-auto">
      <table className="w-full min-w-[760px] text-sm">
        <thead className="bg-ink-100 text-[12px] uppercase tracking-wider text-ink-600">
          <tr>
            <th className="text-left px-4 py-2.5">Seller</th>
            <th className="text-left px-4 py-2.5">Pickup</th>
            <th className="text-left px-4 py-2.5">Status</th>
            <th className="text-right px-4 py-2.5">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-100">
          {sellers.length === 0 && (
            <tr>
              <td colSpan={4} className="text-center py-6 text-sm text-ink-500">
                No sellers yet.
              </td>
            </tr>
          )}
          {sellers.map(s => {
            const suspended = s.profile?.status === "suspended";
            return (
              <tr key={s.user_id}>
                <td className="px-4 py-3">
                  <div className="font-semibold">{s.business_name}</div>
                  <div className="font-mono text-[12px] text-ink-500">{s.user_id}</div>
                </td>
                <td className="px-4 py-3">{pickupCell(s)}</td>
                <td className="px-4 py-3">{statusBadge(suspended)}</td>
                <td className="px-4 py-3 text-right">{actionCell(s, suspended)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
      <PickupAddressDialog
        open={!!pickupTarget}
        sellerId={pickupTarget?.user_id ?? ""}
        sellerName={pickupTarget?.business_name ?? ""}
        initial={{
          line1: pickupTarget?.pickup_line1 ?? "",
          city: pickupTarget?.pickup_city ?? "",
          state: pickupTarget?.pickup_state ?? "",
          pincode: pickupTarget?.pickup_pincode ?? "",
          pickup_alias: pickupTarget?.ekart_pickup_alias ?? "",
          courier_name: pickupTarget?.courier_name ?? ""
        }}
        onClose={() => setPickupTarget(null)}
        onSaved={() => {
          setPickupTarget(null);
          router.refresh();
        }}
      />
      <SellerDeleteDialog
        open={!!deleteTarget}
        sellerId={deleteTarget?.user_id ?? ""}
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
          if (suspendTarget) await toggleSuspend(suspendTarget.user_id, true, reason);
        }}
      />
    </>
  );
}
