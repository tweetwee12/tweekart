# Catalog Templates for Seller Listings — Design

**Date:** 2026-06-01
**Status:** Approved (design); pending implementation plan
**Approach:** A — flag on `products` (chosen over a dedicated templates table)

## Problem

Today, every seller product is authored from a blank form (`products` row, one
`seller_id` per row, manual entry of name/brand/category/HSN/images/specs). There
is no way for a seller to start from an existing, vetted product. We want an
Amazon-style **template prefill**: sellers pick an existing product to copy its
descriptive fields, then add only their own price/stock/condition. Admins curate
which products are offered as templates.

## What this is NOT

- **Not** a shared-catalog / multi-seller-per-product model. Each seller still
  gets their **own separate `products` row**. There is no shared product page
  with multiple seller offers.
- **Not** an approval-flow change. **Every** new seller listing still goes to
  `approval_status = 'pending'` and waits for admin approval, exactly as today.
  Templates only make the form faster to fill.
- **Not** a new templates table. A "template" is just an approved product with a
  flag set (Approach A).

## Decisions (from brainstorming)

| Question | Decision |
|---|---|
| Core model | Template prefill → **separate** seller product (not shared catalog) |
| Catalog source | **Curated first, fall back to all** approved products |
| Approval | **Everything needs approval** (no auto-approve for templates) |
| Catalog population | Admins **promote an existing approved product** ("Add to catalog") |
| Storage | **Flag on `products`** (`is_catalog_template`), no new table |

## Data model

New migration `lib/supabase/migrations/016_catalog_templates.sql` (idempotent;
NOT auto-applied — apply via `_dbtools` runner or Supabase CLI, per repo convention):

```sql
alter table products
  add column if not exists is_catalog_template boolean not null default false,
  add column if not exists catalog_promoted_at timestamptz;

create index if not exists idx_products_catalog
  on products (is_catalog_template, name)
  where is_catalog_template = true;
```

Canonical `lib/supabase/schema.sql` updated to match (columns + index).

A **template** = a product where `is_catalog_template = true`. Promoting sets the
flag and stamps `catalog_promoted_at`; un-promoting clears the flag. Only
`approval_status = 'approved'` products may be promoted.

Rationale for flag-over-copy: promoting does not snapshot anything — the template
*is* the product, so its name/HSN/images stay accurate. Sellers copy *from* it at
pick-time as a one-time prefill, never a live link.

## Components & data flow

### 1. Admin: promote / un-promote

- **UI:** an "Add to catalog" / "Remove from catalog" toggle on the admin product
  **edit** screen, and a row action on the admin products **list**. Enabled only
  when `approval_status = 'approved'`.
- **API:** `POST /api/admin/products/[id]/catalog` (admin-guarded via
  `requireAdmin()`), body `{ on: boolean }`. Returns `{ ok, is_catalog_template }`
  or `denyResponse(reason)`.
- **Server:** `setCatalogTemplate(productId, on)` in `features/admin/server.ts`,
  using `supabaseAdmin()` after the guard. Sets `is_catalog_template = on` and
  `catalog_promoted_at = on ? now() : null`. Rejects if the product is not
  approved.

### 2. Seller: template picker

- **Entry chooser** (`app/(seller)/seller/products/new/page.tsx`): two paths —
  **"Pick from catalog"** (opens picker) and **"Create from scratch"** (current
  blank `<ProductForm />`).
- **Component:** `features/seller/components/TemplatePicker.tsx` (client) — search
  box + results list.
- **API:** `GET /api/seller/catalog?q=...` (seller-guarded). Returns approved
  products, **sorted `is_catalog_template DESC, name`**, so curated templates are
  on top and all other approved products are the fallback below. Curated rows
  carry a `CATALOG` chip. Backed by `listCatalogTemplates(q)` in
  `features/seller/server.ts`. Each result returns: `id, name, brand, category,
  condition, hsn_code, images, specs, processor, is_catalog_template`.

### 3. Seller: prefill → create

- Selecting a template navigates to the form pre-filled via a new optional
  `template` prop on `ProductForm` (same shape as `existing` but **without**
  identity/price/stock and **without** flipping `isResubmit`). Initial draft state
  is seeded from `template` when there is no `existing`.

  | Copied from template | Seller fills fresh |
  |---|---|
  | name, brand, category, condition | price, mrp, stock |
  | hsn_code (editable), images, specs, processor | sku (seller-specific) |
  | | channel (b2c/b2b), b2b_moq |

- HSN is **prefilled but editable**. SKU and channel flags are **not** copied.
- Submit is an **unchanged** `POST /api/seller/products` → `createSellerProduct()`
  → new seller-owned row, `approval_status = 'pending'`. No change to the create
  API, validation, or approval flow.

## Edge cases

- **Images:** copied as the same public R2 URLs (read-only public bucket); no
  re-upload. Origin deletion does not GC R2 today, so copies keep working.
- **Template independence:** prefill is a one-time copy. Later changes to, or
  un-promotion of, the template do not affect existing seller listings.
- **Suspended sellers:** picker route and create route both sit behind
  `requireSeller()`; create already rejects `auth.suspended`. Picker is read-only.
- **Promote guard:** only `approval_status = 'approved'` products can be promoted.
- **Self-copy:** a seller copying any product (including their own) yields a new
  pending listing — allowed, no special-casing.

## Error handling

- Promote on a non-approved product → 400 `{ ok: false, reason: "not_approved" }`.
- Picker/create guard denials → `denyResponse(reason)` (401 unauthenticated /
  403 otherwise), per `lib/api-guard.ts`.
- Validation of the copied draft is unchanged: `validateProductDraft` still
  enforces required price/stock and HSN format (`^\d{4,8}$` when supplied).

## Testing

- **Migration `016`:** idempotent; verify columns + partial index via a
  `_dbtools` check script (same pattern as the 015 verification).
- **E2E (Playwright):** admin promotes an approved product → appears top of seller
  picker with `CATALOG` chip → seller picks → form prefilled (name/HSN/images),
  price/stock empty → seller fills price+stock+SKU → submit → listing `pending` →
  admin approves → live. Plus: un-promote removes it from the curated top (still
  searchable as fallback).
- **Unit:** the template→draft prefill helper; and that `validateProductDraft`
  still rejects a copied draft missing price/stock or with a malformed HSN.

## Files

**New**
- `lib/supabase/migrations/016_catalog_templates.sql`
- `features/seller/components/TemplatePicker.tsx`
- `app/api/seller/catalog/route.ts` (GET)
- `app/api/admin/products/[id]/catalog/route.ts` (POST)

**Edited**
- `lib/supabase/schema.sql` (canonical columns + index)
- `app/(seller)/seller/products/new/page.tsx` (two-path chooser)
- `features/seller/components/ProductForm.tsx` (`template` prop + seeding)
- `features/seller/server.ts` (`listCatalogTemplates`)
- `features/admin/server.ts` (`setCatalogTemplate`)
- admin product edit screen + admin products list (promote toggle/button)

## Out of scope (YAGNI)

- Shared multi-seller product pages / offers.
- Auto-approval of template-based listings.
- A dedicated abstract templates table or template-authoring UI.
- Re-hosting copied images under the new seller.
