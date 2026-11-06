"use client";
import { DeliverabilityNote } from "./DeliverabilityNote";
import { StateFromPincode } from "@/components/StateFromPincode";
import { useEffect, useState } from "react";
import { Plus, ArrowRight } from "lucide-react";
import type { Address } from "@/features/addresses/types";
import { checkAlternatePhone, validateAddress } from "@/features/addresses/types";

export function AddressStep({
  selectedId,
  onSelect,
  onContinue,
  items
}: {
  selectedId: string | null;
  onSelect: (id: string) => void;
  onContinue: () => void;
  /** What is being shipped, so the delivery check is made from each seller's own pickup pincode. */
  items?: Array<{ product_id: string; qty: number }>;
}) {
  const [addresses, setAddresses] = useState<Address[] | null>(null);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/addresses");
      const data = await res.json();
      setAddresses(data.items ?? []);
      if ((data.items ?? []).length === 0) setAdding(true);
      else if (!selectedId && data.items?.length) {
        const def = data.items.find((a: Address) => a.is_default) ?? data.items[0];
        onSelect(def.id);
      }
    })();
  }, [onSelect, selectedId]);

  function refresh() {
    void (async () => {
      const res = await fetch("/api/addresses");
      const data = await res.json();
      setAddresses(data.items ?? []);
    })();
  }

  return (
    <Card title="Delivery address">
      {addresses === null && <div className="text-sm text-ink-500">Loading addresses…</div>}
      {addresses?.map(a => {
        const checked = selectedId === a.id;
        return (
          <div key={a.id}>
            <label
              className={`flex gap-3 p-3.5 rounded-md mb-2.5 cursor-pointer ${
                checked ? "border-2 border-orange-500 bg-orange-50" : "border border-ink-200 bg-white"
              }`}
            >
              <input
                type="radio"
                name="address"
                checked={checked}
                onChange={() => onSelect(a.id)}
                className="mt-1 accent-[var(--tk-orange-500)]"
              />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-sm">{a.label}</span>
                  {a.is_default && (
                    <span className="bg-success-50 text-success-700 text-[10px] font-bold px-2 py-0.5 rounded-pill">
                      DEFAULT
                    </span>
                  )}
                </div>
                <div className="text-[13px] text-ink-600 mt-1 leading-snug">
                  {a.name} · {a.line1}
                  {a.line2 ? `, ${a.line2}` : ""}, {a.city}, {a.state} {a.pincode}
                </div>
                <div className="text-[12px] text-ink-500 mt-1">
                  {a.phone}
                  {a.alternate_phone ? ` · Alt: ${a.alternate_phone}` : ""}
                </div>
              </div>
            </label>
            {checked && !adding && !a.alternate_phone && (
              <AlternatePhonePrompt address={a} onSaved={refresh} />
            )}
            {checked && !adding && (
              <div className="mb-2.5 pl-1">
                <DeliverabilityNote pincode={a.pincode} items={items} />
              </div>
            )}
          </div>
        );
      })}

      {!adding && (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="w-full py-3 bg-white border border-dashed border-ink-300 rounded-md text-orange-600 font-bold text-[13px] inline-flex items-center justify-center gap-1.5 hover:bg-orange-50"
        >
          <Plus size={16} strokeWidth={1.75} />
          Add new address
        </button>
      )}
      {adding && <AddressForm items={items} onSaved={(a) => { setAdding(false); refresh(); onSelect(a.id); }} onCancel={() => setAdding(false)} />}

      <button
        type="button"
        onClick={onContinue}
        disabled={!selectedId || !addresses?.find(a => a.id === selectedId)?.alternate_phone}
        className="mt-5 h-12 px-5 rounded-md bg-orange-500 text-white font-semibold shadow-orange disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2 hover:bg-orange-600 transition-colors w-full md:w-auto"
      >
        Continue to payment
        <ArrowRight size={16} strokeWidth={1.75} />
      </button>
    </Card>
  );
}

