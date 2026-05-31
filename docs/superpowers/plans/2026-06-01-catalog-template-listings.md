# Catalog Templates for Seller Listings — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let admins promote approved products into a curated catalog, and let sellers pick a catalog product to pre-fill a new (separate) listing, so sellers only enter price/stock/SKU.

**Architecture:** Approach A — a boolean flag `is_catalog_template` on the existing `products` table (no new table). Admins toggle the flag via a new admin API. Sellers browse a search endpoint that returns approved products sorted with templates first, pick one, and the existing `ProductForm` is seeded from the template. The create + approval flow is unchanged: every new listing stays `pending`.

**Tech Stack:** Next.js 15 App Router, React 19, TypeScript, Supabase (Postgres + RLS), Playwright e2e. No unit-test runner exists — per-task gates are `npm run typecheck`, `npm run lint`, `npm run build`, plus a `_dbtools` migration check and Playwright e2e.

**Spec:** `docs/superpowers/specs/2026-06-01-catalog-template-listings-design.md`

---

## Repo conventions the worker MUST follow

- **Migrations are NOT auto-applied.** Apply via the `_dbtools` runner (it reads `_dbtools/conn.json`, which is gitignored and already present). Pattern: see `_dbtools/apply-014.mjs`.
- **Three Supabase clients:** admin API write paths in this repo use `supabaseServer()` (RLS) — the existing approve route (`app/api/admin/products/[id]/approve/route.ts`) updates `products` through `supabaseServer()`, so admin RLS already permits it. Match that; do not switch to `supabaseAdmin()`.
- **API denial shape:** `{ ok: false, reason }`. Admin routes in this repo return `NextResponse.json({ ok: false, reason: "forbidden" }, { status: 403 })` directly on guard failure (see existing routes).
- **Audit:** admin mutations call `writeAuditLog({ actor_user_id, entity_type, entity_id, action, payload? })`.
- **ESLint** `react/no-unescaped-entities` is build-breaking — escape apostrophes in JSX text.
- **Do not push.** Commit locally only; the user controls deploys.

---

## File structure

**Create**
- `lib/supabase/migrations/016_catalog_templates.sql` — adds the flag + index
- `_dbtools/apply-016.mjs` — applies + verifies the migration
- `app/api/admin/products/[id]/catalog/route.ts` — POST toggle (admin)
- `features/admin/components/AdminCatalogToggleButton.tsx` — client toggle button
- `app/api/seller/catalog/route.ts` — GET search (seller)
- `features/seller/components/TemplatePicker.tsx` — client search + list
- `features/seller/components/NewProductFlow.tsx` — client chooser (catalog vs scratch)
- `tests/e2e/catalog-templates.spec.ts` — e2e

**Modify**
- `lib/supabase/schema.sql` — canonical columns + index
- `features/admin/server.ts` — `setCatalogTemplate()` + add `is_catalog_template` to `listAdminProducts` select
- `features/admin/server.ts` types consumed by — `app/(admin)/admin/products/page.tsx` (`ListRow` + render toggle)
- `app/(admin)/admin/products/[id]/edit/page.tsx` — fetch flag + render toggle
- `features/seller/server.ts` — `listCatalogTemplates()`
- `features/seller/types.ts` — `CatalogTemplate` type
- `features/seller/components/ProductForm.tsx` — `template` prop + seeding
- `app/(seller)/seller/products/new/page.tsx` — render `NewProductFlow`

---

## Task 1: Migration — add `is_catalog_template` flag

**Files:**
- Create: `lib/supabase/migrations/016_catalog_templates.sql`
- Create: `_dbtools/apply-016.mjs`
- Modify: `lib/supabase/schema.sql:107-110` (add columns near `hsn_code`/`sku`)

- [ ] **Step 1: Write the migration**

Create `lib/supabase/migrations/016_catalog_templates.sql`:

