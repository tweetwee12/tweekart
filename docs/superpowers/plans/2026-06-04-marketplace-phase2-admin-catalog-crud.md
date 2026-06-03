# Marketplace Phase 2 — Admin Catalog CRUD Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give admins the UI + server actions to **create, edit, and retire `catalog_products`** — the "pre-load the catalog" path. Admin-created catalog products are `approved` + `active` immediately, so sellers can attach offers to them (Phase 3) and they become storefront-visible once a live offer exists (Phase 1 read model).

**Architecture:** **Pure additive app code — NO database migration.** Every column needed already exists from migration 017 (`catalog_products`: slug/name/description/condition/images/specs/processor/brand_id/category_id/hsn_code/approval_status/active/…). Create = insert, edit = update, retire = `active=false`, restore = `active=true`. The only "schema-ish" change is adding new members to the `AuditEntity`/`AuditAction` **TypeScript unions** — `audit_logs.entity_type`/`action` are plain `text`, so no DB change. Nothing touches the live storefront, cart, seller, or B2B surfaces. No `_dbtools` migration runner is needed (one optional rolled-back `pg` smoke is used only to catch PostgREST column-name typos).

**Tech Stack:** Next.js 15 App Router, React 19, TypeScript, Tailwind, Supabase (Postgres, RLS-disabled DB-wide), Cloudflare R2 (product images, public bucket). Per-task gates: `npm run typecheck`; for tasks that touch `.tsx`, ALSO `npm run lint` (the build fails on a single `react/no-unescaped-entities` error — escape apostrophes in JSX text as `&apos;`). Final gate: `npm run build`.

---

## Scope & sequencing (READ THIS)

- **This plan is admin catalog CRUD ONLY.** The two review queues from the design spec (seller **product-proposal** queue and **offer-approval** queue) are **deferred to Phase 3 (seller flows)**, because their approve/reject logic is coupled to how Phase 3 creates the proposal+offer pair — building them now means guessing the producer's shape and testing against hand-seeded rows. They will be built alongside the seller code that produces their data. This is a conscious deviation from the spec's build order; the catalog-CRUD spine is independently valuable and shippable.
- **Reference (do not re-transcribe) these real files the implementer should mirror:**
  - Admin mutation-route pattern: `app/api/admin/products/[id]/approve/route.ts` and `app/api/admin/products/[id]/catalog/route.ts` (POST → `requireAdmin()` → mutate → `writeAuditLog(...)` → `NextResponse.json({ ok: true })`).
  - Admin product create page mounting a form: `app/(admin)/admin/products/new/page.tsx`.
  - The form to mirror (sections/helpers, R2 multi-image upload): `features/seller/components/ProductForm.tsx` — **but drop all commerce fields** (price, discount, stock, channel, b2b_moq, sku, COD/visible) since those are offer-level, not catalog-level.
  - R2 presign route to mirror for admin: `app/api/seller/products/upload-url/route.ts`.
  - Slug + category-slug→id resolution pattern: `createAdminProduct` in `features/admin/server.ts:282`.
  - Sidebar nav array: `features/admin/components/AdminSidebar.tsx` (the `ITEMS` array).
- **Catalog products have NO price/stock/seller.** Those live on `offers`. A `catalog_products` row also has **no `sku`, `cod_available`, `visible`, `b2b_*`** columns — do not add form fields for them.

## Two correctness facts to bake into verification (not bugs)