/** Addresses saved before migration 090 have no alternate number; the courier requires one. */
function AlternatePhonePrompt({ address, onSaved }: { address: Address; onSaved: () => void }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function save() {
    setError(null);
    const v = checkAlternatePhone(value, address.phone);
    if (!v.ok) {
      setError(v.error);
      return;
    }
    setPending(true);
    const res = await fetch(`/api/addresses/${address.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ alternate_phone: v.value })
    });
    const data = await res.json().catch(() => ({}));
    setPending(false);
    if (!data.ok) {
      setError(data.errors?.alternate_phone ?? "Couldn't save the number");
      return;
    }
    onSaved();
  }

  return (
    <div className="mb-2.5 p-3.5 rounded-md border border-warning-500 bg-warning-50">
      <p className="text-[13px] font-semibold text-ink-900">Add an alternate phone number</p>
      <p className="text-[12px] text-ink-600 mt-0.5">The courier calls this number if {address.phone} can&apos;t be reached. It must be different.</p>
      <div className="flex gap-2 mt-2.5">
        <input
          value={value}
          onChange={e => { setValue(e.target.value); setError(null); }}
          className={input(!!error)}
          inputMode="tel"
          placeholder="Alternate mobile number"
          aria-label="Alternate phone"
        />
        <button
          type="button"
          onClick={save}
          disabled={pending}
          className="h-10 px-4 rounded-md bg-navy-800 text-white text-sm font-semibold disabled:opacity-50 hover:bg-navy-900 shrink-0"
        >
          {pending ? "Saving…" : "Save"}
        </button>
      </div>
      {error && <p className="text-danger-700 text-xs mt-1 font-semibold">{error}</p>}
    </div>
  );
}

function AddressForm({
  onSaved,
  onCancel,
  items
}: {
  onSaved: (a: Address) => void;
  onCancel: () => void;
  items?: Array<{ product_id: string; qty: number }>;
}) {
  const [draft, setDraft] = useState({
    label: "Home",
    name: "",
    phone: "",
    alternate_phone: "",
    line1: "",
    line2: "",
    city: "",
    state: "",
    pincode: "",
    is_default: false
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  function set<K extends keyof typeof draft>(k: K, v: (typeof draft)[K]) {
    setDraft(d => ({ ...d, [k]: v }));
    setErrors(e => ({ ...e, [k]: "" }));
  }

  async function save() {
    setServerError(null);
    const v = validateAddress(draft);
    if (!v.ok) {
      setErrors(v.errors);
      return;
    }
    setPending(true);
    const res = await fetch("/api/addresses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(v.value)
    });
    const data = await res.json();
    setPending(false);
    if (!data.ok) {
      if (data.errors) setErrors(data.errors);
      else setServerError("Couldn't save address");
      return;
    }
    onSaved(data.address as Address);
  }

  return (
    <div className="border border-ink-200 rounded-md p-4 bg-white mt-2.5">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Label" error={errors.label}>
          <input value={draft.label} onChange={e => set("label", e.target.value)} className={input(!!errors.label)} placeholder="Home / Office" />
        </Field>
        <Field label="Full name" error={errors.name}>
          <input value={draft.name} onChange={e => set("name", e.target.value)} className={input(!!errors.name)} />
        </Field>
        <Field label="Phone" error={errors.phone}>
          <input value={draft.phone} onChange={e => set("phone", e.target.value)} className={input(!!errors.phone)} placeholder="+91 98xxx xxxxx" />
        </Field>
        <Field label="Alternate phone" error={errors.alternate_phone}>
          <input value={draft.alternate_phone} onChange={e => set("alternate_phone", e.target.value)} className={input(!!errors.alternate_phone)} inputMode="tel" placeholder="A different number" />
        </Field>
        <Field label="Pincode" error={errors.pincode}>
          <input value={draft.pincode} onChange={e => set("pincode", e.target.value)} className={input(!!errors.pincode)} maxLength={6} inputMode="numeric" />
        </Field>
        <DeliverabilityNote pincode={draft.pincode} items={items} />
        <Field label="Address line 1" error={errors.line1} span={2}>
          <input value={draft.line1} onChange={e => set("line1", e.target.value)} className={input(!!errors.line1)} />
        </Field>
        <Field label="Address line 2 (optional)" span={2}>
          <input value={draft.line2} onChange={e => set("line2", e.target.value)} className={input(false)} />
        </Field>
        <Field label="City" error={errors.city}>
          <input value={draft.city} onChange={e => set("city", e.target.value)} className={input(!!errors.city)} />
        </Field>
        <Field label="State" error={errors.state}>
          {/* From the pincode, never typed — GST is keyed on it. */}
          <StateFromPincode
            pincode={draft.pincode}
            value={draft.state}
            onChange={v => set("state", v)}
            hasError={!!errors.state}
            className={input(!!errors.state)}
          />
        </Field>
      </div>
      <label className="flex items-center gap-2 mt-3 text-[13px]">
        <input type="checkbox" checked={draft.is_default} onChange={e => set("is_default", e.target.checked)} className="accent-[var(--tk-orange-500)]" />
        Make this my default address
      </label>
      {serverError && <p className="text-danger-700 text-xs mt-2 font-semibold">{serverError}</p>}
      <div className="flex gap-2 mt-4">
        <button type="button" onClick={onCancel} className="h-10 px-4 rounded-md border border-ink-300 text-sm font-semibold hover:bg-ink-100">
          Cancel
        </button>
        <button
          type="button"
          onClick={save}
          disabled={pending}
          className="h-10 px-4 rounded-md bg-navy-800 text-white text-sm font-semibold disabled:opacity-50 hover:bg-navy-900"
        >
          {pending ? "Saving…" : "Save address"}
        </button>
      </div>
    </div>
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

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="bg-white border border-ink-200 rounded-xl p-5 md:p-6">
      <h2 className="font-display font-extrabold text-lg mb-4">{title}</h2>
      {children}
    </section>
  );
}