```sql
-- Catalog templates for seller listings.
--
-- A "catalog template" is simply an approved product flagged for reuse: sellers
-- can pick it to pre-fill a NEW, separate listing (their own price/stock/SKU).
-- Promoting does not copy anything — the template IS the product, so its
-- name/HSN/images stay accurate. The seller's listing is a one-time copy taken
-- at pick-time, never a live link.
--
-- Approval is unchanged: every new seller listing still starts `pending`.
--
-- Idempotent. Run once. Migrations are NOT auto-applied — apply via the
-- _dbtools runner or Supabase CLI before the matching app code ships.

alter table products
  add column if not exists is_catalog_template boolean not null default false,
  add column if not exists catalog_promoted_at timestamptz;

create index if not exists idx_products_catalog
  on products (is_catalog_template, name)
  where is_catalog_template = true;
```

- [ ] **Step 2: Update the canonical schema**

In `lib/supabase/schema.sql`, after the `sku text` line (currently line 109) inside the `products` table, add:

```sql
  is_catalog_template boolean not null default false,  -- promoted by admin as a reusable template (migration 016)
  catalog_promoted_at timestamptz,                     -- when promoted; null when not a template
```

And after the existing `idx_products_seller` index, add:

```sql
create index if not exists idx_products_catalog
  on products (is_catalog_template, name)
  where is_catalog_template = true;
```

- [ ] **Step 3: Write the apply+verify runner**

Create `_dbtools/apply-016.mjs`:

```js
// One-off: apply migration 016_catalog_templates.sql, then verify the column + index.
import pg from "pg";
import { readFileSync } from "node:fs";

const conn = JSON.parse(readFileSync(new URL("./conn.json", import.meta.url)));
const sql = readFileSync(new URL("../lib/supabase/migrations/016_catalog_templates.sql", import.meta.url), "utf8");

const c = new pg.Client(conn);
await c.connect();
await c.query(sql);

const { rows: cols } = await c.query(`
  select column_name, data_type, is_nullable
  from information_schema.columns
  where table_schema = 'public' and table_name = 'products'
    and column_name in ('is_catalog_template', 'catalog_promoted_at')
  order by column_name
`);
console.log("=== products: catalog columns ===");
console.table(cols);

const { rows: idx } = await c.query(
  "select indexname from pg_indexes where tablename = 'products' and indexname = 'idx_products_catalog'"
);
const have = new Set(cols.map(r => r.column_name));
const ok = have.has("is_catalog_template") && have.has("catalog_promoted_at") && idx.length === 1;
console.log(ok
  ? "RESULT: ✅ migration 016 applied — columns + index present."
  : "RESULT: ❌ migration 016 incomplete.");

await c.end();
```

- [ ] **Step 4: Apply and verify**

Run: `node _dbtools/apply-016.mjs`
Expected: the table prints `is_catalog_template` (boolean, NO) + `catalog_promoted_at` (timestamptz, YES), then `RESULT: ✅ migration 016 applied — columns + index present.`

- [ ] **Step 5: Confirm PostgREST sees the column** (schema-cache check)

Run:
```bash
node -e "import('@supabase/supabase-js').then(async ({createClient})=>{const fs=await import('node:fs');const env=Object.fromEntries(fs.readFileSync('.env.local','utf8').split(/\r?\n/).filter(l=>l&&!l.startsWith('#')&&l.includes('=')).map(l=>{const i=l.indexOf('=');return[l.slice(0,i).trim(),l.slice(i+1).trim()];}));const sb=createClient(env.NEXT_PUBLIC_SUPABASE_URL,env.NEXT_PUBLIC_SUPABASE_ANON_KEY);const r=await sb.from('products').select('id,is_catalog_template').limit(1);console.log('error:',r.error?.message??'none (ok)');});"
```
Expected: `error: none (ok)`

- [ ] **Step 6: Commit**

```bash
git add lib/supabase/migrations/016_catalog_templates.sql lib/supabase/schema.sql
git commit -m "feat(catalog): add is_catalog_template flag to products (016)"
```
(`_dbtools/` is gitignored — `apply-016.mjs` is intentionally not committed.)

---

## Task 2: Admin server — `setCatalogTemplate()`

**Files:**
- Modify: `features/admin/server.ts` (add function; extend `listAdminProducts` select at line 126-131)

- [ ] **Step 1: Add `is_catalog_template` to the list query**

In `features/admin/server.ts`, in `listAdminProducts`, change the select string (lines 127-130) so the flag is returned. Replace:

```
      id, slug, name, condition, price, mrp, stock, images, specs, description,
      approval_status, visible, cod_available, b2b_available, b2b_moq, sku, hsn_code,
      rejection_reason, submitted_at, rejected_at,
      seller_id, category_id, created_at
```

with:

```
      id, slug, name, condition, price, mrp, stock, images, specs, description,
      approval_status, visible, cod_available, b2b_available, b2b_moq, sku, hsn_code,
      is_catalog_template, rejection_reason, submitted_at, rejected_at,
      seller_id, category_id, created_at
```

- [ ] **Step 2: Add the `setCatalogTemplate` function**

Append to `features/admin/server.ts` (after the products section, e.g. near `getAdminProduct`):

```ts
// Promote/demote a product as a reusable catalog template. Only APPROVED
// products may be promoted (a template's data is shown to sellers as a starting
// point, so it must be vetted). Returns the new flag or a denial reason.
export async function setCatalogTemplate(
  productId: string,
  on: boolean
): Promise<{ ok: true; is_catalog_template: boolean } | { ok: false; reason: string }> {
  const sb = await supabaseServer();
  const { data: product } = await sb
    .from("products")
    .select("approval_status")
    .eq("id", productId)
    .maybeSingle();
  if (!product) return { ok: false, reason: "not_found" };
  if (on && product.approval_status !== "approved") {
    return { ok: false, reason: "not_approved" };
  }
  const { error } = await sb
    .from("products")
    .update({
      is_catalog_template: on,
      catalog_promoted_at: on ? new Date().toISOString() : null
    })
    .eq("id", productId);
  if (error) return { ok: false, reason: error.message };
  return { ok: true, is_catalog_template: on };
}
```

- [ ] **Step 3: Typecheck**

Run: `npm run typecheck`
Expected: no errors.

- [ ] **Step 4: Commit**

```bash
git add features/admin/server.ts
git commit -m "feat(catalog): setCatalogTemplate + expose flag in admin list"
```

---

## Task 3: Admin API route — toggle catalog membership

**Files:**
- Create: `app/api/admin/products/[id]/catalog/route.ts`

- [ ] **Step 1: Write the route**

Create `app/api/admin/products/[id]/catalog/route.ts`:

```ts
import { NextResponse } from "next/server";
import { requireAdmin } from "@/features/admin/auth";
import { setCatalogTemplate } from "@/features/admin/server";
import { writeAuditLog } from "@/features/admin/audit";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: "forbidden" }, { status: 403 });
  const { id } = await params;

  const body = await req.json().catch(() => ({}));
  const on = body?.on === true;

  const result = await setCatalogTemplate(id, on);
  if (!result.ok) {
    const status = result.reason === "not_found" ? 404 : 400;
    return NextResponse.json({ ok: false, reason: result.reason }, { status });
  }

  await writeAuditLog({
    actor_user_id: auth.userId,
    entity_type: "product",
    entity_id: id,
    action: on ? "catalog_promote" : "catalog_unpromote"
  });
  return NextResponse.json({ ok: true, is_catalog_template: result.is_catalog_template });
}
```

- [ ] **Step 2: Typecheck**

Run: `npm run typecheck`
Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add "app/api/admin/products/[id]/catalog/route.ts"
git commit -m "feat(catalog): admin route to toggle catalog template"
```

---

## Task 4: Admin toggle button (client) + wire into list & edit

**Files:**
- Create: `features/admin/components/AdminCatalogToggleButton.tsx`
- Modify: `app/(admin)/admin/products/page.tsx` (`ListRow` type + `RowActions`)
- Modify: `app/(admin)/admin/products/[id]/edit/page.tsx` (fetch flag + render button)

- [ ] **Step 1: Write the toggle button**

Create `features/admin/components/AdminCatalogToggleButton.tsx`:

```tsx
"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BookmarkPlus, BookmarkMinus } from "lucide-react";