1. **An admin-created catalog product with no offer is correctly NOT storefront-visible.** The Phase-1 read model (`listCatalogProductsForStorefront` / `catalog_effective_offers`) requires ≥1 approved+visible+in-stock offer. So Phase 2 verification is **DB-row + audit-log level**, NOT "does it show on the storefront" (it won't until a seller offers it in Phase 3).
2. **Retire works at checkout already.** The catalog-status gate added to `place_order_v2`/`place_buy_now_order_v2` (migrations 019/020) means `active=false` makes a product's offers unsellable (`unavailable`). So "retire" has real teeth the moment it's set — no extra DB work needed.

## File structure

**Create**
- `features/admin/catalog.ts` — admin catalog server module: `CatalogProductDraft` type + `validateCatalogProductDraft()`, and `listAdminCatalogProducts`, `getAdminCatalogProduct`, `createCatalogProduct`, `updateCatalogProduct`, `setCatalogProductActive`.
- `features/admin/components/CatalogProductForm.tsx` — client form (create + edit), mirrors `ProductForm` minus commerce fields, adds optional brand slug.
- `app/api/admin/catalog/route.ts` — `POST` create.
- `app/api/admin/catalog/[id]/route.ts` — `PATCH` update.
- `app/api/admin/catalog/[id]/active/route.ts` — `POST` retire/restore.
- `app/api/admin/catalog/upload-url/route.ts` — `POST` R2 presign (admin-guarded mirror of the seller route).
- `app/(admin)/admin/catalog/page.tsx` — catalog management list.
- `app/(admin)/admin/catalog/new/page.tsx` — create page.
- `app/(admin)/admin/catalog/[id]/edit/page.tsx` — edit page (+ retire/restore control).
- `_dbtools/verify-catalog-crud.mjs` — gitignored rolled-back column-shape smoke (Task 2).

**Modify**
- `features/admin/audit.ts` — add `"catalog_product"` entity + `"catalog_create"`/`"catalog_update"`/`"catalog_retire"`/`"catalog_restore"` actions.
- `features/admin/components/AdminSidebar.tsx` — add a "Catalog" nav item.

---

## Task 1: Audit unions for catalog products

**Files:**
- Modify: `features/admin/audit.ts`

- [ ] **Step 1: Add the entity + actions**

In `features/admin/audit.ts`, add `"catalog_product"` to the `AuditEntity` union (after `"product"`), and add these four members to the `AuditAction` union (after `"catalog_unpromote"`):

```ts
  | "catalog_create"
  | "catalog_update"
  | "catalog_retire"
  | "catalog_restore"
```

(Do not change `writeAuditLog` — it already accepts any `AuditEntity`/`AuditAction`. `audit_logs.entity_type`/`action` are `text`, so no DB change.)

- [ ] **Step 2: Typecheck**

Run: `npm run typecheck`
Expected: clean (no file imports the new members yet; this only widens the unions).

- [ ] **Step 3: Commit**

```bash
git add features/admin/audit.ts
git commit -m "feat(admin): audit entity+actions for catalog products"
```

---

## Task 2: Admin catalog server module

**Files:**
- Create: `features/admin/catalog.ts`
- Create: `_dbtools/verify-catalog-crud.mjs` (gitignored, NOT committed)

- [ ] **Step 1: Write the server module**

Create `features/admin/catalog.ts`:

```ts
import "server-only";
import { supabaseServer } from "@/lib/supabase/server";

// Admin-owned catalog product. NO price/stock/seller/sku — those are offer-level.
export type CatalogProductDraft = {
  name: string;
  description: string;
  category_slug: string;
  brand_slug?: string | null;      // optional; admin-owned reference data
  condition: "new" | "refurbished";
  processor?: string | null;
  hsn_code?: string | null;        // one HSN per product (admin-owned, shared by all sellers)
  images: string[];
  specs: Record<string, string>;
};

export type ValidatedCatalogDraft =
  | { ok: true; value: CatalogProductDraft }
  | { ok: false; errors: Record<string, string> };

export function validateCatalogProductDraft(d: Partial<CatalogProductDraft>): ValidatedCatalogDraft {
  const errors: Record<string, string> = {};
  const name = (d.name ?? "").trim();
  const category_slug = (d.category_slug ?? "").trim();
  if (name.length < 2) errors.name = "Enter a product name.";
  if (!category_slug) errors.category_slug = "Enter a category slug.";
  if (d.condition !== "new" && d.condition !== "refurbished") errors.condition = "Pick a condition.";
  const hsn = (d.hsn_code ?? "").trim();
  if (hsn && !/^\d{4,8}$/.test(hsn)) errors.hsn_code = "HSN must be 4–8 digits.";
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      name,
      description: (d.description ?? "").trim(),
      category_slug,
      brand_slug: (d.brand_slug ?? "")?.toString().trim() || null,
      condition: d.condition as "new" | "refurbished",
      processor: (d.processor ?? "")?.toString().trim() || null,
      hsn_code: hsn || null,
      images: Array.isArray(d.images) ? d.images : [],
      specs: d.specs && typeof d.specs === "object" ? d.specs : {}
    }
  };
}

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 80);
}

// Resolve an optional reference slug to its id (category or brand). Returns null
// when the slug is empty or unknown (brand is optional; an unknown category id
// becomes null — the form validates the slug is non-empty, not that it exists).
async function resolveRefId(
  sb: Awaited<ReturnType<typeof supabaseServer>>,
  table: "categories" | "brands",
  slug: string | null | undefined
): Promise<string | null> {
  const s = (slug ?? "").trim();
  if (!s) return null;
  const { data } = await sb.from(table).select("id").eq("slug", s).maybeSingle();
  return data?.id ?? null;
}

// List for the admin management page. brand/category FKs ARE declared on
// catalog_products (unlike products.seller_id), so PostgREST embedding works.
export async function listAdminCatalogProducts(
  filter: "all" | "active" | "inactive" | "pending" = "all"
) {
  const sb = await supabaseServer();
  let q = sb
    .from("catalog_products")
    .select(`
      id, slug, name, condition, hsn_code, images, approval_status, active, created_at,
      brand:brands(name), category:categories(name)
    `)
    .order("created_at", { ascending: false })
    .limit(200);
  if (filter === "active") q = q.eq("active", true).eq("approval_status", "approved");
  else if (filter === "inactive") q = q.eq("active", false);
  else if (filter === "pending") q = q.eq("approval_status", "pending");
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as unknown as Array<{
    id: string; slug: string; name: string; condition: "new" | "refurbished";
    hsn_code: string | null; images: string[]; approval_status: string; active: boolean;
    created_at: string; brand: { name: string } | null; category: { name: string } | null;
  }>;
}

// Single row mapped into the form's draft shape (slugs, not ids) for prefill.
export async function getAdminCatalogProduct(id: string): Promise<
  (CatalogProductDraft & { id: string; slug: string; approval_status: string; active: boolean }) | null
> {
  const sb = await supabaseServer();
  const { data, error } = await sb
    .from("catalog_products")
    .select(`
      id, slug, name, description, condition, processor, hsn_code, images, specs,
      approval_status, active, brand:brands(slug), category:categories(slug)
    `)
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const r = data as unknown as {
    id: string; slug: string; name: string; description: string | null;
    condition: "new" | "refurbished"; processor: string | null; hsn_code: string | null;
    images: string[] | null; specs: Record<string, string> | null;
    approval_status: string; active: boolean;
    brand: { slug: string } | null; category: { slug: string } | null;
  };
  return {
    id: r.id,
    slug: r.slug,
    approval_status: r.approval_status,
    active: r.active,
    name: r.name,
    description: r.description ?? "",
    category_slug: r.category?.slug ?? "",
    brand_slug: r.brand?.slug ?? null,
    condition: r.condition,
    processor: r.processor ?? null,
    hsn_code: r.hsn_code ?? null,
    images: r.images ?? [],
    specs: r.specs ?? {}
  };
}

// Create an admin-owned catalog product: approved + active immediately, so
// sellers can attach offers right away. proposed_by_seller_id stays null.
export async function createCatalogProduct(draft: CatalogProductDraft): Promise<{ id: string }> {
  const sb = await supabaseServer();
  const [category_id, brand_id] = await Promise.all([
    resolveRefId(sb, "categories", draft.category_slug),
    resolveRefId(sb, "brands", draft.brand_slug)
  ]);
  const slug = `${slugify(draft.name)}-${Math.random().toString(36).slice(2, 8)}`;
  const { data, error } = await sb
    .from("catalog_products")
    .insert({
      slug,
      name: draft.name,
      description: draft.description,
      condition: draft.condition,
      images: draft.images,
      specs: draft.specs,
      processor: draft.processor,
      brand_id,
      category_id,
      hsn_code: draft.hsn_code,
      approval_status: "approved",
      active: true
    })
    .select("id")
    .single();
  if (error || !data) throw error ?? new Error("insert_failed");
  return { id: data.id };
}

// Edit the descriptive fields. Does NOT touch approval_status/active (use
// setCatalogProductActive for retire/restore). HSN is admin-owned and editable here.
export async function updateCatalogProduct(id: string, draft: CatalogProductDraft): Promise<void> {
  const sb = await supabaseServer();
  const [category_id, brand_id] = await Promise.all([
    resolveRefId(sb, "categories", draft.category_slug),
    resolveRefId(sb, "brands", draft.brand_slug)
  ]);
  const { error } = await sb
    .from("catalog_products")
    .update({
      name: draft.name,
      description: draft.description,
      condition: draft.condition,
      images: draft.images,
      specs: draft.specs,
      processor: draft.processor,
      brand_id,
      category_id,
      hsn_code: draft.hsn_code
    })
    .eq("id", id);
  if (error) throw error;
}

// Retire (active=false) hides the product from the storefront AND makes its
// offers unsellable at checkout (place_*_v2 gate on cp.active). Restore = true.
export async function setCatalogProductActive(id: string, active: boolean): Promise<void> {
  const sb = await supabaseServer();
  const { error } = await sb.from("catalog_products").update({ active }).eq("id", id);
  if (error) throw error;
}
```

- [ ] **Step 2: Typecheck**

Run: `npm run typecheck`
Expected: clean. (Module not imported anywhere yet — compile-only.)

- [ ] **Step 3: Rolled-back column-shape smoke (catches PostgREST column typos)**

PostgREST `.insert({...})`/`.update({...})` are stringly-typed, so `tsc` cannot catch a misspelled column. Create `_dbtools/verify-catalog-crud.mjs` (copy the connect/`begin`/`rollback`-in-`finally` shape from `_dbtools/dryrun-marketplace-v2.mjs`) that, inside a rolled-back transaction, inserts a `catalog_products` row with the **exact column set `createCatalogProduct` writes**, updates it with the set `updateCatalogProduct` writes, and flips `active`, asserting no DB error:

```js
import pg from "pg";
import { readFileSync } from "node:fs";
const conn = JSON.parse(readFileSync(new URL("./conn.json", import.meta.url)));
const c = new pg.Client(conn);
await c.connect();
await c.query("begin");
try {
  const ins = await c.query(
    `insert into catalog_products
       (slug, name, description, condition, images, specs, processor,
        brand_id, category_id, hsn_code, approval_status, active)
     values ($1,'Smoke CP','desc','new', '{}'::text[], '{}'::jsonb, null,
        null, null, '84713010', 'approved', true)
     returning id`,
    [`verify-cp-${Math.random().toString(36).slice(2, 8)}`]
  );
  const id = ins.rows[0].id;
  await c.query(
    `update catalog_products set
       name=$2, description=$3, condition=$4, images=$5::text[], specs=$6::jsonb,
       processor=$7, brand_id=$8, category_id=$9, hsn_code=$10
     where id=$1`,
    [id, "Smoke CP 2", "d2", "refurbished", ["x"], JSON.stringify({ RAM: "16GB" }), "i7", null, null, "8471"]
  );
  await c.query(`update catalog_products set active=false where id=$1`, [id]);
  const r = await c.query(`select active, hsn_code from catalog_products where id=$1`, [id]);
  const ok = r.rows[0].active === false && r.rows[0].hsn_code === "8471";
  console.log(ok ? "RESULT: ✅ catalog CRUD column shapes accepted by DB."
                 : "RESULT: ❌ unexpected row state: " + JSON.stringify(r.rows[0]));
} catch (e) {
  console.log("RESULT: ❌ " + e.message);
} finally {
  await c.query("rollback");
  await c.end();
}
```

Run: `node _dbtools/verify-catalog-crud.mjs`
Expected: `RESULT: ✅ catalog CRUD column shapes accepted by DB.`
If a column name is rejected, fix the column name in `features/admin/catalog.ts` (and this script) to match `catalog_products` in `lib/supabase/schema.sql`.

- [ ] **Step 4: Commit** (the script is gitignored — only the module is committed)

```bash
git add features/admin/catalog.ts
git commit -m "feat(admin): catalog product CRUD server module"
```

---

## Task 3: Admin R2 presign route for catalog images

**Files:**
- Create: `app/api/admin/catalog/upload-url/route.ts`

- [ ] **Step 1: Read the route to mirror**

Open `app/api/seller/products/upload-url/route.ts`. It validates `{ filename, content_type, size }`, presigns a PUT to the **public** R2 bucket via `lib/r2.ts`, and returns `{ ok: true, upload_url, public_url, content_type }`. Reproduce the SAME body and presign logic, changing only the auth guard.

- [ ] **Step 2: Write the admin route**

Create `app/api/admin/catalog/upload-url/route.ts` that:
- imports `requireAdmin` from `@/features/admin/auth` (not the seller guard),
- returns `403 { ok: false, reason: "forbidden" }` when `!auth.ok`,
- otherwise runs the identical presign + validation logic as the seller route (same image content-type allowlist `image/jpeg|png|webp`, same size cap, same `lib/r2.ts` calls, same `{ ok, upload_url, public_url, content_type }` response).

(If the seller route factors its presign into a helper in `lib/r2.ts`, call that helper directly instead of duplicating it.)

- [ ] **Step 3: Typecheck + commit**

Run: `npm run typecheck` (expected clean).

```bash
git add app/api/admin/catalog/upload-url/route.ts
git commit -m "feat(admin): R2 presign route for catalog product images"
```

---

## Task 4: CatalogProductForm component

**Files:**
- Create: `features/admin/components/CatalogProductForm.tsx`

- [ ] **Step 1: Write the form**

Create `features/admin/components/CatalogProductForm.tsx`. Mirror the structure/helpers of `features/seller/components/ProductForm.tsx` (the `Section`, `Field`, `input` helpers and the multi-image upload grid), but **only** these fields: name, description, category slug, brand slug (optional), condition, processor (optional), HSN (optional, digits-only), images, specs. **No price/stock/channel/MOQ/SKU/COD/visible.** Image upload POSTs to `/api/admin/catalog/upload-url`. Submit POSTs (create) or PATCHes (edit) JSON to the provided URL and redirects.

```tsx
"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { Upload, X, Plus } from "lucide-react";
import { validateCatalogProductDraft, type CatalogProductDraft } from "@/features/admin/catalog";

type Props = {
  existing?: CatalogProductDraft & { id: string };
  createUrl?: string;   // POST target for a new product
  updateUrl?: string;   // PATCH target for an existing product
  redirectTo?: string;
};

export function CatalogProductForm({ existing, createUrl, updateUrl, redirectTo }: Props) {
  const router = useRouter();
  const isEdit = !!existing;
  const target = isEdit ? (updateUrl ?? "") : (createUrl ?? "/api/admin/catalog");
  const redirect = redirectTo ?? "/admin/catalog";

  const [draft, setDraft] = useState({
    name: existing?.name ?? "",
    description: existing?.description ?? "",
    category_slug: existing?.category_slug ?? "",
    brand_slug: existing?.brand_slug ?? "",
    condition: (existing?.condition ?? "new") as "new" | "refurbished",
    processor: existing?.processor ?? "",
    hsn_code: existing?.hsn_code ?? "",
    images: existing?.images ?? ([] as string[])
  });
  const [specRows, setSpecRows] = useState<Array<{ k: string; v: string }>>(() => {
    const s = existing?.specs;
    return s && Object.keys(s).length > 0 ? Object.entries(s).map(([k, v]) => ({ k, v })) : [{ k: "", v: "" }];
  });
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
    try {
      const r1 = await fetch("/api/admin/catalog/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: file.name, content_type: file.type, size: file.size })
      });
      const sig = await r1.json();
      if (!sig.ok) throw new Error(sig.reason ?? "presign_failed");
      await fetch(sig.upload_url, { method: "PUT", headers: { "Content-Type": sig.content_type }, body: file });
      set("images", [...draft.images, sig.public_url]);
    } catch (e) {
      setServerError("Couldn't upload image. Try again.");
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
    const payload: Partial<CatalogProductDraft> = {
      name: draft.name,
      description: draft.description,
      category_slug: draft.category_slug,
      brand_slug: draft.brand_slug || null,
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
        <Field label="Category (slug)" error={errors.category_slug}>
          <input value={draft.category_slug} onChange={e => set("category_slug", e.target.value)} placeholder="laptops" className={input(!!errors.category_slug)} />
        </Field>
        <Field label="Brand (slug, optional)" error={errors.brand_slug}>
          <input value={draft.brand_slug} onChange={e => set("brand_slug", e.target.value)} placeholder="dell" className={input(!!errors.brand_slug)} />
        </Field>
        <Field label="Condition" error={errors.condition}>
          <select value={draft.condition} onChange={e => set("condition", e.target.value as "new" | "refurbished")} className={input(false)}>
            <option value="new">New</option>
            <option value="refurbished">Refurbished</option>
          </select>
        </Field>
        <Field label="Processor (optional)" error={errors.processor}>
          <input value={draft.processor} onChange={e => set("processor", e.target.value)} placeholder="Apple M2" className={input(false)} maxLength={80} />
        </Field>
        <Field label="HSN code (optional)" error={errors.hsn_code}>
          <input inputMode="numeric" value={draft.hsn_code} onChange={e => set("hsn_code", e.target.value.replace(/\D/g, "").slice(0, 8))} placeholder="e.g. 84713010" className={input(!!errors.hsn_code)} />
        </Field>
      </Section>

      <Section title="Images">
        <div className="col-span-2">
          <div className="grid grid-cols-4 md:grid-cols-6 gap-3">
            {draft.images.map((url, i) => (
              <div key={url} className="relative aspect-square bg-[var(--bg-page)] rounded-md border border-ink-200 overflow-hidden">
                <Image src={url} alt={`Image ${i + 1}`} fill className="object-contain p-2" />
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
```

> Note: `CatalogProductForm` imports `validateCatalogProductDraft` and the `CatalogProductDraft` type from `@/features/admin/catalog`, which is `import "server-only"`. The validator is a pure function with no server imports, BUT `server-only` will throw if pulled into a client bundle. **If `npm run build` errors with a server-only import in a client component**, move `CatalogProductDraft` + `validateCatalogProductDraft` (and `slugify` is server-side, keep it in catalog.ts) into a new `features/admin/catalog-types.ts` with NO `"server-only"` and re-export them from `catalog.ts`; update the form import to `@/features/admin/catalog-types`. Prefer this split pre-emptively if unsure.

- [ ] **Step 2: Typecheck + lint**

Run: `npm run typecheck` then `npm run lint`
Expected: both clean. (Lint matters — an unescaped `'` in JSX text fails the build. Note `&amp;` is already used above.)

- [ ] **Step 3: Commit**

```bash
git add features/admin/components/CatalogProductForm.tsx features/admin/catalog*.ts
git commit -m "feat(admin): CatalogProductForm (catalog-only fields)"
```

---

## Task 5: Catalog API routes (create / update / retire-restore)

**Files:**
- Create: `app/api/admin/catalog/route.ts`
- Create: `app/api/admin/catalog/[id]/route.ts`
- Create: `app/api/admin/catalog/[id]/active/route.ts`

Mirror the guard+audit pattern of `app/api/admin/products/[id]/approve/route.ts`.

- [ ] **Step 1: Create route (POST `/api/admin/catalog`)**

```ts
import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { createCatalogProduct, validateCatalogProductDraft } from "@/features/admin/catalog";
import { writeAuditLog } from "@/features/admin/audit";

export async function POST(req: Request) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: "forbidden" }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const v = validateCatalogProductDraft(body);
  if (!v.ok) return NextResponse.json({ ok: false, errors: v.errors }, { status: 400 });
  const { id } = await createCatalogProduct(v.value);
  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "catalog_product",
    entity_id: id,
    action: "catalog_create",
    payload: { name: v.value.name, hsn_code: v.value.hsn_code }
  });
  return NextResponse.json({ ok: true, id });
}
```

- [ ] **Step 2: Update route (PATCH `/api/admin/catalog/[id]`)**

```ts
import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { updateCatalogProduct, validateCatalogProductDraft } from "@/features/admin/catalog";
import { writeAuditLog } from "@/features/admin/audit";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: "forbidden" }, { status: 403 });
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const v = validateCatalogProductDraft(body);
  if (!v.ok) return NextResponse.json({ ok: false, errors: v.errors }, { status: 400 });
  await updateCatalogProduct(id, v.value);
  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "catalog_product",
    entity_id: id,
    action: "catalog_update"
  });
  return NextResponse.json({ ok: true });
}
```

- [ ] **Step 3: Retire/restore route (POST `/api/admin/catalog/[id]/active`)**

```ts
import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { setCatalogProductActive } from "@/features/admin/catalog";
import { writeAuditLog } from "@/features/admin/audit";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: "forbidden" }, { status: 403 });
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const active = body?.active === true;
  await setCatalogProductActive(id, active);
  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "catalog_product",
    entity_id: id,
    action: active ? "catalog_restore" : "catalog_retire"
  });
  return NextResponse.json({ ok: true, active });
}
```

- [ ] **Step 4: Typecheck + commit**

Run: `npm run typecheck` (expected clean).

```bash
git add app/api/admin/catalog/route.ts app/api/admin/catalog/[id]/route.ts app/api/admin/catalog/[id]/active/route.ts
git commit -m "feat(admin): catalog create/update/retire API routes"
```

---

## Task 6: Admin catalog pages + sidebar nav

**Files:**
- Create: `app/(admin)/admin/catalog/page.tsx`
- Create: `app/(admin)/admin/catalog/new/page.tsx`
- Create: `app/(admin)/admin/catalog/[id]/edit/page.tsx`
- Create: `app/(admin)/admin/catalog/CatalogActiveButton.tsx` (small client toggle)
- Modify: `features/admin/components/AdminSidebar.tsx`

The admin layout (`app/(admin)/layout.tsx`) already runs `requireAdmin()` and redirects, so these pages can assume admin access. They are Server Components that call the `features/admin/catalog` read fns.

- [ ] **Step 1: Sidebar nav item**

In `features/admin/components/AdminSidebar.tsx`, add to the `ITEMS` array (import a fitting icon from `lucide-react`, e.g. `Boxes`), placed right after the `"/admin/products"` entry:

```tsx
  { href: "/admin/catalog", label: "Catalog", Icon: Boxes },
```

(Add `Boxes` to the existing `lucide-react` import line.)

- [ ] **Step 2: Management list page**

Create `app/(admin)/admin/catalog/page.tsx` — a Server Component that reads `searchParams` for `?filter=all|active|inactive|pending` (default `all`), calls `listAdminCatalogProducts(filter)`, and renders a table: thumbnail (first image), name, brand/category, condition chip, HSN, an `approval_status`/`active` status chip, and links — "Edit" (`/admin/catalog/[id]/edit`) + a retire/restore button (`CatalogActiveButton`). Include a "New catalog product" link to `/admin/catalog/new` and filter tabs. Mirror the markup/spacing conventions of `app/(admin)/admin/products/page.tsx`. **Escape any apostrophes in JSX text** (`&apos;`). Use the design-system status vocabulary: show `active && approval_status==='approved'` as a green-ish "Live in catalog", `active===false` as "Retired", `approval_status==='pending'` as "Pending". Add a one-line note: "A catalog product appears on the storefront only once a seller adds an in-stock offer."

- [ ] **Step 3: Retire/restore client button**

Create `app/(admin)/admin/catalog/CatalogActiveButton.tsx`:

```tsx
"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export function CatalogActiveButton({ id, active }: { id: string; active: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  async function toggle() {
    setPending(true);
    const res = await fetch(`/api/admin/catalog/${id}/active`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ active: !active })
    });
    setPending(false);
    if ((await res.json()).ok) router.refresh();
  }
  return (
    <button type="button" onClick={toggle} disabled={pending} className="text-sm font-semibold text-ink-700 hover:text-ink-900 disabled:opacity-50">
      {pending ? "…" : active ? "Retire" : "Restore"}
    </button>
  );
}
```

- [ ] **Step 4: New + Edit pages**

Create `app/(admin)/admin/catalog/new/page.tsx`:

```tsx
import { CatalogProductForm } from "@/features/admin/components/CatalogProductForm";

export default function NewCatalogProductPage() {
  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display font-extrabold text-3xl tracking-tight">New catalog product</h1>
        <p className="text-sm text-ink-600 mt-1">
          Admin-owned. Goes live as approved &amp; active; sellers attach offers (price &amp; stock) to it.
        </p>
      </header>
      <CatalogProductForm createUrl="/api/admin/catalog" redirectTo="/admin/catalog" />
    </div>
  );
}
```

Create `app/(admin)/admin/catalog/[id]/edit/page.tsx` — a Server Component that awaits `params`, calls `getAdminCatalogProduct(id)`, `notFound()` if null, and mounts the form for edit. Pass the loaded draft as `existing` and the PATCH url. Also render a small line showing current status + the `CatalogActiveButton`:

```tsx
import { notFound } from "next/navigation";
import { getAdminCatalogProduct } from "@/features/admin/catalog";
import { CatalogProductForm } from "@/features/admin/components/CatalogProductForm";
import { CatalogActiveButton } from "../../CatalogActiveButton";

export default async function EditCatalogProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const product = await getAdminCatalogProduct(id);
  if (!product) notFound();
  return (
    <div className="space-y-5">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="font-display font-extrabold text-3xl tracking-tight">Edit catalog product</h1>
          <p className="text-sm text-ink-600 mt-1">
            {product.active ? "Live in catalog" : "Retired"} · {product.approval_status}
          </p>
        </div>
        <CatalogActiveButton id={product.id} active={product.active} />
      </header>
      <CatalogProductForm existing={product} updateUrl={`/api/admin/catalog/${id}`} redirectTo="/admin/catalog" />
    </div>
  );
}
```

(`getAdminCatalogProduct` returns the `CatalogProductDraft & { id, slug, approval_status, active }` shape; the form's `existing` prop accepts `CatalogProductDraft & { id }`, so the extra fields are harmless. Confirm the import path of `CatalogActiveButton` resolves from the `[id]/edit/` directory — adjust the relative `../../` depth if needed.)

- [ ] **Step 5: Typecheck + lint + commit**

Run: `npm run typecheck` then `npm run lint`
Expected: both clean. Fix any `react/no-unescaped-entities` errors (escape apostrophes) before committing.

```bash
git add app/(admin)/admin/catalog features/admin/components/AdminSidebar.tsx
git commit -m "feat(admin): catalog management pages + sidebar nav"
```

---

## Task 7: Final verification

**Files:** none (verification only)

- [ ] **Step 1: Full build (lint + typecheck gate)**

Run: `npm run build`
Expected: completes with no lint or type error. (This is the deploy gate — `react/no-unescaped-entities` and type errors both fail it.)

- [ ] **Step 2: Confirm retire has real teeth (reuse the Phase-1 gate)**

The 019/020 catalog-status gate already proves `active=false` blocks checkout (see `_dbtools/dryrun-marketplace-v2.mjs` Test C). Re-run it to confirm Phase 2 didn't disturb it:

Run: `node _dbtools/dryrun-marketplace-v2.mjs`
Expected: `RESULT: ✅ both v2 RPCs pick lowest in-stock offer, decrement only that offer, GST-inclusive totals correct.` (Test C still proves an inactive catalog product is `unavailable`.)

- [ ] **Step 3: Manual smoke checklist (record results; do not automate)**

As an admin user (see seeded logins, password `tweekart123`):
1. `/admin/catalog` → "New catalog product" → fill name/category slug (use a real category slug present in the DB)/condition/HSN/an image/specs → Create. Expect redirect to the list and the new row showing "Pending"? No — it should show **"Live in catalog"** (admin creates go in `approved`+`active`).
2. The new product should NOT appear on the storefront yet (no offer) — this is correct.
3. Edit it, change the name, Save → list reflects the change.
4. Retire it → row shows "Retired"; Restore → "Live in catalog".
5. `/admin/audit` → confirm `catalog_create` / `catalog_update` / `catalog_retire` / `catalog_restore` entries with your admin as actor.

- [ ] **Step 4: Commit any fixes** (only if Steps 1–2 required code changes)

```bash
git add -A
git commit -m "fix(admin): catalog CRUD build/verification corrections" || echo "nothing to fix"
```

---

## Self-review notes

- **Spec coverage (Phase 2 / admin-catalog slice):** admin creates/edits/retires `catalog_products` incl. HSN/condition/brand/category/images/specs (Tasks 2,4,5,6) ✓; admin-created products are approved+active immediately (`createCatalogProduct`) ✓; HSN is admin-owned and single per product (catalog-level field, sellers never set it) ✓; audit-logged with new actions (Tasks 1,5) ✓; nav + management UI (Task 6) ✓. **Deferred to Phase 3:** product-proposal queue and offer-approval queue (coupled to seller-produced data) — explicitly out of scope here.
- **No migration:** every column pre-exists from 017; the only non-code change is widening two TS unions. Stated up front.
- **Type consistency:** `CatalogProductDraft` + `validateCatalogProductDraft` are defined once in `features/admin/catalog.ts` (or `catalog-types.ts` if the server-only split is needed) and imported by the form (Task 4) and both write routes (Task 5). `getAdminCatalogProduct` returns that draft shape (slugs, not ids) so the edit form prefills directly. Routes use `entity_type: "catalog_product"` + the four `catalog_*` actions added in Task 1.
- **Verification honesty:** there is no unit-test runner. Per-task gate is `npm run typecheck` (+`npm run lint` for `.tsx`); the server module adds a rolled-back `pg` column-shape smoke (catches PostgREST column typos `tsc` can't); the final gate is `npm run build`; storefront-visibility is intentionally NOT a Phase-2 check (no offer yet); retire's checkout effect is covered by the Phase-1 dry-run gate (Test C).
- **No placeholders:** full code is given for the server module, form, all three write routes, the active-toggle button, and the new/edit pages; the list page and the admin presign route are specified by mirroring named real files (`app/(admin)/admin/products/page.tsx`, `app/api/seller/products/upload-url/route.ts`) rather than transcribed.
