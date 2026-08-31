"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Upload, X, Plus } from "lucide-react";
import { validateCatalogProductDraft, type CatalogProductDraft } from "@/features/admin/catalog-types";
import { imageUploadError } from "@/lib/upload-image-error";
import { ProductImage } from "@/features/products/components/ProductImage";
import { HsnCodeField } from "@/components/HsnCodeField";
import type { MainCategory } from "@/features/categories/taxonomy";
import { ELECTRONICS_PARENT_SLUG } from "@/features/categories/taxonomy";

type RefOption = { slug: string; name: string };

type Props = {
  existing?: CatalogProductDraft & { id: string };
  createUrl?: string;
  updateUrl?: string;
  redirectTo?: string;
  brands: RefOption[];
  /** Sub-category options for the dropdown (flat `categories` table — electronics only today). */
  categories: RefOption[];
  /** Main-category taxonomy used to drive the parent-category select. */
  taxonomy: MainCategory[];
};

export function CatalogProductForm({ existing, createUrl, updateUrl, redirectTo, brands, categories, taxonomy }: Props) {
  const router = useRouter();
  const isEdit = !!existing;
  const target = isEdit ? (updateUrl ?? "") : (createUrl ?? "/api/admin/catalog");
  const redirect = redirectTo ?? "/admin/catalog";

  const [draft, setDraft] = useState({
    name: existing?.name ?? "",
    description: existing?.description ?? "",
    category_slug: existing?.category_slug ?? "",
    condition: (existing?.condition ?? "new") as "new" | "refurbished",
    processor: existing?.processor ?? "",
    hsn_code: existing?.hsn_code ?? "",
    images: existing?.images ?? ([] as string[])
  });
  // Brand is chosen from a dropdown of existing brands; "__new__" reveals a text
  // input to name a brand that doesn't exist yet (created server-side on save).
  const NEW_BRAND = "__new__";
  const [brandChoice, setBrandChoice] = useState(existing?.brand_slug ?? "");
  const [newBrandName, setNewBrandName] = useState("");
  const [specRows, setSpecRows] = useState<Array<{ k: string; v: string }>>(() => {
    const s = existing?.specs;
    return s && Object.keys(s).length > 0 ? Object.entries(s).map(([k, v]) => ({ k, v })) : [{ k: "", v: "" }];
  });

  // Sub slug -> parent slug, from the /categories taxonomy.
  const parentOf = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of taxonomy) for (const s of m.subs) map.set(s.slug, m.slug);
    return map;
  }, [taxonomy]);
  const [parentSlug, setParentSlug] = useState<string>(() => {
    const initial = existing?.category_slug ?? "";
    if (!initial) return "";
    return parentOf.get(initial) ?? (categories.some(c => c.slug === initial) ? ELECTRONICS_PARENT_SLUG : "");
  });
  const isElectronics = parentSlug === ELECTRONICS_PARENT_SLUG;
  const subCategoryOptions = useMemo(() => {
    if (isElectronics) return categories;
    const main = taxonomy.find(m => m.slug === parentSlug);
    if (!main) return [];
    const dbSlugs = new Set(categories.map(c => c.slug));
    return main.subs.filter(s => dbSlugs.has(s.slug)).map(s => ({ slug: s.slug, name: s.name }));
  }, [isElectronics, parentSlug, taxonomy, categories]);

  function handleParentChange(next: string) {
    setParentSlug(next);
    set("category_slug", "");
    if (next !== ELECTRONICS_PARENT_SLUG) set("condition", "new");
  }
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  function set<K extends keyof typeof draft>(k: K, v: (typeof draft)[K]) {
    setDraft(d => ({ ...d, [k]: v }));
    setErrors(e => ({ ...e, [k]: "" }));
  }

  async function uploadImage(file: File) {
    setUploading(true);
    setServerError(null);
    try {
      const r1 = await fetch("/api/admin/catalog/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: file.name, content_type: file.type, size: file.size })
      });
      const sig = await r1.json().catch(() => ({}));
      if (!sig.ok) {
        setServerError(imageUploadError(r1.status, sig.reason));
        return;
      }
      // Direct PUT to R2 — fetch only rejects on network errors, so check the
      // response too or a failed upload would silently persist a broken URL.
      const put = await fetch(sig.upload_url, { method: "PUT", headers: { "Content-Type": sig.content_type }, body: file });
      if (!put.ok) {
        setServerError("Upload failed. Please try again.");
        return;
      }
      set("images", [...draft.images, sig.public_url]);
    } catch (e) {
      setServerError("Couldn't upload image. Check your connection and try again.");
      console.error(e);
    } finally {
      setUploading(false);
    }
  }

  function syncSpecs(): Record<string, string> {
    const specs: Record<string, string> = {};
    for (const r of specRows) {
      const k = r.k.trim(), v = r.v.trim();
      if (k && v) specs[k] = v;
    }
    return specs;
  }

  async function submit() {
    setServerError(null);
    const specs = syncSpecs();
    const isNewBrand = brandChoice === NEW_BRAND;
    const brand_slug = isNewBrand ? slugify(newBrandName) : (brandChoice || null);
    if (isNewBrand && !brand_slug) {
      setErrors(e => ({ ...e, brand_slug: "Enter a brand name." }));
      return;
    }
    const payload: Partial<CatalogProductDraft> = {
      name: draft.name,
      description: draft.description,
      category_slug: draft.category_slug,
      brand_slug,
      brand_name: isNewBrand ? newBrandName.trim() : null,
      condition: draft.condition,
      processor: draft.processor || null,
      hsn_code: draft.hsn_code || null,
      images: draft.images,
      specs
    };
    const v = validateCatalogProductDraft(payload);
    if (!v.ok) { setErrors(v.errors); return; }
    setPending(true);
    const res = await fetch(target, {
      method: isEdit ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(v.value)
    });
    const data = await res.json();
    setPending(false);
    if (!data.ok) {
      if (data.errors) setErrors(data.errors);
      else setServerError("Couldn't save the catalog product.");
      return;
    }
    router.push(redirect);
    router.refresh();
  }

  return (
    <form className="bg-white border border-ink-200 rounded-xl p-6 space-y-5" onSubmit={e => e.preventDefault()}>
      <Section title="Basics">
        <Field label="Product name" error={errors.name} span={2}>
          <input value={draft.name} onChange={e => set("name", e.target.value)} className={input(!!errors.name)} maxLength={140} />
        </Field>
        <Field label="Description" error={errors.description} span={2}>
          <textarea value={draft.description} onChange={e => set("description", e.target.value)} rows={4} className={`${input(!!errors.description)} h-auto py-2`} maxLength={4000} />
        </Field>
        <Field label="Parent category" error={errors.category_slug && !parentSlug ? "Required" : undefined}>
          <select value={parentSlug} onChange={e => handleParentChange(e.target.value)} className={input(!!errors.category_slug && !parentSlug)}>
            <option value="">Select a parent category…</option>
            {taxonomy.map(m => (
              <option key={m.slug} value={m.slug}>{m.name}</option>
            ))}
          </select>
        </Field>
        <Field label="Sub-category" error={parentSlug ? errors.category_slug : undefined}>
          <select
            value={draft.category_slug}
            onChange={e => set("category_slug", e.target.value)}
            className={input(!!errors.category_slug && !!parentSlug)}
            disabled={!parentSlug || subCategoryOptions.length === 0}
          >
            <option value="">
              {!parentSlug ? "Choose a parent category first" : subCategoryOptions.length === 0 ? "No sub-categories yet" : "Select a sub-category…"}
            </option>
            {subCategoryOptions.map(c => (
              <option key={c.slug} value={c.slug}>{c.name}</option>
            ))}
          </select>
          {parentSlug && !isElectronics && subCategoryOptions.length === 0 && (
            <p className="text-[11px] text-ink-500 mt-1">
              No sub-categories are set up under this parent yet. Add one in Category Management, or choose Electronics.
            </p>
          )}
        </Field>
        <Field label="Brand (optional)" error={errors.brand_slug}>
          <select
            value={brandChoice}
            onChange={e => { setBrandChoice(e.target.value); setErrors(er => ({ ...er, brand_slug: "" })); }}
            className={input(!!errors.brand_slug)}
          >
            <option value="">No brand</option>
            {brands.map(b => (
              <option key={b.slug} value={b.slug}>{b.name}</option>
            ))}
            <option value={NEW_BRAND}>+ Add new brand…</option>
          </select>
          {brandChoice === NEW_BRAND && (
            <input
              value={newBrandName}
              onChange={e => { setNewBrandName(e.target.value); setErrors(er => ({ ...er, brand_slug: "" })); }}
              placeholder="New brand name (e.g. ASUS)"
              className={`${input(!!errors.brand_slug)} mt-2`}
              maxLength={60}
              autoFocus
            />
          )}
        </Field>
        {isElectronics && (
          <Field label="Condition" error={errors.condition}>
            <select value={draft.condition} onChange={e => set("condition", e.target.value as "new" | "refurbished")} className={input(false)}>
              <option value="new">New</option>
              <option value="refurbished">Refurbished</option>
            </select>
          </Field>
        )}
        <Field label="Processor (optional)" error={errors.processor}>
          <input value={draft.processor} onChange={e => set("processor", e.target.value)} placeholder="Apple M2" className={input(false)} maxLength={80} />
        </Field>
        <Field label="HSN code" error={errors.hsn_code}>
          <HsnCodeField value={draft.hsn_code} onChange={v => set("hsn_code", v)} hasError={!!errors.hsn_code} />
        </Field>
      </Section>

      <Section title="Images">
        <div className="col-span-2">
          <div className="grid grid-cols-4 md:grid-cols-6 gap-3">
            {draft.images.map((url, i) => (
              <div key={url} className="relative aspect-square bg-[var(--bg-page)] rounded-md border border-ink-200 overflow-hidden">
                <ProductImage src={url} alt={`Image ${i + 1}`} width={200} height={200} fill className="object-contain p-2" />
                <button type="button" onClick={() => set("images", draft.images.filter((_, idx) => idx !== i))} className="absolute top-1 right-1 w-6 h-6 rounded-pill bg-white border border-ink-200 flex items-center justify-center text-ink-600 hover:text-danger-700" aria-label="Remove image">
                  <X size={12} strokeWidth={2} />
                </button>
              </div>
            ))}
            <label className="aspect-square border border-dashed border-ink-300 rounded-md flex items-center justify-center cursor-pointer hover:border-orange-500 text-ink-500 hover:text-orange-600">
              <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) void uploadImage(f); e.currentTarget.value = ""; }} />
              <div className="text-center">
                <Upload size={20} strokeWidth={1.75} className="mx-auto" />
                <div className="text-[11px] font-bold mt-1">{uploading ? "Uploading…" : "Add image"}</div>
              </div>
            </label>
          </div>
        </div>
      </Section>

      <Section title="Specifications">
        <div className="col-span-2 space-y-2">
          {specRows.map((row, i) => (
            <div key={i} className="flex gap-2">
              <input value={row.k} onChange={e => setSpecRows(rs => rs.map((r, idx) => (idx === i ? { ...r, k: e.target.value } : r)))} placeholder="Spec name (e.g. RAM)" className={`flex-1 ${input(false)}`} />
              <input value={row.v} onChange={e => setSpecRows(rs => rs.map((r, idx) => (idx === i ? { ...r, v: e.target.value } : r)))} placeholder="Value (e.g. 16 GB)" className={`flex-[2] ${input(false)}`} />
              <button type="button" onClick={() => setSpecRows(rs => rs.filter((_, idx) => idx !== i))} className="w-10 h-10 text-ink-500 hover:text-danger-700" aria-label="Remove row">
                <X size={16} strokeWidth={1.75} />
              </button>
            </div>
          ))}
          <button type="button" onClick={() => setSpecRows(rs => [...rs, { k: "", v: "" }])} className="text-sm font-bold text-orange-600 inline-flex items-center gap-1 hover:text-orange-700">
            <Plus size={14} strokeWidth={1.75} /> Add row
          </button>
        </div>
      </Section>

      {serverError && <p className="text-danger-700 text-sm font-semibold">{serverError}</p>}

      <div className="flex gap-2.5">
        <button type="button" onClick={submit} disabled={pending} className="h-12 px-6 rounded-md bg-orange-500 text-white font-semibold shadow-orange disabled:opacity-50 hover:bg-orange-600">
          {pending ? "Saving…" : isEdit ? "Save changes" : "Create catalog product"}
        </button>
        <button type="button" onClick={() => router.push(redirect)} className="h-12 px-5 rounded-md border border-ink-300 font-semibold hover:bg-ink-100">
          Cancel
        </button>
      </div>
      <p className="text-[12px] text-ink-500">
        Catalog products are admin-owned and go live as approved. Sellers attach their own price &amp; stock as offers; the HSN is shared by all sellers.
      </p>
    </form>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="grid grid-cols-2 gap-4">
      <legend className="col-span-2 font-display font-extrabold text-base mb-1">{title}</legend>
      {children}
    </fieldset>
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
  return `w-full h-10 px-3 rounded-md border text-sm font-ui outline-none focus:border-orange-500 ${hasError ? "border-danger-500" : "border-ink-200"}`;
}

// Mirror of the server slugify (features/admin/catalog.ts) so a new brand's slug
// is derived consistently from its typed name.
function slugify(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 80);
}
