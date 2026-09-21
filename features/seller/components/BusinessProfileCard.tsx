"use client";
import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BadgeCheck, Clock, Loader2, Pencil, Save, ShieldAlert, X } from "lucide-react";
import type { SellerProfile, SellerProfileChangeRequest } from "../profile";

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const PHONE_RE = /^[6-9]\d{9}$/;

// Server reasons → what the seller should actually do about it.
const REASON_COPY: Record<string, string> = {
  name_required: "Enter your business name.",
  name_too_long: "That business name is too long.",
  invalid_phone: "Enter a 10-digit Indian mobile number.",
  invalid_pan: "Enter a valid PAN, e.g. ABCDE1234F.",
  invalid_gst: "Enter a valid 15-character GSTIN.",
  gst_locked:
    "Your GSTIN is verified with the GST department and can't be changed here. Contact support if your registration has genuinely changed.",
  gst_locked_removal:
    "Your GSTIN is verified with the GST department and can't be removed. Contact support if your registration has been cancelled.",
  pan_gst_mismatch: "The PAN inside this GSTIN doesn't match the PAN you entered.",
  no_changes: "Nothing has changed yet.",
  already_pending: "You already have a change awaiting verification.",
  suspended: "Your account is suspended, so these details are locked.",
  not_a_seller: "We couldn't find your seller record."
};

/**
 * The seller's business identity, editable but not self-applying.
 *
 * These four fields decide which entity gets invoiced, paid and taxed, so an
 * edit is a request an admin verifies — never a direct write. The card
 * therefore always answers two questions at once: what is live and verified
 * now, and what (if anything) is waiting on review.
 */
