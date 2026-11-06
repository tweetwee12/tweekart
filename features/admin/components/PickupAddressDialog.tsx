"use client";
import { useEffect, useState } from "react";
import { StateFromPincode } from "@/components/StateFromPincode";

export type PickupFields = {
  line1: string;
  city: string;
  state: string;
  pincode: string;
  pickup_alias: string;
  /** English name for the Ekart alias (089); blank = the business name. */
  courier_name: string;
};

type FieldKey = keyof PickupFields;

/**
 * Admin edit of a seller's pickup address (sellers.pickup_*, migration 064).
 *
 * Saving a different address unlinks the Ekart pickup alias, so the seller's
 * next booking registers the new address with Ekart. The optional
 * alias links a pickup address already registered in the Ekart portal instead.
 */
export function PickupAddressDialog({
  open,
  sellerId,
  sellerName,
  initial,
  onClose,
  onSaved
}: {
  open: boolean;
  sellerId: string;
  sellerName: string;
  initial: PickupFields;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState<PickupFields>(initial);
  const [errors, setErrors] = useState<Partial<Record<FieldKey, string>>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // The Ekart alias is sent only once the admin edits it. Left alone, the
  // server decides: a changed address drops the old link so couriers are not
  // sent to the old address.
  const [nameTouched, setNameTouched] = useState(false);

  useEffect(() => {
    if (open) {
      setDraft(initial);
      setErrors({});
      setServerError(null);
      setNameTouched(false);
    }
    // Reset only when the dialog opens; `initial` is rebuilt on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  function set(k: FieldKey, v: string) {
    setDraft(d => ({ ...d, [k]: v }));
    setErrors(e => ({ ...e, [k]: undefined }));
    if (k === "pickup_alias") setNameTouched(true);
  }

  // Same rule as the server: the state follows the pincode, so correcting it
  // alone is not a move and keeps the Ekart alias.
  const addressChanged =
    draft.line1.trim() !== initial.line1 ||
    draft.city.trim() !== initial.city ||
    draft.pincode.trim() !== initial.pincode;

  async function save() {
    setPending(true);
    setServerError(null);
    const res = await fetch(`/api/admin/sellers/${sellerId}/pickup`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        line1: draft.line1,
        city: draft.city,
        state: draft.state,
        pincode: draft.pincode,
        ...(nameTouched ? { pickup_alias: draft.pickup_alias } : {}),
        ...(draft.courier_name.trim() !== initial.courier_name ? { courier_name: draft.courier_name } : {})
      })
    });
    const data = await res.json().catch(() => ({ ok: false }));
    setPending(false);
    if (!data.ok) {
      if (data.field) setErrors({ [data.field as FieldKey]: data.message });
      else setServerError(data.message ?? "Couldn't save the pickup address.");
      return;
    }
    onSaved();
  }

  return (
    <div className="fixed inset-0 z-[110] bg-[rgba(14,33,49,0.55)] flex items-center justify-center px-4" role="dialog" aria-modal>
      <div className="bg-white rounded-xl shadow-pop max-w-md w-full p-5 max-h-[90vh] overflow-y-auto">
        <h3 className="font-display font-extrabold text-lg">Pickup address</h3>
        <p className="text-sm text-ink-600 mt-1">Where couriers collect {sellerName}&apos;s parcels.</p>

        <div className="grid grid-cols-2 gap-3 mt-4">
          <Field label="Street address" error={errors.line1} span={2}>
            <input value={draft.line1} onChange={e => set("line1", e.target.value)} className={input(!!errors.line1)} />
          </Field>
          <Field label="City" error={errors.city}>
            <input value={draft.city} onChange={e => set("city", e.target.value)} className={input(!!errors.city)} />
          </Field>
          <Field label="State" error={errors.state}>
            <StateFromPincode
              pincode={draft.pincode}
              value={draft.state}
              onChange={v => set("state", v)}
              hasError={!!errors.state}
              className={input(!!errors.state)}
            />
          </Field>
          <Field label="Pincode" error={errors.pincode}>
            <input
              value={draft.pincode}
              onChange={e => set("pincode", e.target.value.replace(/\D/g, ""))}
              maxLength={6}
              inputMode="numeric"
              className={input(!!errors.pincode)}
            />
          </Field>
          <Field label="Name on Ekart, in English (optional)" error={errors.courier_name} span={2}>
            <input
              value={draft.courier_name}
              onChange={e => set("courier_name", e.target.value)}
              placeholder="Blank = the business name"
              maxLength={60}
              className={input(!!errors.courier_name)}
            />
          </Field>
          <Field label="Ekart pickup alias (optional)" error={errors.pickup_alias}>
            <input
              value={draft.pickup_alias}
              onChange={e => set("pickup_alias", e.target.value)}
              className={input(!!errors.pickup_alias)}
            />
          </Field>
        </div>

        <p className="text-[12px] text-ink-500 mt-3 leading-snug">
          {addressChanged && !nameTouched
            ? "The new address is registered with Ekart on this seller's next booking. Pickups already booked keep the old address."
            : "Leave the Ekart alias as it is to have it handled automatically, or enter the alias of a pickup address already registered in the Ekart portal."}{" "}
          The English name is used the next time this address is registered with Ekart; clear the alias to register it now.
        </p>
        {serverError && <p className="text-danger-700 text-xs mt-2 font-semibold">{serverError}</p>}

        <div className="flex justify-end gap-2 mt-4">
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            className="h-10 px-4 rounded-md border border-ink-300 text-sm font-semibold hover:bg-ink-100"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={save}
            disabled={pending}
            className="h-10 px-4 rounded-md bg-orange-500 text-white text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed hover:bg-orange-600"
          >
            {pending ? "Saving…" : "Save pickup address"}
          </button>
        </div>
      </div>
    </div>
  );
}

function Field({
  label,
  error,
  span = 1,
  children
}: {
  label: string;
  error?: string;
  span?: 1 | 2;
  children: React.ReactNode;
}) {
  return (
    <div className={span === 2 ? "col-span-2" : undefined}>
      <label className="text-[11px] font-bold text-ink-600 uppercase tracking-wider">{label}</label>
      <div className="mt-1">{children}</div>
      {error && <p className="text-danger-700 text-xs mt-1 font-semibold">{error}</p>}
    </div>
  );
}

function input(hasError: boolean) {
  return `w-full h-10 px-3 rounded-md border text-sm font-ui outline-none focus:border-orange-500 ${
    hasError ? "border-danger-500" : "border-ink-200"
  }`;
}
