"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2, Loader2, Tags } from "lucide-react";
import type { CategoryAttributeRow } from "@/features/admin/server/categoryAttributes";
import { DataCard, DataCardList, DataCardHeader, DataCardRow } from "@/components/DataCard";

type CategoryOption = { id: string; name: string };

// Admin-configurable variant attributes per category (e.g. Garments -> Color,
// Size) — what the seller product form offers when building a product's
// variants. Reference/config only; doesn't touch checkout math.
export function CategoryAttributesManager({ rows, categories }: { rows: CategoryAttributeRow[]; categories: CategoryOption[] }) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [categoryId, setCategoryId] = useState("");
  const [name, setName] = useState("");
  const [values, setValues] = useState("");
  const [creating, setCreating] = useState(false);

  async function create() {
    setCreating(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/categories/attributes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category_id: categoryId, name, values })
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) {
        setError(out.reason ?? "Couldn't add.");
        return;
      }
      setName(""); setValues("");
      router.refresh();
    } finally {
      setCreating(false);
    }
  }

  async function del(id: string) {
    if (!confirm("Remove this attribute? Existing variants keep their values, but sellers won't be able to pick this attribute for new variants anymore.")) return;
    setBusyId(id);
    setError(null);
    try {
      const res = await fetch(`/api/admin/categories/attributes/${id}`, { method: "DELETE" });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) setError(out.reason ?? "Couldn't delete.");
      else router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-600">
        Categories with attributes here show a variant builder on the product form — sellers pick Color/Size (etc.)
        combinations, each with its own stock, instead of one plain listing. A photo per combination is optional;
        combinations without one use the listing&apos;s photos.
      </p>
      <p className="text-sm text-ink-600">
        Clothing, footwear and accessory categories already get sizes built in — the seller picks a garment type
        (t-shirt, formal shirt, jeans, kidswear by age, UK shoe sizes) and the right scale follows. No Size attribute
        is needed here for those; adding one is overridden by the seller&apos;s garment type.
      </p>

      {error && <p className="text-danger-700 text-sm font-semibold">{error}</p>}

      <section className="bg-white border border-ink-200 rounded-xl p-5">
        <h2 className="font-display font-extrabold text-base flex items-center gap-2">
          <Plus size={16} strokeWidth={1.75} className="text-orange-600" /> Add attribute
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-[200px_140px_1fr_auto] gap-3 mt-3 items-end">
          <Field label="Category">
            <select value={categoryId} onChange={e => setCategoryId(e.target.value)} className="input">
              <option value="">Select…</option>
              {categories.map(c => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </Field>
          <Field label="Attribute name">
            <input value={name} onChange={e => setName(e.target.value)} placeholder="Color" className="input" />
          </Field>
          <Field label="Values (comma-separated)">
            <input value={values} onChange={e => setValues(e.target.value)} placeholder="Red, Blue, Green" className="input" />
          </Field>
          <button
            type="button"
            disabled={creating || !categoryId || !name || !values}
            onClick={create}
            className="h-10 px-4 rounded-md bg-orange-500 text-white text-[13px] font-bold shadow-orange hover:bg-orange-600 disabled:opacity-50 inline-flex items-center gap-1.5"
          >
            {creating ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} strokeWidth={2} />}
            Add
          </button>
        </div>
      </section>

      {rows.length === 0 ? (
        <div className="bg-white border border-ink-200 rounded-xl p-8 text-center text-sm text-ink-500">
          No variant attributes configured yet.
        </div>
      ) : (
        <>
          {/* Mobile */}
          <DataCardList>
            {rows.map(r => (
              <DataCard key={`m-${r.id}`}>
                <DataCardHeader trailing={busyId === r.id ? <Loader2 size={16} className="animate-spin text-ink-500" /> : (
                  <button type="button" onClick={() => del(r.id)} className="inline-flex items-center gap-1 h-8 px-3 rounded border border-danger-200 text-danger-700 text-[12px] font-bold hover:bg-danger-50">
                    <Trash2 size={13} strokeWidth={2} />
                  </button>
                )}>
                  <div className="font-semibold">{r.category_name}</div>
                  <div className="text-[11px] text-ink-500 font-mono">{r.category_slug}</div>
                </DataCardHeader>
                <DataCardRow label="Attribute"><span className="font-bold">{r.name}</span></DataCardRow>
                <DataCardRow label="Values"><span className="text-right">{r.values.join(", ")}</span></DataCardRow>
              </DataCard>
            ))}
          </DataCardList>

          {/* Desktop */}
          <div className="hidden md:block bg-white border border-ink-200 rounded-xl overflow-x-auto">
            <table className="w-full min-w-[700px] text-sm">
              <thead className="bg-ink-100 text-ink-600 text-[11px] font-bold uppercase tracking-wider">
                <tr>
                  <th className="text-left px-4 py-2.5">Category</th>
                  <th className="text-left px-4 py-2.5">Attribute</th>
                  <th className="text-left px-4 py-2.5">Values</th>
                  <th className="text-right px-4 py-2.5"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {rows.map(r => (
                  <tr key={r.id}>
                    <td className="px-4 py-3 font-semibold">{r.category_name}</td>
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center gap-1.5 font-bold text-navy-800">
                        <Tags size={13} strokeWidth={1.75} className="text-ink-400" /> {r.name}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-ink-700">{r.values.join(", ")}</td>
                    <td className="px-4 py-3 text-right">
                      {busyId === r.id ? (
                        <Loader2 size={16} className="inline-block animate-spin text-ink-500" />
                      ) : (
                        <button type="button" onClick={() => del(r.id)} className="inline-flex items-center gap-1.5 h-8 px-3 rounded border border-danger-200 text-danger-700 text-[12px] font-bold hover:bg-danger-50">
                          <Trash2 size={13} strokeWidth={2} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <style>{`
        .input {
          width: 100%; height: 40px; padding: 0 12px;
          border: 1px solid var(--tk-ink-200, #e5e7eb); border-radius: 6px;
          font-size: 13px; outline: none; background: white;
        }
        .input:focus { border-color: var(--tk-orange-500, #FF7A0F); }
      `}</style>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <div className="text-[11px] font-bold uppercase tracking-wider text-ink-600 mb-1">{label}</div>
      {children}
    </label>
  );
}