export function BusinessProfileCard({
  profile,
  suspended,
  gstVerified
}: {
  profile: SellerProfile;
  suspended: boolean;
  /**
   * The GSTIN this account proved with the GST department, if any. It is the
   * one field on this card that is not editable: see the lock in
   * submitSellerProfileChange. Rendering it as locked rather than letting the
   * edit bounce back keeps the refusal from looking like a bug.
   */
  gstVerified: string | null;
}) {
  const router = useRouter();
  const { current, pending, lastDecided } = profile;

  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const [name, setName] = useState(current.business_name);
  const [phone, setPhone] = useState(current.contact_phone ?? "");
  const [gst, setGst] = useState(current.gst_number ?? "");
  const [pan, setPan] = useState(current.pan_number ?? "");

  const phoneError = phone && !PHONE_RE.test(phone) ? "10 digits, starting 6–9" : null;
  const panError = pan && !PAN_RE.test(pan) ? "Format: ABCDE1234F" : null;
  const gstError = gst && !GSTIN_RE.test(gst) ? "15 characters, e.g. 27ABCDE1234F1Z5" : null;
  // Caught client-side too, because it is the mistake sellers actually make and
  // a round trip to hear about it is a poor way to find out.
  const mismatch = !gstError && gst.length === 15 && PAN_RE.test(pan) && gst.slice(2, 12) !== pan;

  const dirty =
    name.trim() !== current.business_name ||
    phone !== (current.contact_phone ?? "") ||
    gst !== (current.gst_number ?? "") ||
    pan !== (current.pan_number ?? "");

  const canSubmit =
    !saving && dirty && name.trim().length > 0 && PHONE_RE.test(phone) && PAN_RE.test(pan) && !gstError && !mismatch;

  function reset() {
    setName(current.business_name);
    setPhone(current.contact_phone ?? "");
    setGst(current.gst_number ?? "");
    setPan(current.pan_number ?? "");
    setError(null);
    setEditing(false);
  }

  async function submit() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/seller/profile", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          business_name: name.trim(),
          contact_phone: phone,
          gst_number: gst.trim() || null,
          pan_number: pan.trim()
        })
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) {
        setError(REASON_COPY[out.reason] ?? "Couldn't send that for verification. Try again.");
        return;
      }
      setEditing(false);
      startTransition(() => router.refresh());
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="bg-white border border-ink-200 rounded-xl p-5">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display font-extrabold text-base flex items-center gap-2">
          <BadgeCheck size={18} strokeWidth={1.75} className="text-orange-600" />
          Business profile
        </h2>
        {!editing && !pending && !suspended && (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded border border-ink-200 text-ink-700 text-[12px] font-bold hover:bg-ink-100"
          >
            <Pencil size={14} strokeWidth={2} />
            Edit details
          </button>
        )}
      </header>

      {editing ? (
        <>
          <p className="text-[12px] text-ink-600 mt-3">
            Changes are checked by our team before they go live. Your current details stay in use until then.
          </p>

          <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-3">
            <Field
              label="Business name"
              render={p => (
                <input {...p} value={name} onChange={e => setName(e.target.value)} className={input(false)} maxLength={120} />
              )}
            />
            <Field
              label="Contact phone"
              error={phoneError}
              render={p => (
                <input
                  {...p}
                  value={phone}
                  onChange={e => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
                  className={input(!!phoneError)}
                  inputMode="numeric"
                  placeholder="9876543210"
                />
              )}
            />
            <Field
              label="PAN"
              error={panError}
              render={p => (
                <input
                  {...p}
                  value={pan}
                  onChange={e => setPan(e.target.value.toUpperCase().slice(0, 10))}
                  className={`${input(!!panError)} font-mono`}
                  placeholder="ABCDE1234F"
                />
              )}
            />
            <Field
              label={gstVerified ? "GSTIN (verified)" : "GSTIN (optional)"}
              error={gstError ?? (mismatch ? "PAN inside this GSTIN doesn't match the PAN above" : null)}
              render={p => (
                <input
                  {...p}
                  value={gst}
                  onChange={e => setGst(e.target.value.toUpperCase().slice(0, 15))}
                  // Locked once proved. The seller can still read it and copy
                  // it; they just cannot queue a change an admin might approve.
                  readOnly={!!gstVerified}
                  className={`${input(!!gstError || mismatch)} font-mono ${gstVerified ? "bg-ink-100 text-ink-700" : ""}`}
                  placeholder="27ABCDE1234F1Z5"
                />
              )}
            />
            {gstVerified && (
              <p className="text-[12px] text-ink-500 md:col-span-2 -mt-1">
                Verified with the GST department, so it is fixed to this account. Contact support if your registration
                has changed.
              </p>
            )}
          </div>

          {error && <p className="text-[13px] text-danger-700 font-semibold mt-3">{error}</p>}

          <div className="flex items-center justify-end gap-2 mt-4">
            <button
              type="button"
              onClick={reset}
              className="inline-flex items-center gap-1.5 h-10 px-4 rounded border border-ink-200 text-ink-700 text-[13px] font-bold hover:bg-ink-100"
            >
              <X size={14} strokeWidth={2} /> Cancel
            </button>
            <button
              type="button"
              disabled={!canSubmit}
              onClick={submit}
              className="inline-flex items-center gap-1.5 h-10 px-5 rounded-md bg-orange-500 text-white text-[13px] font-bold shadow-orange hover:bg-orange-600 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} strokeWidth={2} />}
              Send for verification
            </button>
          </div>
        </>
      ) : (
        <>
          <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
            <dt className="text-ink-500">Business name</dt>
            <dd className="font-semibold">{current.business_name || "—"}</dd>
            <dt className="text-ink-500">Contact phone</dt>
            <dd style={{ fontVariantNumeric: "tabular-nums" }}>{current.contact_phone ?? "—"}</dd>
            <dt className="text-ink-500">GSTIN</dt>
            <dd className="font-mono flex items-center gap-1.5">
              {current.gst_number ?? "Unregistered"}
              {gstVerified && current.gst_number === gstVerified && (
                <span
                  className="inline-flex items-center gap-1 px-1.5 rounded-sm bg-success-50 text-success-700 text-[11px] font-bold font-ui"
                  title="Confirmed with the GST department"
                >
                  <BadgeCheck size={12} strokeWidth={2.5} /> Verified
                </span>
              )}
            </dd>
            <dt className="text-ink-500">PAN</dt>
            <dd className="font-mono">{current.pan_number ?? "—"}</dd>
          </dl>

          {pending && <PendingNotice request={pending} current={current} />}

          {!pending && lastDecided?.status === "rejected" && (
            <div className="mt-4 rounded-md border border-danger-100 bg-danger-50 px-3 py-2.5">
              <div className="text-[13px] font-bold text-danger-700 flex items-center gap-1.5">
                <ShieldAlert size={14} strokeWidth={2} />
                Your last change was not approved
              </div>
              {lastDecided.rejection_reason && (
                <p className="text-[12px] text-danger-700 mt-1">{lastDecided.rejection_reason}</p>
              )}
              <p className="text-[12px] text-ink-600 mt-1">Correct the details and send them again.</p>
            </div>
          )}

          {suspended && (
            <p className="text-[12px] text-ink-500 mt-4">
              These details are locked while your account is suspended.
            </p>
          )}
        </>
      )}
    </section>
  );
}