export function AdminCatalogToggleButton({
  id,
  isTemplate,
  approved
}: {
  id: string;
  isTemplate: boolean;
  approved: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  // Only approved products can be promoted; an existing template can always be removed.
  if (!approved && !isTemplate) return null;

  async function toggle() {
    setError(null);
    const res = await fetch(`/api/admin/products/${id}/catalog`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ on: !isTemplate })
    });
    const data = await res.json().catch(() => ({}));
    if (!data?.ok) {
      setError(data?.reason === "not_approved" ? "Approve first" : "Couldn't update");
      return;
    }
    startTransition(() => router.refresh());
  }

  return (
    <div className="inline-flex flex-col items-end gap-0.5">
      <button
        type="button"
        onClick={toggle}
        disabled={pending}
        className="inline-flex items-center gap-1 h-8 px-2.5 rounded-md border border-ink-200 text-[12px] font-bold text-ink-700 hover:bg-ink-100 disabled:opacity-50"
      >
        {isTemplate ? (
          <>
            <BookmarkMinus size={13} strokeWidth={1.75} /> Remove from catalog
          </>
        ) : (
          <>
            <BookmarkPlus size={13} strokeWidth={1.75} /> Add to catalog
          </>
        )}
      </button>
      {error && <span className="text-[11px] text-danger-700 font-semibold">{error}</span>}
    </div>
  );
}
```

- [ ] **Step 2: Surface the flag in the admin list row type + actions**

In `app/(admin)/admin/products/page.tsx`:

1. Add the import near the other admin imports (after the `AdminProductDeleteButton` import on line 5):

```tsx
import { AdminCatalogToggleButton } from "@/features/admin/components/AdminCatalogToggleButton";
```

2. Add `is_catalog_template` to the `ListRow` type (after `visible: boolean;` on line 29):

```tsx
  is_catalog_template: boolean;
```

3. In `RowActions`, render the toggle between Edit and Delete. Replace the body of `RowActions` (lines 114-124) with:

```tsx
  return (
    <div className="inline-flex items-center gap-2">
      <Link
        href={`/admin/products/${p.id}/edit`}
        className="inline-flex items-center h-8 px-2.5 rounded-md border border-ink-200 text-[12px] font-bold text-ink-700 hover:bg-ink-100"
      >
        Edit
      </Link>
      <AdminCatalogToggleButton
        id={p.id}
        isTemplate={p.is_catalog_template}
        approved={p.approval_status === "approved"}
      />
      <AdminProductDeleteButton id={p.id} name={p.name} />
    </div>
  );
```

- [ ] **Step 3: Add the button to the admin edit page**

In `app/(admin)/admin/products/[id]/edit/page.tsx`:

1. Add the import after line 4:

```tsx
import { AdminCatalogToggleButton } from "@/features/admin/components/AdminCatalogToggleButton";
```

2. Add `is_catalog_template` to the select string (line 19, after `b2c_available, sku, hsn_code,`):

```
      b2b_moq, b2b_available, b2c_available, sku, hsn_code, is_catalog_template,
```

3. Add `is_catalog_template: boolean;` to the `product` cast type (after `hsn_code: string | null;` on line 36):

```tsx
    is_catalog_template: boolean;
```

4. Render the toggle in the header. Replace the `<header>` block (lines 42-45) with:

```tsx
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="font-display font-extrabold text-3xl tracking-tight">{product.name}</h1>
          <p className="text-sm text-ink-600 mt-1">Admin edit — changes are audit-logged.</p>
        </div>
        <AdminCatalogToggleButton
          id={product.id}
          isTemplate={product.is_catalog_template}
          approved={product.approval_status === "approved"}
        />
      </header>
