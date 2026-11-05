"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FileBadge, Loader2, Pencil, Save, X } from "lucide-react";
import { ENROLMENT_HOW_TO, isValidEnrolmentId, normalizeEnrolmentId } from "@/lib/gst/enrolment";

/**
 * The GST enrolment number of a seller with no GSTIN (migration 102). Shown on
 * the account page only to sellers without a GSTIN. While it is missing the
 * card says so loudly and opens straight into the form, like the alternate
 * phone card. Saves directly — no admin review.
 */
export function GstEnrolmentCard({ enrolmentId, state }: { enrolmentId: string | null; state: string | null }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [editing, setEditing] = useState(!enrolmentId);
  const [value, setValue] = useState(enrolmentId ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    setError(null);
    const v = normalizeEnrolmentId(value);
    if (!isValidEnrolmentId(v)) {
      setError("Enter the enrolment number exactly as the GST portal shows it (letters and digits).");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/seller/gst/enrolment", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ enrolment_id: v })
      });
      const out = (await res.json().catch(() => ({}))) as { ok?: boolean; reason?: string };
      if (!res.ok || !out.ok) {
        setError(
          out.reason === "has_gstin"
            ? "Your account has a GSTIN, so an enrolment number isn't needed."
            : "Couldn't save it. Try again."
        );
        return;
      }
      setEditing(false);
      startTransition(() => router.refresh());
    } finally {
      setSaving(false);
    }
  }

  const missing = !enrolmentId;
  const where = state ? `within ${state}` : "within your own state";

  return (
    <section
      className={`rounded-xl p-5 border ${missing ? "bg-warning-50 border-warning-500" : "bg-white border-ink-200"}`}
      aria-labelledby="gst-enrolment-heading"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="gst-enrolment-heading" className="font-display font-extrabold text-base flex items-center gap-2">
            <FileBadge size={16} strokeWidth={1.75} className={missing ? "text-warning-700" : "text-orange-600"} />
            GST enrolment number
          </h2>
          <p className="text-[13px] text-ink-600 mt-1">
            {missing
              ? `You don't have a GSTIN, so GST law needs your enrolment number from the GST portal before you sell online. Without a GSTIN you can sell only ${where}.`
              : `You sell without a GSTIN, so your products are delivered only ${where}. Register for GST to sell across India.`}
          </p>
        </div>
        {!editing && (
          <button
            type="button"
            onClick={() => { setEditing(true); setValue(enrolmentId ?? ""); }}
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
              onChange={e => { setValue(normalizeEnrolmentId(e.target.value)); setError(null); }}
              autoCapitalize="characters"
              placeholder="Enrolment number"
              aria-label="GST enrolment number"
              className={`w-full sm:max-w-xs h-10 px-3 rounded-md border text-sm font-mono outline-none bg-white focus:border-orange-500 ${error ? "border-danger-500" : "border-ink-200"}`}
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
          {error ? (
            <p className="text-[12px] text-danger-700 font-semibold mt-1.5">{error}</p>
          ) : (
            <p className="text-[12px] text-ink-500 mt-1.5">{ENROLMENT_HOW_TO}</p>
          )}
        </div>
      ) : (
        <p className="mt-3 text-sm font-semibold font-mono">{enrolmentId}</p>
      )}
    </section>
  );
}
