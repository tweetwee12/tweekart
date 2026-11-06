"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, MapPin } from "lucide-react";
import { isPickupRefused, usePickupCheck, PickupPincodeVerdict } from "@/components/PickupPincodeCheck";
import { StateFromPincode } from "@/components/StateFromPincode";

export type SellerPickup = {
  line1: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  /** Set once Ekart holds this address; cleared whenever the address moves. */
  registered: boolean;
};

/**
 * Where the courier collects this seller's parcels.
 *
 * Editable by the seller, which is newer than it looks: the address used to be
 * admin-only. It had to open up once an un-collectible pincode could block a
 * listing, because "give the nearest pincode Ekart collects from" is not
 * something a seller can act on through a support mailbox.
 */
export function PickupAddressCard({ pickup, suspended }: { pickup: SellerPickup; suspended: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({
    line1: pickup.line1 ?? "",
    city: pickup.city ?? "",
    state: pickup.state ?? "",
    pincode: pickup.pincode ?? ""
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const check = usePickupCheck(draft.pincode);

  const current = [pickup.line1, pickup.city, [pickup.state, pickup.pincode].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(", ");

  async function save() {
    const next: Record<string, string> = {};
    if (draft.line1.trim().length < 5) next.line1 = "Enter the street address";
    if (!draft.city.trim()) next.city = "Required";
    if (!draft.state.trim()) next.state = "Choose your state";
    if (!/^[1-9][0-9]{5}$/.test(draft.pincode)) next.pincode = "Enter a valid 6-digit pincode";
    else if (isPickupRefused(check)) {
      next.pincode = "Ekart does not collect from this pincode — enter the nearest one they do";
    }
    if (Object.keys(next).length > 0) {
      setErrors(next);
      return;
    }

    setSaving(true);
    setServerError(null);
    try {
      const res = await fetch("/api/seller/pickup", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft)
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        reason?: string;
        field?: string;
        message?: string;
      };
      if (!res.ok || !data.ok) {
        if (data.reason === "pickup_not_serviceable") {
          setErrors({ pincode: "Ekart does not collect from this pincode — enter the nearest one they do" });
        } else if (data.reason === "invalid" && data.field && data.message) {
          setErrors({ [data.field]: data.message });
        } else {
          setServerError(data.message ?? "Could not save that address.");
        }
        return;
      }
      setEditing(false);
      router.refresh();
    } catch {
      setServerError("Could not reach the server.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="bg-white border border-ink-200 rounded-xl p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display font-extrabold text-base flex items-center gap-2">
            <MapPin size={17} strokeWidth={1.75} className="text-ink-500" />
            Pickup address
          </h2>
          <p className="text-[13px] text-ink-600 mt-1 max-w-prose">
            Where the courier collects your parcels. It must be a pincode Ekart picks up from, which is not always
            the same as one they deliver to.
          </p>
        </div>
        {!editing && !suspended && (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="h-9 px-3 rounded-md border border-ink-300 text-[13px] font-bold text-ink-700 hover:bg-ink-100"
          >
            {current ? "Change" : "Add address"}
          </button>
        )}
      </div>

      {!editing ? (
        <div className="mt-4">
          {current ? (
            <>
              <p className="text-sm font-semibold">{current}</p>
              <p className="text-[12px] text-ink-500 mt-1">
                {pickup.registered
                  ? "Registered with Ekart."
                  : "Not registered with Ekart yet — it is filed automatically before your first parcel."}
              </p>
            </>
          ) : (
            <p className="text-sm text-warning-700 font-semibold">
              No pickup address yet. Add one before you list a product.
            </p>
          )}
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          <Row label="Address" error={errors.line1}>
            <input
              value={draft.line1}
              onChange={e => {
                setDraft(d => ({ ...d, line1: e.target.value }));
                setErrors(er => ({ ...er, line1: "" }));
              }}
              className={inputCls(!!errors.line1)}
              placeholder="Shop / building, street, area"
            />
          </Row>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Row label="Pincode" error={errors.pincode}>
              <input
                value={draft.pincode}
                onChange={e => {
                  setDraft(d => ({ ...d, pincode: e.target.value.replace(/\D/g, "") }));
                  setErrors(er => ({ ...er, pincode: "" }));
                }}
                maxLength={6}
                inputMode="numeric"
                className={inputCls(!!errors.pincode)}
              />
            </Row>
            <Row label="City" error={errors.city}>
              <input
                value={draft.city}
                onChange={e => {
                  setDraft(d => ({ ...d, city: e.target.value }));
                  setErrors(er => ({ ...er, city: "" }));
                }}
                className={inputCls(!!errors.city)}
              />
            </Row>
            <Row label="State" error={errors.state}>
              {/* From the pincode, never typed: a seller without a GSTIN sells
                  only inside this state, so it has to be the real one. */}
              <StateFromPincode
                pincode={draft.pincode}
                value={draft.state}
                onChange={v => {
                  setDraft(d => ({ ...d, state: v }));
                  setErrors(er => ({ ...er, state: "" }));
                }}
                hasError={!!errors.state}
                className={inputCls(!!errors.state)}
              />
            </Row>
          </div>

          {!errors.pincode && <PickupPincodeVerdict state={check} />}
          {serverError && <p className="text-[13px] font-semibold text-danger-700">{serverError}</p>}

          {/* Moving the address drops the Ekart registration, so say so — the
              seller should know why the badge above changes after saving. */}
          {pickup.registered && (
            <p className="text-[12px] text-ink-500">
              Changing this re-registers the address with Ekart. Parcels already booked still leave from the old one.
            </p>
          )}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={save}
              disabled={saving}
              className="h-10 px-4 inline-flex items-center gap-2 rounded-md bg-orange-500 text-sm font-bold text-white hover:bg-orange-600 disabled:opacity-50"
            >
              {saving && <Loader2 size={15} className="animate-spin" />}
              Save address
            </button>
            <button
              type="button"
              onClick={() => {
                setEditing(false);
                setErrors({});
                setServerError(null);
                setDraft({
                  line1: pickup.line1 ?? "",
                  city: pickup.city ?? "",
                  state: pickup.state ?? "",
                  pincode: pickup.pincode ?? ""
                });
              }}
              disabled={saving}
              className="h-10 px-4 rounded-md border border-ink-300 text-sm font-bold text-ink-700 hover:bg-ink-100 disabled:opacity-50"
            >
              Cancel
            </button>
          </div>
        </div>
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
