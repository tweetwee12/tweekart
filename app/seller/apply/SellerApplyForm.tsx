"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

export function SellerApplyForm() {
  const router = useRouter();
  const [draft, setDraft] = useState({
    business_name: "",
    contact_phone: "",
    contact_email: "",
    gst_number: "",
    line1: "",
    city: "",
    state: "",
    pincode: "",
    reason: "",
    referral_code: ""
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  // Pre-fill the agent referral code from the share-link param (?ref=CODE) or the
  // value login stashed when the seller arrived via that link. The seller can
  // still edit or clear it. Manual entry remains the fallback when no code rode in.
  useEffect(() => {
    try {
      const fromUrl = new URL(window.location.href).searchParams.get("ref");
      const code = (fromUrl ?? window.localStorage.getItem("tk_ref") ?? "").trim().toUpperCase();
      if (code) setDraft(d => (d.referral_code ? d : { ...d, referral_code: code }));
    } catch {
      // ignore — no pre-fill, seller can type the code manually
    }
  }, []);

  function set<K extends keyof typeof draft>(k: K, v: (typeof draft)[K]) {
    setDraft(d => ({ ...d, [k]: v }));
    setErrors(e => ({ ...e, [k]: "" }));
  }

  async function submit() {
    const next: Record<string, string> = {};
    if (!draft.business_name.trim()) next.business_name = "Required";
    if (!draft.contact_phone.trim()) next.contact_phone = "Required";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.contact_email.trim())) next.contact_email = "Enter a valid email";
    if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(draft.gst_number.trim().toUpperCase())) {
      next.gst_number = "Enter a valid 15-character GSTIN";
    }
    if (!draft.line1.trim()) next.line1 = "Required";
    if (!draft.city.trim()) next.city = "Required";
    if (!draft.state.trim()) next.state = "Required";
    if (!/^\d{6}$/.test(draft.pincode)) next.pincode = "6-digit pincode";
    if (Object.keys(next).length > 0) {
      setErrors(next);
      return;
    }
    setPending(true);
    setServerError(null);
    const res = await fetch("/api/seller/apply", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        business_name: draft.business_name,
        contact_phone: draft.contact_phone,
        contact_email: draft.contact_email.trim(),
        gst_number: draft.gst_number.trim().toUpperCase(),
        pickup_address: {
          line1: draft.line1,
          city: draft.city,
          state: draft.state,
          pincode: draft.pincode
        },
        reason: draft.reason || undefined,
        referral_code: draft.referral_code.trim() || undefined
      })
    });
    const data = await res.json();
    setPending(false);
    if (!data.ok) {
      // Referral-code problems point at that field so the seller can fix or
      // clear the code without re-checking the rest of the form.
      const referralMsg: Record<string, string> = {
        referral_code_not_found: "We don't recognise this referral code. Check it with your agent, or clear it to continue.",
        referral_self_referral: "You can't use your own referral code.",
        referral_already_referred: "Your account is already linked to an agent — clear this code to continue."
      };
      if (data.reason in referralMsg) {
        setErrors(e => ({ ...e, referral_code: referralMsg[data.reason] }));
        return;
      }
      if (data.reason === "invalid_email") {
        setErrors(e => ({ ...e, contact_email: "Enter a valid email" }));
        return;
      }
      if (data.reason === "invalid_gst") {
        setErrors(e => ({ ...e, gst_number: "Enter a valid 15-character GSTIN" }));
        return;
      }
      setServerError(data.reason === "already_pending" ? "You already have a pending application." : "Couldn't submit.");
      return;
    }
    // Consumed — don't let a stashed code attach to a later, unrelated application.
    try { window.localStorage.removeItem("tk_ref"); } catch { /* ignore */ }
    router.push("/seller/apply/pending");
  }

  return (
    <form className="bg-white border border-ink-200 rounded-xl p-6 mt-5 grid grid-cols-2 gap-4" onSubmit={e => e.preventDefault()}>
      <Field label="Business name" error={errors.business_name} span={2}>
        <input value={draft.business_name} onChange={e => set("business_name", e.target.value)} className={input(!!errors.business_name)} />
      </Field>
      <Field label="Contact phone" error={errors.contact_phone}>
        <input value={draft.contact_phone} onChange={e => set("contact_phone", e.target.value)} className={input(!!errors.contact_phone)} />
      </Field>
      <Field label="Email ID" error={errors.contact_email}>
        <input
          type="email"
          value={draft.contact_email}
          onChange={e => set("contact_email", e.target.value)}
          className={input(!!errors.contact_email)}
        />
      </Field>
      <Field label="GST number" error={errors.gst_number}>
        <input
          value={draft.gst_number}
          onChange={e => set("gst_number", e.target.value.toUpperCase())}
          maxLength={15}
          placeholder="22AAAAA0000A1Z5"
          className={input(!!errors.gst_number)}
        />
      </Field>
      <Field label="Pickup address" error={errors.line1} span={2}>
        <input value={draft.line1} onChange={e => set("line1", e.target.value)} className={input(!!errors.line1)} placeholder="Address line 1" />
      </Field>
      <Field label="City" error={errors.city}>
        <input value={draft.city} onChange={e => set("city", e.target.value)} className={input(!!errors.city)} />
      </Field>
      <Field label="State" error={errors.state}>
        <input value={draft.state} onChange={e => set("state", e.target.value)} className={input(!!errors.state)} />
      </Field>
      <Field label="Pincode" error={errors.pincode}>
        <input value={draft.pincode} onChange={e => set("pincode", e.target.value)} maxLength={6} inputMode="numeric" className={input(!!errors.pincode)} />
      </Field>
      <Field label="What will you sell? (optional)" span={2}>
        <textarea value={draft.reason} onChange={e => set("reason", e.target.value)} rows={3} className={`${input(false)} h-auto py-2`} />
      </Field>
      <Field label="Agent referral code (optional)" error={errors.referral_code} span={2}>
        <input
          value={draft.referral_code}
          onChange={e => set("referral_code", e.target.value.toUpperCase())}
          placeholder="e.g. TK-XXXX"
          className={input(!!errors.referral_code)}
        />
      </Field>
      {serverError && <p className="col-span-2 text-danger-700 text-sm font-semibold">{serverError}</p>}
      <button
        type="button"
        onClick={submit}
        disabled={pending}
        className="col-span-2 h-12 mt-2 rounded-md bg-orange-500 text-white font-semibold shadow-orange disabled:opacity-50 hover:bg-orange-600"
      >
        {pending ? "Submitting…" : "Submit application"}
      </button>
    </form>
  );
}

function Field({ label, error, span = 1, children }: { label: string; error?: string; span?: 1 | 2; children: React.ReactNode }) {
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