/** What is queued, shown as current → proposed so the seller can check it. */
function PendingNotice({ request, current }: { request: SellerProfileChangeRequest; current: SellerProfile["current"] }) {
  const rows: Array<[string, string, string]> = [
    ["Business name", current.business_name || "—", request.business_name],
    ["Contact phone", current.contact_phone ?? "—", request.contact_phone],
    ["GSTIN", current.gst_number ?? "Unregistered", request.gst_number ?? "Unregistered"],
    ["PAN", current.pan_number ?? "—", request.pan_number]
  ].filter(([, from, to]) => from !== to) as Array<[string, string, string]>;

  return (
    <div className="mt-4 rounded-md border border-warning-500/30 bg-warning-50 px-3 py-2.5">
      <div className="text-[13px] font-bold text-warning-700 flex items-center gap-1.5">
        <Clock size={14} strokeWidth={2} />
        Awaiting verification
      </div>
      <p className="text-[12px] text-warning-700 mt-0.5">
        Sent {new Date(request.created_at).toLocaleDateString("en-IN")}. Our team is checking these changes; your
        current details stay in use until they are approved.
      </p>
      <ul className="mt-2 space-y-0.5">
        {rows.map(([label, from, to]) => (
          <li key={label} className="text-[12px] text-ink-700">
            <span className="text-ink-500">{label}:</span> <span className="line-through text-ink-500">{from}</span>{" "}
            &rarr; <span className="font-semibold">{to}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * A labelled field whose error is announced but does NOT become part of the
 * input's accessible name.
 *
 * Wrapping the error inside the <label> — as the older cards here do — makes an
 * invalid PAN field announce itself as "PAN Format: ABCDE1234F", so the field's
 * name changes as you type. `aria-describedby` keeps the name stable at "PAN"
 * and still reads the error out after it.
 */
function Field({
  label,
  error,
  render
}: {
  label: string;
  error?: string | null;
  render: (props: { id: string; "aria-describedby"?: string; "aria-invalid"?: boolean }) => React.ReactNode;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <div className="block">
      <label htmlFor={id} className="block text-[11px] font-bold uppercase tracking-wider text-ink-600 mb-1">
        {label}
      </label>
      {render({
        id,
        "aria-describedby": error ? errorId : undefined,
        "aria-invalid": error ? true : undefined
      })}
      {error && (
        <p id={errorId} className="text-[11px] text-danger-700 mt-1">
          {error}
        </p>
      )}
    </div>
  );
}

function input(hasError: boolean) {
  return `w-full h-10 px-3 rounded-md border text-sm font-ui outline-none focus:border-orange-500 ${
    hasError ? "border-danger-500" : "border-ink-200"
  }`;
}