```

- [ ] **Step 4: Typecheck + lint**

Run: `npm run typecheck && npm run lint`
Expected: no errors.

- [ ] **Step 5: Commit**

```bash
git add features/admin/components/AdminCatalogToggleButton.tsx "app/(admin)/admin/products/page.tsx" "app/(admin)/admin/products/[id]/edit/page.tsx"
git commit -m "feat(catalog): admin 'Add to catalog' toggle in list + edit"
```

---

## Task 5: Seller catalog type + query + API

**Files:**
- Modify: `features/seller/types.ts` (add `CatalogTemplate`)
- Modify: `features/seller/server.ts` (add `listCatalogTemplates`)
- Create: `app/api/seller/catalog/route.ts`

- [ ] **Step 1: Add the `CatalogTemplate` type**

Append to `features/seller/types.ts`:

```ts
// A product offered to sellers as a starting point. Carries only the
// descriptive fields the ProductForm pre-fills — never price/stock/SKU.
export type CatalogTemplate = {
  id: string;
  name: string;
  description: string;
  category_slug: string;
  condition: "new" | "refurbished";
  hsn_code: string | null;
  images: string[];
  specs: Record<string, string>;
  is_catalog_template: boolean;
};
```

- [ ] **Step 2: Add the `listCatalogTemplates` query**

In `features/seller/server.ts`, add the import for the type (extend the existing `import type { ... } from "./types";` block to include `CatalogTemplate`), then add this function in the Products section (after `getSellerProduct`):

```ts
// Catalog picker source: approved products, curated templates first, then all
// other approved products as fallback ("curated first, fall back to all").
// Optional case-insensitive name search.
export async function listCatalogTemplates(q?: string): Promise<CatalogTemplate[]> {
  const sb = await supabaseServer();
  let query = sb
    .from("products")
    .select(`
      id, name, description, condition, hsn_code, images, specs, is_catalog_template,
      category:categories(slug)
    `)
    .eq("approval_status", "approved")
    .order("is_catalog_template", { ascending: false })
    .order("name", { ascending: true })
    .limit(50);
  const term = q?.trim();
  if (term) query = query.ilike("name", `%${term}%`);
  const { data, error } = await query;
  if (error) throw error;
  type Row = Omit<CatalogTemplate, "category_slug"> & { category: { slug: string } | null };
  return ((data ?? []) as unknown as Row[]).map(({ category, ...r }) => ({
    ...r,
    description: r.description ?? "",
    hsn_code: r.hsn_code ?? null,
    images: r.images ?? [],
    specs: r.specs ?? {},
    category_slug: category?.slug ?? ""
  }));
}
```

- [ ] **Step 3: Write the seller API route**

Create `app/api/seller/catalog/route.ts`:

```ts
import { NextResponse } from "next/server";
import { requireSeller } from "@/features/seller/auth";
import { listCatalogTemplates } from "@/features/seller/server";

export async function GET(req: Request) {
  const auth = await requireSeller();
  if (!auth.ok) return NextResponse.json({ ok: false, reason: "forbidden" }, { status: 403 });
  const q = new URL(req.url).searchParams.get("q") ?? undefined;
  return NextResponse.json({ ok: true, items: await listCatalogTemplates(q) });
}
```

- [ ] **Step 4: Typecheck**

Run: `npm run typecheck`
Expected: no errors.

- [ ] **Step 5: Commit**

```bash
git add features/seller/types.ts features/seller/server.ts app/api/seller/catalog/route.ts
git commit -m "feat(catalog): seller catalog query + search API"
```

---

## Task 6: `ProductForm` accepts a `template` prop

**Files:**
- Modify: `features/seller/components/ProductForm.tsx`

- [ ] **Step 1: Import the type and add the prop**

In `features/seller/components/ProductForm.tsx`:

1. Extend the type import on line 6:

```tsx
import type { ProductDraft, SellerProduct, CatalogTemplate } from "../types";
```

2. Add `template` to the `Props` type (after the `existing` block, before `createUrl`):

```tsx
  /** Pre-fill descriptive fields for a brand-new listing from a catalog product. Ignored when `existing` is set. */
  template?: CatalogTemplate;
