"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, MapPin, Plus, Star, Trash2, Pencil } from "lucide-react";
import { isPickupRefused, usePickupCheck, PickupPincodeVerdict } from "@/components/PickupPincodeCheck";
import { StateFromPincode } from "@/components/StateFromPincode";
import type { Warehouse } from "@/features/shipping/warehouses";

const MAX = 10;

type Draft = { label: string; line1: string; city: string; state: string; pincode: string };
const EMPTY: Draft = { label: "", line1: "", city: "", state: "", pincode: "" };

/**
 * The places a seller ships from (migration 109). The main warehouse is the
 * pickup address — delivery at checkout is quoted from it, and parcels leave
 * from it unless the seller picks another at "Ready to ship". Every warehouse
 * must be in the GSTIN's state (an additional place of business on that
 * registration); the server says so in words if one is not.
 *
 * Replaces the single pickup-address card once warehouses exist. No browser
 * dialogs: removing asks inline.
 */
export function WarehousesCard({ warehouses, suspended }: { warehouses: Warehouse[]; suspended: boolean }) {
  const router = useRouter();
  // "new", a warehouse id, or null.
  const [editing, setEditing] = useState<string | null>(warehouses.length === 0 ? "new" : null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<keyof Draft, string>>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [rowError, setRowError] = useState<Record<string, string>>({});
  const check = usePickupCheck(draft.pincode);

  const main = warehouses.find(w => w.is_default) ?? null;
  const editingRow = editing && editing !== "new" ? warehouses.find(w => w.id === editing) ?? null : null;

  function open(w: Warehouse | null) {
    setDraft(w ? { label: w.label, line1: w.line1, city: w.city, state: w.state, pincode: w.pincode } : { ...EMPTY, label: warehouses.length === 0 ? "Main warehouse" : "" });
    setErrors({});
    setServerError(null);
    setEditing(w ? w.id : "new");
  }

  function set<K extends keyof Draft>(k: K, v: string) {
    setDraft(d => ({ ...d, [k]: v }));
    setErrors(e => ({ ...e, [k]: "" }));
  }

  async function save() {
    const next: Partial<Record<keyof Draft, string>> = {};
    if (!draft.label.trim()) next.label = "Give it a name, like \"Howrah godown\"";
    if (draft.line1.trim().length < 5) next.line1 = "Enter the street address";
    if (!draft.city.trim()) next.city = "Required";
    if (!/^[1-9][0-9]{5}$/.test(draft.pincode)) next.pincode = "Enter a valid 6-digit pincode";
    else if (isPickupRefused(check)) next.pincode = "Ekart does not collect from this pincode — enter the nearest one they do";
    if (Object.keys(next).length) return setErrors(next);

    setBusy("save");
    setServerError(null);
    try {
      const res = await fetch(editingRow ? `/api/seller/warehouses/${editingRow.id}` : "/api/seller/warehouses", {
        method: editingRow ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft)
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; reason?: string; field?: keyof Draft; message?: string };
      if (!res.ok || !data.ok) {
        if (data.reason === "pickup_not_serviceable") setErrors({ pincode: "Ekart does not collect from this pincode — enter the nearest one they do" });
        else if (data.reason === "invalid" && data.field && data.message) setErrors({ [data.field]: data.message });
        else setServerError(data.message ?? "Could not save the warehouse.");
        return;
      }
      setEditing(null);
      router.refresh();
    } catch {
      setServerError("Could not reach the server.");
    } finally {
      setBusy(null);
    }
  }

  async function act(id: string, kind: "main" | "remove") {
    setBusy(id);
    setRowError(e => ({ ...e, [id]: "" }));
    try {
      const res = await fetch(kind === "main" ? `/api/seller/warehouses/${id}/main` : `/api/seller/warehouses/${id}`, {
        method: kind === "main" ? "POST" : "DELETE"
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; reason?: string };
      if (!res.ok || !data.ok) {
        setRowError(e => ({
          ...e,
          [id]: data.reason === "is_main" ? "Make another warehouse main before removing this one." : "Could not do that. Please try again."
        }));
      } else {
        setConfirmRemove(null);
        router.refresh();
      }
    } catch {
      setRowError(e => ({ ...e, [id]: "Could not reach the server." }));
    } finally {
      setBusy(null);
    }
  }

  const form = (
    <div className="mt-3 rounded-lg border border-orange-300 p-4 space-y-3">
      <div className="text-[13px] font-bold text-ink-900">{editingRow ? `Edit ${editingRow.label}` : "Add a warehouse"}</div>
      <Row label="Name" error={errors.label}>
        <input value={draft.label} onChange={e => set("label", e.target.value)} maxLength={40} className={inputCls(!!errors.label)} placeholder="Howrah godown" />
      </Row>
      <Row label="Address" error={errors.line1}>
        <input value={draft.line1} onChange={e => set("line1", e.target.value)} className={inputCls(!!errors.line1)} placeholder="Shop / building, street, area" />
      </Row>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Row label="Pincode" error={errors.pincode}>
          <input value={draft.pincode} onChange={e => set("pincode", e.target.value.replace(/\D/g, ""))} maxLength={6} inputMode="numeric" className={inputCls(!!errors.pincode)} />
        </Row>
        <Row label="City" error={errors.city}>
          <input value={draft.city} onChange={e => set("city", e.target.value)} className={inputCls(!!errors.city)} />
        </Row>
        <Row label="State" error={errors.state}>
          {/* From the pincode, never typed: every warehouse must be in your GSTIN's state. */}
          <StateFromPincode pincode={draft.pincode} value={draft.state} onChange={v => set("state", v)} hasError={!!errors.state} className={inputCls(!!errors.state)} />
        </Row>
      </div>
      {!errors.pincode && <PickupPincodeVerdict state={check} />}
      {serverError && <p className="text-[13px] font-semibold text-danger-700">{serverError}</p>}
      {editingRow?.registered && (
        <p className="text-[12px] text-ink-500">Moving this address re-registers it with Ekart. Parcels already booked still leave from the old one.</p>
      )}
      <p className="text-[12px] text-ink-500">
        A warehouse must be listed on your GST registration as a place of business, and be in the same state as your GSTIN.
      </p>
      <div className="flex items-center gap-2">
        <button type="button" onClick={save} disabled={busy === "save"} className="h-10 px-4 inline-flex items-center gap-2 rounded-md bg-orange-500 text-sm font-bold text-white hover:bg-orange-600 disabled:opacity-50">
          {busy === "save" && <Loader2 size={15} className="animate-spin" />}
          {editingRow ? "Save changes" : "Add warehouse"}
        </button>
        {(warehouses.length > 0 || editingRow) && (
          <button type="button" onClick={() => setEditing(null)} disabled={busy === "save"} className="h-10 px-4 rounded-md border border-ink-300 text-sm font-bold text-ink-700 hover:bg-ink-100 disabled:opacity-50">
            Cancel
          </button>
        )}
      </div>
    </div>
  );

  return (
    <section className="bg-white border border-ink-200 rounded-xl p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display font-extrabold text-base flex items-center gap-2">
            <MapPin size={17} strokeWidth={1.75} className="text-ink-500" />
            Warehouses
          </h2>
          <p className="text-[13px] text-ink-600 mt-1 max-w-prose">
            Where the courier collects your parcels. Delivery charges at checkout are worked out from your main
            warehouse; when you press &ldquo;Ready to ship&rdquo; you can choose any of them.
          </p>
        </div>
        {!editing && !suspended && warehouses.length < MAX && (
          <button type="button" onClick={() => open(null)} className="h-9 px-3 inline-flex items-center gap-1.5 rounded-md border border-ink-300 text-[13px] font-bold text-ink-700 hover:bg-ink-100">
            <Plus size={14} strokeWidth={2} /> Add warehouse
          </button>
        )}
      </div>

      {warehouses.length === 0 && editing !== "new" && (
        <p className="mt-4 text-sm text-warning-700 font-semibold">No pickup address yet. Add one before you list a product.</p>
      )}

      <ul className="mt-4 divide-y divide-ink-100">
        {warehouses.map(w =>
          editing === w.id ? (
            <li key={w.id} className="py-2">{form}</li>
          ) : (
            <li key={w.id} className={`py-3 ${busy === w.id ? "opacity-60" : ""}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-ink-900">{w.label}</span>
                    {w.is_default && (
                      <span className="inline-flex h-5 px-2 items-center rounded-pill bg-success-50 text-success-700 text-[10px] font-extrabold uppercase tracking-wider">Main</span>
                    )}
                  </div>
                  <p className="text-[13px] text-ink-700 mt-0.5">{[w.line1, w.city, `${w.state} ${w.pincode}`].join(", ")}</p>
                  <p className="text-[12px] text-ink-500 mt-0.5">
                    {w.registered ? "Registered with Ekart." : "Registered with Ekart automatically before the first parcel from here."}
                  </p>
                </div>
                {!suspended && !editing && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button type="button" onClick={() => open(w)} disabled={!!busy} className="h-8 px-2.5 inline-flex items-center gap-1 rounded-md border border-ink-300 text-[12px] font-bold hover:bg-ink-100 disabled:opacity-50">
                      <Pencil size={12} strokeWidth={2} /> Edit
                    </button>
                    {!w.is_default && (
                      <button type="button" onClick={() => act(w.id, "main")} disabled={!!busy} className="h-8 px-2.5 inline-flex items-center gap-1 rounded-md border border-ink-300 text-[12px] font-bold hover:bg-ink-100 disabled:opacity-50">
                        <Star size={12} strokeWidth={2} /> Make main
                      </button>
                    )}
                    {!w.is_default &&
                      (confirmRemove === w.id ? (
                        <>
                          <button type="button" onClick={() => act(w.id, "remove")} disabled={!!busy} className="h-8 px-2.5 rounded-md bg-danger-50 text-danger-700 text-[12px] font-bold hover:bg-danger-100 disabled:opacity-50">
                            Remove {w.label}
                          </button>
                          <button type="button" onClick={() => setConfirmRemove(null)} className="text-[12px] text-ink-500 hover:underline">Keep</button>
                        </>
                      ) : (
                        <button type="button" onClick={() => setConfirmRemove(w.id)} disabled={!!busy} aria-label={`Remove ${w.label}`} className="h-8 w-8 inline-flex items-center justify-center rounded-md text-ink-400 hover:text-danger-700 disabled:opacity-50">
                          <Trash2 size={14} strokeWidth={2} />
                        </button>
                      ))}
                  </div>
                )}
              </div>
              {rowError[w.id] && <p className="text-[12px] font-semibold text-danger-700 mt-1">{rowError[w.id]}</p>}
            </li>
          )
        )}
      </ul>
      {editing === "new" && form}
      {main === null && warehouses.length > 0 && (
        <p className="mt-2 text-[12px] text-warning-700 font-semibold">No warehouse is marked main. Make one main.</p>
      )}
    </section>
  );
}

function inputCls(bad: boolean) {
  return `w-full h-10 px-3 rounded-md border bg-white text-sm ${bad ? "border-danger-500" : "border-ink-300"}`;
}

function Row({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-[12px] font-bold text-ink-600 mb-1">{label}</span>
      {children}
      {error && <span className="block text-[12px] font-semibold text-danger-700 mt-1">{error}</span>}
    </label>
  );
}
