"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Pencil, PhoneCall, Save, X } from "lucide-react";
import { checkAlternatePhone } from "@/lib/phone";

/**
 * The seller's alternate mobile (migration 090). Required before any parcel
 * can be booked with Ekart, so while it is missing the card says so loudly and
 * opens straight into the form. Saves directly — no admin review.
 */
export function AlternatePhoneCard({
  alternatePhone,
  contactPhone
}: {
  alternatePhone: string | null;
  contactPhone: string | null;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [editing, setEditing] = useState(!alternatePhone);
  const [value, setValue] = useState(alternatePhone ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    setError(null);
    const v = checkAlternatePhone(value, contactPhone);
    if (!v.ok) {
      setError(v.error);
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/seller/alternate-phone", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ alternate_phone: v.value })
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) {
        setError(out.error ?? "Couldn't save the number. Try again.");
        return;
      }
      setEditing(false);
      startTransition(() => router.refresh());
    } finally {
      setSaving(false);
    }
  }

  const missing = !alternatePhone;

  return (
    <section
      className={`rounded-xl p-5 border ${missing ? "bg-warning-50 border-warning-500" : "bg-white border-ink-200"}`}
      aria-labelledby="alt-phone-heading"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="alt-phone-heading" className="font-display font-extrabold text-base flex items-center gap-2">
            <PhoneCall size={16} strokeWidth={1.75} className={missing ? "text-warning-700" : "text-orange-600"} />
            Alternate phone
          </h2>
          <p className="text-[13px] text-ink-600 mt-1">
            {missing
              ? "Required. You can't ship orders until you add a second mobile number, different from your contact phone."
              : "Your second mobile number, for the courier and our support team."}
          </p>
        </div>
        {!editing && (
          <button
            type="button"
            onClick={() => { setEditing(true); setValue(alternatePhone ?? ""); }}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded border border-ink-200 text-ink-700 text-[13px] font-bold hover:bg-ink-100 shrink-0"
          >
            <Pencil size={13} strokeWidth={2} /> Change
          </button>
        )}
      </div>

      {editing ? (
        <div className="mt-4">
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              value={value}
              onChange={e => { setValue(e.target.value); setError(null); }}
              inputMode="tel"
              placeholder="10-digit mobile number"
              aria-label="Alternate phone"
              className={`w-full sm:max-w-xs h-10 px-3 rounded-md border text-sm outline-none bg-white focus:border-orange-500 ${error ? "border-danger-500" : "border-ink-200"}`}
            />
            <div className="flex gap-2">
              {!missing && (
                <button
                  type="button"
                  onClick={() => { setEditing(false); setError(null); }}
                  className="inline-flex items-center gap-1.5 h-10 px-4 rounded border border-ink-200 text-ink-700 text-[13px] font-bold hover:bg-ink-100"
                >
                  <X size={14} strokeWidth={2} /> Cancel
                </button>
              )}
              <button
                type="button"
                disabled={saving}
                onClick={save}
                className="inline-flex items-center gap-1.5 h-10 px-5 rounded-md bg-orange-500 text-white text-[13px] font-bold shadow-orange hover:bg-orange-600 disabled:opacity-50"
              >
                {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} strokeWidth={2} />}
                Save
              </button>
            </div>
          </div>
          {error && <p className="text-[12px] text-danger-700 font-semibold mt-1.5">{error}</p>}
        </div>
      ) : (
        <p className="mt-3 text-sm font-semibold" style={{ fontVariantNumeric: "tabular-nums" }}>{alternatePhone}</p>
      )}
    </section>
  );
}