```

3. Add `template` to the destructured params on line 33:

```tsx
export function ProductForm({ existing, template, createUrl, updateUrl, redirectTo, submitLabel, helperText, adminFlags }: Props) {
```

- [ ] **Step 2: Seed draft state from the template**

Replace the `useState` draft initializer (lines 45-59) with template fallbacks (`existing` always wins; `template` fills a brand-new form):

```tsx
  const [draft, setDraft] = useState({
    name: existing?.name ?? template?.name ?? "",
    description: existing?.description ?? template?.description ?? "",
    category_slug: existing?.category_slug ?? template?.category_slug ?? "",
    condition: (existing?.condition ?? template?.condition ?? "new") as "new" | "refurbished",
    channel: (existing?.channel ?? "b2c") as "b2c" | "b2b",
    base_price: existing?.mrp ?? 0,
    discount_price: existing?.price && existing.price < existing.mrp ? existing.price : ("" as number | ""),
    stock: existing?.stock ?? 0,
    images: existing?.images ?? template?.images ?? [],
    specs: existing?.specs ?? template?.specs ?? {},
    b2b_moq: existing?.b2b_moq ?? ("" as number | ""),
    sku: existing?.sku ?? "",
    hsn_code: existing?.hsn_code ?? template?.hsn_code ?? ""
  });
```

- [ ] **Step 3: Seed the spec rows from the template too**

Replace the `specRows` initializer (lines 60-62) with:

```tsx
  const [specRows, setSpecRows] = useState<Array<{ k: string; v: string }>>(() => {
    const seedSpecs = existing?.specs ?? template?.specs;
    return seedSpecs && Object.keys(seedSpecs).length > 0
      ? Object.entries(seedSpecs).map(([k, v]) => ({ k, v }))
      : [{ k: "", v: "" }];
  });
```

- [ ] **Step 4: Show a "prefilled from catalog" banner**

Directly after the opening `<form ...>` tag, alongside the existing rejection banner (after line 158, the closing of the `isResubmit && rejectedReason` block), add:

```tsx
      {!isResubmit && template && (
        <div className="bg-orange-50 border border-orange-100 text-orange-700 rounded-md p-3 text-sm">
          Pre-filled from catalog: <b>{template.name}</b>. Set your own price, stock, and SKU, then submit for review.
        </div>
      )}
```

- [ ] **Step 5: Typecheck + lint**

Run: `npm run typecheck && npm run lint`
Expected: no errors. (Note: the banner text uses no apostrophes, so `react/no-unescaped-entities` stays happy.)

- [ ] **Step 6: Commit**

```bash
git add features/seller/components/ProductForm.tsx
git commit -m "feat(catalog): ProductForm prefills from a catalog template"
```

---

## Task 7: Template picker + new-product chooser

**Files:**
- Create: `features/seller/components/TemplatePicker.tsx`
- Create: `features/seller/components/NewProductFlow.tsx`
- Modify: `app/(seller)/seller/products/new/page.tsx`

- [ ] **Step 1: Write the picker**

Create `features/seller/components/TemplatePicker.tsx`:

```tsx
"use client";
import { useEffect, useState } from "react";
import Image from "next/image";
import { Search } from "lucide-react";
import type { CatalogTemplate } from "../types";

export function TemplatePicker({
  onPick,
  onBack
}: {
  onPick: (t: CatalogTemplate) => void;
  onBack: () => void;
}) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<CatalogTemplate[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const t = setTimeout(async () => {
      const res = await fetch(`/api/seller/catalog?q=${encodeURIComponent(q)}`);
      const data = await res.json().catch(() => ({ items: [] }));
      if (!cancelled) {
        setItems(data.items ?? []);
        setLoading(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q]);

  return (
    <div className="bg-white border border-ink-200 rounded-xl p-6 space-y-4">
      <div className="flex items-center gap-2">
        <button type="button" onClick={onBack} className="text-sm font-bold text-ink-600 hover:text-ink-800">
          ← Back
        </button>
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
          <input
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder="Search products by name"
            className="w-full h-10 pl-9 pr-3 rounded-md border border-ink-200 text-sm outline-none focus:border-orange-500"
          />
        </div>
      </div>

      {loading && items.length === 0 ? (
        <p className="text-sm text-ink-500 py-6 text-center">Searching…</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-ink-500 py-6 text-center">No products found. Try a different search, or create from scratch.</p>
      ) : (
        <ul className="divide-y divide-ink-100">
          {items.map(t => (
            <li key={t.id}>
              <button
                type="button"
                onClick={() => onPick(t)}
                className="w-full flex items-center gap-3 py-2.5 text-left hover:bg-[var(--bg-page)] rounded-md px-2"
              >
                <div className="relative w-11 h-11 rounded-md bg-[var(--bg-page)] border border-ink-100 overflow-hidden shrink-0">
                  {t.images?.[0] && <Image src={t.images[0]} alt="" fill className="object-contain p-1" sizes="44px" />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold truncate">{t.name}</div>
                  {t.hsn_code && <div className="text-[11px] text-ink-400 font-mono">HSN {t.hsn_code}</div>}
                </div>
                {t.is_catalog_template && (
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-orange-50 text-orange-700 uppercase tracking-wider">
                    Catalog
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Write the chooser flow**

Create `features/seller/components/NewProductFlow.tsx`:

```tsx
"use client";
import { useState } from "react";
import { LayoutGrid, FilePlus2 } from "lucide-react";
import type { CatalogTemplate } from "../types";
import { ProductForm } from "./ProductForm";
import { TemplatePicker } from "./TemplatePicker";

type Step = "choose" | "pick" | "form";

export function NewProductFlow() {
  const [step, setStep] = useState<Step>("choose");
  const [template, setTemplate] = useState<CatalogTemplate | undefined>(undefined);

  if (step === "form") {
    return <ProductForm template={template} />;
  }

  if (step === "pick") {
    return (
      <TemplatePicker
        onBack={() => setStep("choose")}
        onPick={t => {
          setTemplate(t);
          setStep("form");
        }}
      />
    );
  }

  return (
    <div className="grid sm:grid-cols-2 gap-4">
      <button
        type="button"
        onClick={() => setStep("pick")}
        className="bg-white border border-ink-200 rounded-xl p-6 text-left hover:border-orange-500 transition-colors"
      >
        <LayoutGrid size={22} className="text-orange-500" strokeWidth={1.75} />
        <div className="font-display font-extrabold text-lg mt-3">Pick from catalog</div>
        <p className="text-sm text-ink-600 mt-1">
          Start from an existing product. Name, HSN, images and specs are filled in — you just add price and stock.
        </p>
      </button>
      <button
        type="button"
        onClick={() => {
          setTemplate(undefined);
          setStep("form");
        }}
        className="bg-white border border-ink-200 rounded-xl p-6 text-left hover:border-orange-500 transition-colors"
      >
        <FilePlus2 size={22} className="text-orange-500" strokeWidth={1.75} />
        <div className="font-display font-extrabold text-lg mt-3">Create from scratch</div>
        <p className="text-sm text-ink-600 mt-1">
          Build a brand-new product yourself. It goes to admin for review before going live.
        </p>
      </button>
    </div>
  );
}
```

- [ ] **Step 3: Render the flow on the new-product page**

Replace the body of `app/(seller)/seller/products/new/page.tsx` with:

```tsx
import { requireSeller } from "@/features/seller/auth";
import { NewProductFlow } from "@/features/seller/components/NewProductFlow";

export default async function NewSellerProductPage() {
  const auth = await requireSeller();
  if (!auth.ok) return null;
  return (
    <div className="space-y-5">
      <h1 className="font-display font-extrabold text-3xl tracking-tight">Add product</h1>
      <NewProductFlow />
    </div>
  );
}
```

- [ ] **Step 4: Typecheck + lint + build**

Run: `npm run typecheck && npm run lint && npm run build`
Expected: build succeeds (lint + type-check are build gates).

- [ ] **Step 5: Commit**

```bash
git add features/seller/components/TemplatePicker.tsx features/seller/components/NewProductFlow.tsx "app/(seller)/seller/products/new/page.tsx"
git commit -m "feat(catalog): seller chooser + template picker on add-product"
```

---

## Task 8: End-to-end test

**Files:**
- Create: `tests/e2e/catalog-templates.spec.ts`

Follows the existing suite's style (`tests/e2e/seller.spec.ts`, `api-guards.spec.ts`): storage-state auth + API/route-level assertions. The dev server auto-starts via `playwright.config.ts` `webServer`.

- [ ] **Step 1: Write the test**

Create `tests/e2e/catalog-templates.spec.ts`:

```ts
import { expect, test } from "@playwright/test";
import { storageStatePath } from "./helpers/auth";

test.describe("seller catalog picker", () => {
  test.use({ storageState: storageStatePath("seller") });

  test("add-product page renders the chooser", async ({ page }) => {
    const res = await page.goto("/seller/products/new");
    expect(res?.ok()).toBeTruthy();
    await expect(page).not.toHaveURL(/\/login/);
    await expect(page.getByText("Pick from catalog")).toBeVisible();
    await expect(page.getByText("Create from scratch")).toBeVisible();
  });

  test("catalog API returns templates first", async ({ request }) => {
    const res = await request.get("/api/seller/catalog");
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(Array.isArray(body.items)).toBe(true);
    // Curated templates must sort before non-templates: no false followed by a true.
    const flags = body.items.map((t: { is_catalog_template: boolean }) => t.is_catalog_template);
    const firstFalse = flags.indexOf(false);
    if (firstFalse !== -1) {
      expect(flags.slice(firstFalse).every((f: boolean) => f === false)).toBe(true);
    }
  });
});

test.describe("catalog API is seller-gated", () => {
  test("anonymous is rejected", async ({ request }) => {
    const res = await request.get("/api/seller/catalog", { headers: {} });
    // No seller storage state on this request context → guard denies.
    expect([401, 403]).toContain(res.status());
  });
});

test.describe("admin catalog toggle", () => {
  test.use({ storageState: storageStatePath("admin") });

  test("toggle endpoint rejects a non-approved product with 400", async ({ request }) => {
    // Non-existent / unapproved id → not_found(404) or not_approved(400); never 200.
    const res = await request.post("/api/admin/products/00000000-0000-0000-0000-000000000000/catalog", {
      data: { on: true }
    });
    expect([400, 404]).toContain(res.status());
  });
});
```

> **Note for the worker:** confirm `storageStatePath` accepts `"admin"` by checking `tests/e2e/helpers/auth.ts`. If the admin role key differs, use the matching key (the file enumerates available roles).

- [ ] **Step 2: Run the new test**

Run: `npx playwright test tests/e2e/catalog-templates.spec.ts`
Expected: all tests pass. (If the anonymous-context test is awkward with shared storage state, the worker may split it into its own no-storage context — the key assertion is templates-sort-first + admin-toggle-guard.)

- [ ] **Step 3: Commit**

```bash
git add tests/e2e/catalog-templates.spec.ts
git commit -m "test(catalog): e2e for picker, catalog API sort, admin toggle guard"
```

---

## Task 9: Full verification + manual smoke

- [ ] **Step 1: Full gate**

Run: `npm run typecheck && npm run lint && npm run build`
Expected: all pass.

- [ ] **Step 2: Full e2e**

Run: `npm run test:e2e`
Expected: existing suite + the new spec pass.

- [ ] **Step 3: Manual smoke (record results)**

1. As **admin**: open `/admin/products?status=approved`, click **Add to catalog** on a product → it stays (refresh) and the button flips to **Remove from catalog**.
2. As **seller**: open `/seller/products/new` → **Pick from catalog** → the promoted product shows a `CATALOG` chip at the top → click it → form is pre-filled (name, HSN, images), price/stock empty → fill price + stock + SKU → **Submit for review** → it appears under `/seller/products` as pending.
3. As **admin**: approve it → it goes live.
4. As **seller**: `/seller/products/new` → **Create from scratch** still works with a blank form.

- [ ] **Step 4: Final commit (if any stragglers)**

```bash
git add -A -- ':!playwright.live.config.ts'
git commit -m "chore(catalog): finalize catalog template listings" || echo "nothing to finalize"
```

---

## Self-review notes

- **Spec coverage:** flag/index (Task 1), admin promote action + guard (Tasks 2-4), curated-first picker with fallback (Task 5 query `order is_catalog_template desc, name`), prefill incl. HSN-editable + SKU/channel not copied (Task 6), two-path chooser (Task 7), images copied as URLs (no re-upload — Task 6 seeds `images` directly), approval unchanged (create path untouched — verified: `NewProductFlow` → `ProductForm` → existing `POST /api/seller/products`), testing (Tasks 8-9). All spec sections map to a task.
- **Type consistency:** `CatalogTemplate` (Task 5) is the single shape used by `listCatalogTemplates`, the API, `TemplatePicker`, `NewProductFlow`, and `ProductForm.template`. `setCatalogTemplate` return type is consistent between server (Task 2) and route (Task 3).
- **No placeholders:** every code step is complete and copy-pasteable. The only flagged unknown is the admin storage-state key in Task 8, with an explicit instruction to verify it in `helpers/auth.ts`.
