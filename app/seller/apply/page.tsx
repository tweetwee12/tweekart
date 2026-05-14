"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { TopNav } from "@/components/TopNav";
import { Footer } from "@/components/Footer";
import { CartProvider } from "@/features/cart/CartProvider";

export default function SellerApplyPage() {
  const router = useRouter();
  const [draft, setDraft] = useState({
    business_name: "",
    contact_phone: "",
    gst_number: "",
    line1: "",
    city: "",
    state: "",
    pincode: "",
    reason: ""
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  function set<K extends keyof typeof draft>(k: K, v: (typeof draft)[K]) {
    setDraft(d => ({ ...d, [k]: v }));
    setErrors(e => ({ ...e, [k]: "" }));
  }

  async function submit() {
    const next: Record<string, string> = {};
    if (!draft.business_name.trim()) next.business_name = "Required";
    if (!draft.contact_phone.trim()) next.contact_phone = "Required";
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
        gst_number: draft.gst_number || undefined,
        pickup_address: {
          line1: draft.line1,
          city: draft.city,
          state: draft.state,
          pincode: draft.pincode
        },
        reason: draft.reason || undefined
      })
    });
    const data = await res.json();
    setPending(false);
    if (!data.ok) {
      setServerError(data.reason === "already_pending" ? "You already have a pending application." : "Couldn't submit.");
      return;
    }
    router.push("/seller/apply/pending");
  }

  return (
    <CartProvider isAuth={true}>
      <TopNav />
      <main className="bg-[var(--bg-page)] min-h-[calc(100vh-200px)]">
        <div className="max-w-[720px] mx-auto px-6 py-10">
          <h1 className="font-display font-extrabold text-3xl tracking-tight">Become a Tweekart seller</h1>
          <p className="text-sm text-ink-600 mt-2">
            Tell us about the business. We review applications in 2–3 business days.
          </p>
          <form className="bg-white border border-ink-200 rounded-xl p-6 mt-5 grid grid-cols-2 gap-4" onSubmit={e => e.preventDefault()}>
            <Field label="Business name" error={errors.business_name} span={2}>
              <input value={draft.business_name} onChange={e => set("business_name", e.target.value)} className={input(!!errors.business_name)} />
            </Field>
            <Field label="Contact phone" error={errors.contact_phone}>
              <input value={draft.contact_phone} onChange={e => set("contact_phone", e.target.value)} className={input(!!errors.contact_phone)} />
            </Field>
            <Field label="GST number (optional)">
              <input value={draft.gst_number} onChange={e => set("gst_number", e.target.value)} className={input(false)} />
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
        </div>
      </main>
      <Footer />
    </CartProvider>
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
