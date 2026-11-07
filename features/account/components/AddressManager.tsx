"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2, MapPin, Loader2, Save, X, Pencil, Star } from "lucide-react";
import type { Address } from "@/features/addresses/types";
import { StateFromPincode } from "@/components/StateFromPincode";

const INITIAL_DRAFT = {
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
};

type Draft = typeof INITIAL_DRAFT;

function draftFrom(a: Address): Draft {
  return {
    label: a.label,
    name: a.name,
    phone: a.phone,
    alternate_phone: a.alternate_phone ?? "",
    line1: a.line1,
    line2: a.line2 ?? "",
    city: a.city,
    state: a.state,
    pincode: a.pincode,
    is_default: a.is_default
  };
}

/**
 * Saved addresses: add, edit, make default, delete.
 *
 * Add and edit share one form. Editing sends the whole address to
 * PATCH /api/addresses/:id, which applies the same checks as adding one; the
 * orders already placed keep the address they were placed with.
 */
export function AddressManager({ initial }: { initial: Address[] }) {
  const router = useRouter();
  // "new" = adding; an id = editing that address; null = no form open.
  const [formFor, setFormFor] = useState<"new" | string | null>(initial.length === 0 ? "new" : null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [cardError, setCardError] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const [draft, setDraft] = useState<Draft>({ ...INITIAL_DRAFT });
  const [errors, setErrors] = useState<Record<string, string>>({});

  const editing = formFor && formFor !== "new" ? initial.find(a => a.id === formFor) ?? null : null;

  function setField<K extends keyof Draft>(k: K, v: Draft[K]) {
    setDraft(d => ({ ...d, [k]: v }));
    if (errors[k as string]) setErrors(e => ({ ...e, [k]: "" }));
  }

  function openNew() {
    setDraft({ ...INITIAL_DRAFT });
    setErrors({});
    setFormError(null);
    setFormFor("new");
  }

  function openEdit(a: Address) {
    setDraft(draftFrom(a));
    setErrors({});
    setFormError(null);
    setFormFor(a.id);
  }

  function closeForm() {
    setFormFor(null);
    setErrors({});
    setFormError(null);
  }

  async function submit() {
    if (saving) return;
    setSaving(true);
    setErrors({});
    setFormError(null);
    try {
      const res = await fetch(editing ? `/api/addresses/${editing.id}` : "/api/addresses", {
        method: editing ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(draft)
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) {
        if (out.errors) setErrors(out.errors);
        else setFormError(out.reason === "not_found" ? "That address no longer exists. Reload the page." : "Couldn't save the address. Please try again.");
      } else {
        setDraft({ ...INITIAL_DRAFT });
        setFormFor(null);
        startTransition(() => router.refresh());
      }
    } catch {
      setFormError("Couldn't reach Tweekart. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  async function makeDefault(id: string) {
    if (busyId) return;
    setBusyId(id);
    setCardError(e => ({ ...e, [id]: "" }));
    try {
      const res = await fetch(`/api/addresses/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ is_default: true })
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) setCardError(e => ({ ...e, [id]: "Couldn't make this the default. Please try again." }));
      else startTransition(() => router.refresh());
    } catch {
      setCardError(e => ({ ...e, [id]: "Couldn't reach Tweekart. Please try again." }));
    } finally {
      setBusyId(null);
    }
  }

  async function del(id: string) {
    if (busyId) return;
    if (!confirm("Delete this address?")) return;
    setBusyId(id);
    setCardError(e => ({ ...e, [id]: "" }));
    try {
      const res = await fetch(`/api/addresses/${id}`, { method: "DELETE" });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) setCardError(e => ({ ...e, [id]: "Couldn't delete this address. Please try again." }));
      else {
        if (formFor === id) closeForm();
        startTransition(() => router.refresh());
      }
    } catch {
      setCardError(e => ({ ...e, [id]: "Couldn't reach Tweekart. Please try again." }));
    } finally {
      setBusyId(null);
    }
  }

  const form = (
    <section className="bg-white border border-orange-300 rounded-xl p-5">
      <h2 className="font-display font-extrabold text-base flex items-center gap-2">
        {editing ? (
          <Pencil size={18} strokeWidth={1.75} className="text-orange-600" />
        ) : (
          <Plus size={18} strokeWidth={1.75} className="text-orange-600" />
        )}
        {editing ? "Edit address" : "New address"}
      </h2>
      {editing && (
        <p className="text-[12px] text-ink-500 mt-1">Orders you have already placed keep the address they were placed with.</p>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-4">
        <Field label="Label" error={errors.label}>
          <select value={draft.label} onChange={e => setField("label", e.target.value)} className="input">
            {/* An address saved with another label keeps it as an option. */}
            {[...new Set(["Home", "Office", "Other", draft.label])].map(l => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </Field>
        <Field label="Full name" error={errors.name}>
          <input value={draft.name} onChange={e => setField("name", e.target.value)} className="input" />
        </Field>
        <Field label="Phone" error={errors.phone}>
          <input value={draft.phone} onChange={e => setField("phone", e.target.value)} className="input" inputMode="tel" placeholder="+91 9876543210" />
        </Field>
        <Field label="Alternate phone" error={errors.alternate_phone}>
          <input value={draft.alternate_phone} onChange={e => setField("alternate_phone", e.target.value)} className="input" inputMode="tel" placeholder="A different mobile number" />
        </Field>
        <Field label="Pincode" error={errors.pincode}>
          <input value={draft.pincode} onChange={e => setField("pincode", e.target.value.replace(/\D/g, "").slice(0, 6))} className="input" inputMode="numeric" />
        </Field>
        <Field label="Address line 1" error={errors.line1}>
          <input value={draft.line1} onChange={e => setField("line1", e.target.value)} className="input" placeholder="House / flat / building" />
        </Field>
        <Field label="Address line 2 (optional)">
          <input value={draft.line2} onChange={e => setField("line2", e.target.value)} className="input" placeholder="Area / landmark" />
        </Field>
        <Field label="City" error={errors.city}>
          <input value={draft.city} onChange={e => setField("city", e.target.value)} className="input" />
        </Field>
        <Field label="State" error={errors.state}>
          {/* From the pincode, never typed — GST is keyed on it. */}
          <StateFromPincode
            pincode={draft.pincode}
            value={draft.state}
            onChange={v => setField("state", v)}
            hasError={!!errors.state}
            className="input"
          />
        </Field>
        {editing?.is_default ? (
          <p className="text-sm text-ink-600 md:col-span-2">This is your default delivery address.</p>
        ) : (
          <label className="flex items-center gap-2 md:col-span-2">
            <input type="checkbox" checked={draft.is_default} onChange={e => setField("is_default", e.target.checked)} className="w-4 h-4 accent-orange-500" />
            <span className="text-sm text-ink-700">Use as default delivery address</span>
          </label>
        )}
      </div>
      {formError && <p className="mt-3 text-[13px] font-semibold text-danger-700">{formError}</p>}
      <div className="flex items-center justify-end gap-2 mt-4">
        {(initial.length > 0 || editing) && (
          <button type="button" onClick={closeForm} className="inline-flex items-center gap-1.5 h-10 px-4 rounded border border-ink-200 text-ink-700 text-[13px] font-bold hover:bg-ink-100">
            <X size={14} strokeWidth={2} /> Cancel
          </button>
        )}
        <button
          type="button"
          disabled={saving}
          onClick={submit}
          className="inline-flex items-center gap-1.5 h-10 px-5 rounded-md bg-orange-500 text-white text-[13px] font-bold shadow-orange hover:bg-orange-600 disabled:opacity-50"
        >
          {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} strokeWidth={2} />}
          {editing ? "Save changes" : "Save address"}
        </button>
      </div>
    </section>
  );

  return (
    <div className="space-y-4">
      {initial.length === 0 && formFor !== "new" ? (
        <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-sm text-ink-500">
          No addresses saved yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {initial.map(a => {
            if (formFor === a.id) {
              return (
                <div key={a.id} className="md:col-span-2">
                  {form}
                </div>
              );
            }
            const busy = busyId === a.id;
            return (
              <article key={a.id} className={`bg-white border border-ink-200 rounded-xl p-4 flex flex-col ${busy ? "opacity-60" : ""}`}>
                <header className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <MapPin size={14} strokeWidth={1.75} className="text-orange-600" />
                    <span className="text-[11px] font-bold uppercase tracking-wider text-orange-700 bg-orange-50 px-2 py-0.5 rounded-pill">
                      {a.label}
                    </span>
                    {a.is_default && (
                      <span className="text-[11px] font-bold uppercase tracking-wider text-success-700 bg-success-50 px-2 py-0.5 rounded-pill">
                        Default
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => del(a.id)}
                    disabled={!!busyId}
                    aria-label="Delete address"
                    className="text-ink-400 hover:text-danger-700 disabled:opacity-50"
                  >
                    {busy ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} strokeWidth={2} />}
                  </button>
                </header>
                <div className="mt-2 text-sm leading-relaxed text-ink-700">
                  <div className="font-semibold text-ink-900">{a.name}</div>
                  <div>{a.line1}{a.line2 ? `, ${a.line2}` : ""}</div>
                  <div>{a.city}, {a.state} {a.pincode}</div>
                  <div className="text-ink-500 mt-1">
                    {a.phone}
                    {a.alternate_phone ? ` · Alt: ${a.alternate_phone}` : ""}
                  </div>
                </div>
                {!a.alternate_phone && <AddAlternatePhone id={a.id} onSaved={() => startTransition(() => router.refresh())} />}
                <div className="mt-auto pt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openEdit(a)}
                    disabled={!!busyId}
                    className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-ink-300 text-[12px] font-bold text-ink-800 hover:bg-ink-100 disabled:opacity-50"
                  >
                    <Pencil size={12} strokeWidth={2} /> Edit
                  </button>
                  {!a.is_default && (
                    <button
                      type="button"
                      onClick={() => makeDefault(a.id)}
                      disabled={!!busyId}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-ink-300 text-[12px] font-bold text-ink-800 hover:bg-ink-100 disabled:opacity-50"
                    >
                      <Star size={12} strokeWidth={2} /> Make default
                    </button>
                  )}
                </div>
                {cardError[a.id] && <div className="text-[12px] text-danger-700 font-semibold mt-2">{cardError[a.id]}</div>}
              </article>
            );
          })}
        </div>
      )}

      {formFor === "new" ? (
        form
      ) : (
        <button
          type="button"
          onClick={openNew}
          className="inline-flex items-center gap-1.5 h-10 px-4 rounded-md border border-dashed border-orange-300 text-orange-700 text-[13px] font-bold hover:bg-orange-50"
        >
          <Plus size={14} strokeWidth={2} />
          {initial.length === 0 ? "Add an address" : "Add another address"}
        </button>
      )}

      <style>{`
        .input {
          width: 100%; height: 40px; padding: 0 12px;
          border: 1px solid #e5e7eb; border-radius: 6px;
          font-size: 13px; outline: none; background: white;
        }
        .input:focus { border-color: #FF7A0F; }
      `}</style>
    </div>
  );
}

/** Addresses saved before migration 090 have no alternate number; checkout needs one. */
function AddAlternatePhone({ id, onSaved }: { id: string; onSaved: () => void }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/addresses/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ alternate_phone: value })
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) setError(out.errors?.alternate_phone ?? "Couldn't save the number");
      else onSaved();
    } catch {
      setError("Couldn't reach Tweekart. Please try again.");
    } finally { setSaving(false); }
  }

  return (
    <div className="mt-3 pt-3 border-t border-ink-100">
      <div className="text-[12px] font-semibold text-warning-700">Alternate phone needed for delivery</div>
      <div className="flex gap-2 mt-1.5">
        <input value={value} onChange={e => { setValue(e.target.value); setError(null); }} className="input" inputMode="tel" placeholder="A different mobile number" aria-label="Alternate phone" />
        <button type="button" disabled={saving} onClick={save} className="h-10 px-4 rounded-md bg-navy-800 text-white text-[13px] font-bold hover:bg-navy-900 disabled:opacity-50 shrink-0">
          {saving ? <Loader2 size={14} className="animate-spin" /> : "Save"}
        </button>
      </div>
      {error && <div className="text-[11px] text-danger-700 mt-1">{error}</div>}
    </div>
  );
}

function Field({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <div className="text-[11px] font-bold uppercase tracking-wider text-ink-600 mb-1">{label}</div>
      {children}
      {error && <div className="text-[11px] text-danger-700 mt-1">{error}</div>}
    </label>
  );
}
