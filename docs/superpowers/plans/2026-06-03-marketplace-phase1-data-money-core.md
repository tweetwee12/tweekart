# Marketplace Phase 1 — B2C Data + Money Core Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lay the additive data + money foundation for the product-centric marketplace — `catalog_products` + `offers` tables, the effective-offer (lowest in-stock) resolver, read models, and B2C order RPC v2s that buy a *product* and resolve the lowest in-stock offer — **without changing anything user-facing or breaking the live app.**

**Architecture:** Everything in this phase is **additive**. New tables and new RPC functions (`*_v2`) are created alongside the existing `products`-based ones. The old `products` table, the live storefront, cart, and existing RPCs are untouched and keep working. Nothing is dropped and no data is reset in Phase 1 — the cutover (switching the storefront/cart to the new model, the greenfield reset, repointing) happens in Phase 4. B2B stays entirely on `products`/`b2b_price_tiers` (out of scope here). Spec: `docs/superpowers/specs/2026-06-03-marketplace-catalog-offers-design.md`.

**Tech Stack:** Next.js 15 App Router, React 19, TypeScript, Supabase (Postgres + RLS). Migrations applied via the `_dbtools` runner (reads gitignored `_dbtools/conn.json`; pattern: `_dbtools/apply-016.mjs`). Per-task gates: `npm run typecheck`; DB tasks verified by the `_dbtools` runner; RPCs verified by a rolled-back dry-run. No unit-test runner exists.

---

## Repo conventions the worker MUST follow

- **Migrations are NOT auto-applied.** Create the `.sql` in `lib/supabase/migrations/`, mirror canonical columns into `lib/supabase/schema.sql`, and apply via a one-off `_dbtools/apply-0NN.mjs` runner (copy the shape of `_dbtools/apply-016.mjs`). `_dbtools/` is gitignored — runner scripts are NOT committed.
- **GST is inclusive.** Order math copies the canonical tax-inclusive logic from `006_tax_inclusive.sql` (and `014_buy_now.sql` for buy-now). Displayed price = what the customer pays; GST is *extracted*, never added. The `c_*` constants in the RPCs must stay equal to `lib/pricing.ts` (`FREE_DELIVERY_THRESHOLD=999`, `DELIVERY_FEE=49`, `GST_RATE=0.18`, `COD_MAX=30000`).
- **Three Supabase clients.** Server reads use `supabaseServer()` (RLS). RLS is disabled DB-wide (`schema.sql` disables it on every table), so cross-seller reads work; authz lives in the service/guard layer.
- **Additive only this phase.** Do NOT drop `products`, do NOT alter existing RPCs, do NOT change any page/route/query that currently reads `products`. New functions are suffixed `_v2`.
- **Do NOT push.** Commit locally only; the user controls deploys.
- **No unit-test runner.** Verification = the exact `_dbtools`/`npm run typecheck` commands in each task.

## File structure

**Create**
- `lib/supabase/migrations/017_catalog_offers.sql` — `catalog_products` + `offers` tables + indexes; nullable `cart_items.catalog_product_id`
- `lib/supabase/migrations/018_effective_offer.sql` — `catalog_effective_offer` SQL function (lowest in-stock B2C offer per catalog product)
- `lib/supabase/migrations/019_place_order_v2.sql` — B2C cart checkout against offers
- `lib/supabase/migrations/020_place_buy_now_order_v2.sql` — single-product buy-now against offers
- `_dbtools/apply-017.mjs` … `apply-020.mjs` — apply+verify runners (gitignored)
- `features/catalog/types.ts` — `CatalogProduct`, `Offer`, `CatalogListItem`
- `features/catalog/server.ts` — read helpers (`getCatalogProductBySlug`, `listCatalogProductsForStorefront`)

**Modify**
- `lib/supabase/schema.sql` — canonical mirror of the new tables/columns/indexes

---

## Task 1: Migration 017 — `catalog_products` + `offers` tables

**Files:**
- Create: `lib/supabase/migrations/017_catalog_offers.sql`
- Create: `_dbtools/apply-017.mjs`
- Modify: `lib/supabase/schema.sql` (add the two tables + indexes after the `products` block, near line 125)

- [ ] **Step 1: Write the migration**

Create `lib/supabase/migrations/017_catalog_offers.sql`:

```sql
-- Marketplace Phase 1: canonical catalog products + seller offers (B2C).
-- ADDITIVE — does not touch products/orders/cart behavior. Idempotent.
--
-- catalog_products: one canonical row per product PER CONDITION (admin-owned,
--   one HSN per product, shared by all sellers). offers: a seller's B2C terms
--   (price/stock/sku) attached to a catalog product; lowest in-stock offer wins
--   at checkout (resolved by the place_*_v2 RPCs). B2B is out of scope here.

create table if not exists catalog_products (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  description text,
  condition product_condition not null,            -- existing enum: 'new' | 'refurbished'
  images text[] not null default '{}',
  specs jsonb not null default '{}',
  processor text,
  brand_id uuid references brands(id),
  category_id uuid references categories(id),
  hsn_code text,                                   -- one HSN per product; sellers cannot override
  rating_avg numeric(3,2) not null default 0,
  rating_count int not null default 0,
  review_count int not null default 0,
  approval_status approval_status not null default 'approved',  -- existing enum: pending|approved|rejected
  rejection_reason text,
  active boolean not null default true,
  proposed_by_seller_id uuid,                      -- null when admin-created
  created_at timestamptz not null default now()
);

create table if not exists offers (
  id uuid primary key default gen_random_uuid(),
  catalog_product_id uuid not null references catalog_products(id) on delete cascade,
  seller_id uuid not null,
  price int not null,
  mrp int not null,
  stock int not null default 0,
  sku text,
  cod_available boolean not null default true,
  free_delivery boolean not null default false,
  delivery_eta_days int,
  approval_status approval_status not null default 'pending',
  rejection_reason text,
  visible boolean not null default true,
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  unique (catalog_product_id, seller_id)
);

create index if not exists idx_catalog_products_live
  on catalog_products (approval_status, active);
create index if not exists idx_catalog_products_category on catalog_products (category_id);
create index if not exists idx_catalog_products_brand on catalog_products (brand_id);
create index if not exists idx_offers_by_product
  on offers (catalog_product_id, approval_status, visible, price);
create index if not exists idx_offers_by_seller on offers (seller_id, approval_status);

-- Additive: B2C cart will reference a catalog product (Phase 4 flips the app to use it).
alter table cart_items add column if not exists catalog_product_id uuid references catalog_products(id);
```

- [ ] **Step 2: Mirror into the canonical schema**

In `lib/supabase/schema.sql`, immediately after the `products` indexes (around line 124, after `idx_products_catalog`), paste the two `create table` blocks and the five `create index` lines from Step 1 (the `catalog_products`, `offers`, and their indexes). Also add, next to the existing `cart_items` table definition, the column:

```sql
  catalog_product_id uuid references catalog_products(id),  -- B2C marketplace (migration 017)
```

(Find the `create table ... cart_items` block in schema.sql and add that column inside it. Keep the migration and schema.sql definitions identical.)

- [ ] **Step 3: Write the apply+verify runner**

Create `_dbtools/apply-017.mjs` (copy `_dbtools/apply-016.mjs`'s structure):

```js
// One-off: apply migration 017_catalog_offers.sql, then verify the tables + index.
import pg from "pg";
import { readFileSync } from "node:fs";

const conn = JSON.parse(readFileSync(new URL("./conn.json", import.meta.url)));
const sql = readFileSync(new URL("../lib/supabase/migrations/017_catalog_offers.sql", import.meta.url), "utf8");

const c = new pg.Client(conn);
await c.connect();
await c.query(sql);

const { rows: tables } = await c.query(`
  select table_name from information_schema.tables
  where table_schema = 'public' and table_name in ('catalog_products','offers')
  order by table_name
`);
const { rows: col } = await c.query(`
  select 1 from information_schema.columns
  where table_schema='public' and table_name='cart_items' and column_name='catalog_product_id'
`);
console.log("=== new tables ==="); console.table(tables);
const ok = tables.length === 2 && col.length === 1;
console.log(ok ? "RESULT: ✅ 017 applied — catalog_products, offers, cart_items.catalog_product_id present."
               : "RESULT: ❌ 017 incomplete.");
await c.end();
```

- [ ] **Step 4: Apply and verify**

Run: `node _dbtools/apply-017.mjs`
Expected: the table prints `catalog_products` and `offers`, then `RESULT: ✅ 017 applied — …`.

- [ ] **Step 5: Confirm PostgREST sees the tables**

Run:
```bash
node -e "import('@supabase/supabase-js').then(async ({createClient})=>{const fs=await import('node:fs');const env=Object.fromEntries(fs.readFileSync('.env.local','utf8').split(/\r?\n/).filter(l=>l&&!l.startsWith('#')&&l.includes('=')).map(l=>{const i=l.indexOf('=');return[l.slice(0,i).trim(),l.slice(i+1).trim()];}));const sb=createClient(env.NEXT_PUBLIC_SUPABASE_URL,env.NEXT_PUBLIC_SUPABASE_ANON_KEY);const r=await sb.from('offers').select('id').limit(1);console.log('error:',r.error?.message??'none (ok)');});"
```
Expected: `error: none (ok)`

- [ ] **Step 6: Commit**

```bash
git add lib/supabase/migrations/017_catalog_offers.sql lib/supabase/schema.sql
git commit -m "feat(marketplace): catalog_products + offers tables (017, additive)"
```

---

## Task 2: Migration 018 — effective-offer resolver

**Files:**
- Create: `lib/supabase/migrations/018_effective_offer.sql`
- Create: `_dbtools/apply-018.mjs`
- Modify: `lib/supabase/schema.sql` (append the function near the other functions, end of file)

- [ ] **Step 1: Write the function**

Create `lib/supabase/migrations/018_effective_offer.sql`:

```sql
-- Effective B2C offer per catalog product = the cheapest offer that is
-- approved + visible + in stock. Ties broken by created_at asc (stable).
-- Returns one row per catalog product that currently has a live offer.
-- Idempotent (CREATE OR REPLACE).

create or replace function catalog_effective_offers()
returns table (
  catalog_product_id uuid,
  offer_id uuid,
  seller_id uuid,
  price int,
  mrp int,
  seller_count int
)
language sql
stable
as $$
  select distinct on (o.catalog_product_id)
         o.catalog_product_id,
         o.id   as offer_id,
         o.seller_id,
         o.price,
         o.mrp,
         (select count(*) from offers o2
            where o2.catalog_product_id = o.catalog_product_id
              and o2.approval_status = 'approved' and o2.visible = true and o2.stock > 0
         )::int as seller_count
    from offers o
   where o.approval_status = 'approved' and o.visible = true and o.stock > 0
   order by o.catalog_product_id, o.price asc, o.created_at asc;
$$;
```

- [ ] **Step 2: Mirror into schema.sql**

Append the same `create or replace function catalog_effective_offers() …` block to the end of `lib/supabase/schema.sql` (alongside the other function definitions).

- [ ] **Step 3: Write the runner**

Create `_dbtools/apply-018.mjs` (copy `apply-017.mjs`, change the file URL to `018_effective_offer.sql`, and verify with):

```js
const { rows } = await c.query("select proname from pg_proc where proname = 'catalog_effective_offers'");
console.log(rows.length === 1 ? "RESULT: ✅ 018 applied — catalog_effective_offers() present."
                              : "RESULT: ❌ 018 missing function.");
```
(Keep the same connect/readFileSync/query(sql) preamble as `apply-017.mjs`, just swap the migration filename and the verification query.)

- [ ] **Step 4: Apply and verify**

Run: `node _dbtools/apply-018.mjs`
Expected: `RESULT: ✅ 018 applied — catalog_effective_offers() present.`

- [ ] **Step 5: Commit**

```bash
git add lib/supabase/migrations/018_effective_offer.sql lib/supabase/schema.sql
git commit -m "feat(marketplace): catalog_effective_offers() resolver (018)"
```

---

## Task 3: Read models — `features/catalog`

**Files:**
- Create: `features/catalog/types.ts`
- Create: `features/catalog/server.ts`

- [ ] **Step 1: Types**

Create `features/catalog/types.ts`:

```ts
// Marketplace read models. CatalogProduct = canonical product (admin-owned);
// Offer = a seller's B2C terms; CatalogListItem = a catalog product joined to
// its effective (lowest in-stock) offer for storefront cards/pages.
export type CatalogProduct = {
  id: string;
  slug: string;
  name: string;
  description: string;
  condition: "new" | "refurbished";
  images: string[];
  specs: Record<string, string>;
  processor: string | null;
  brand_slug: string;
  category_slug: string;
  hsn_code: string | null;
  rating_avg: number;
  rating_count: number;
  review_count: number;
};

export type Offer = {
  id: string;
  catalog_product_id: string;
  seller_id: string;
  price: number;
  mrp: number;
  stock: number;
  sku: string | null;
  cod_available: boolean;
  free_delivery: boolean;
  delivery_eta_days: number | null;
  approval_status: "pending" | "approved" | "rejected";
  visible: boolean;
};

// A catalog product plus its effective offer (the lowest in-stock price shown
// on the storefront). seller_count powers the "available from N sellers" note.
export type CatalogListItem = CatalogProduct & {
  price: number;          // effective (lowest in-stock) offer price
  mrp: number;            // that offer's MRP
  discount_pct: number | null;
  seller_count: number;
};
```

- [ ] **Step 2: Read server (read-only; not yet wired to any page)**

Create `features/catalog/server.ts`:

```ts
import "server-only";
import { supabaseServer } from "@/lib/supabase/server";
import type { CatalogListItem, CatalogProduct } from "./types";

// Floor (not round) — matches features/products/queries.ts mapRow convention.
function discountPct(mrp: number, price: number): number | null {
  return mrp > price ? Math.floor(((mrp - price) / mrp) * 100) : null;
}

const CP_SELECT = `
  id, slug, name, description, condition, images, specs, processor,
  hsn_code, rating_avg, rating_count, review_count,
  brand:brands(slug), category:categories(slug)
`;

type CpRow = Omit<CatalogProduct, "brand_slug" | "category_slug"> & {
  brand: { slug: string } | null;
  category: { slug: string } | null;
};

function mapCp(r: CpRow): CatalogProduct {
  return {
    ...r,
    description: r.description ?? "",
    processor: r.processor ?? null,
    hsn_code: r.hsn_code ?? null,
    images: r.images ?? [],
    specs: r.specs ?? {},
    brand_slug: r.brand?.slug ?? "",
    category_slug: r.category?.slug ?? ""
  };
}

// Storefront list: catalog products that are approved + active AND have a live
// (lowest in-stock) offer, joined to that offer's price. Returns marketplace cards.
export async function listCatalogProductsForStorefront(): Promise<CatalogListItem[]> {
  const sb = await supabaseServer();
  const { data: eff, error: effErr } = await sb.rpc("catalog_effective_offers");
  if (effErr) throw effErr;
  const rows = (eff ?? []) as { catalog_product_id: string; price: number; mrp: number; seller_count: number }[];
  if (rows.length === 0) return [];
  const byId = new Map(rows.map(r => [r.catalog_product_id, r]));

  const { data, error } = await sb
    .from("catalog_products")
    .select(CP_SELECT)
    .eq("approval_status", "approved")
    .eq("active", true)
    .in("id", [...byId.keys()]);
  if (error) throw error;

  return ((data ?? []) as unknown as CpRow[]).map(row => {
    const cp = mapCp(row);
    const e = byId.get(cp.id)!;
    return { ...cp, price: e.price, mrp: e.mrp, discount_pct: discountPct(e.mrp, e.price), seller_count: e.seller_count };
  });
}

// Single catalog product by slug (storefront product page). Returns null if not
// approved/active or has no live offer. The page renders the effective price.
export async function getCatalogProductBySlug(slug: string): Promise<CatalogListItem | null> {
  const sb = await supabaseServer();
  const { data, error } = await sb.from("catalog_products").select(CP_SELECT).eq("slug", slug).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const cp = mapCp(data as unknown as CpRow);

  const { data: eff } = await sb.rpc("catalog_effective_offers");
  const e = ((eff ?? []) as { catalog_product_id: string; price: number; mrp: number; seller_count: number }[])
    .find(r => r.catalog_product_id === cp.id);
  if (!e) return null; // no live offer → not buyable → treat as 404 by caller
  return { ...cp, price: e.price, mrp: e.mrp, discount_pct: discountPct(e.mrp, e.price), seller_count: e.seller_count };
}
```

- [ ] **Step 3: Typecheck**

Run: `npm run typecheck`
Expected: no errors. (These modules are not imported anywhere yet — they only need to compile.)

- [ ] **Step 4: Commit**

```bash
git add features/catalog/types.ts features/catalog/server.ts
git commit -m "feat(marketplace): catalog read models + effective-offer queries"
```

---

## Task 4: Migration 019 — `place_order_v2` (B2C cart against offers)

**Files:**
- Create: `lib/supabase/migrations/019_place_order_v2.sql`
- Create: `_dbtools/apply-019.mjs`

This is `place_order` from `006_tax_inclusive.sql` with **one** structural change: lines are keyed by `cart_items.catalog_product_id`, and for each line the RPC **resolves and locks the lowest in-stock approved/visible offer** for that catalog product, then prices/decrements **that offer**. Everything else — the coupon block (006 lines 101-141), the tax-inclusive totals block (006 lines 143-159), COD checks, order-number generation, `orders` insert, coupon redemption, cart clear, and return shape — is **copied verbatim from `006_tax_inclusive.sql`**.

- [ ] **Step 1: Write the migration**

Create `lib/supabase/migrations/019_place_order_v2.sql`. Start from a copy of the `place_order` body in `006_tax_inclusive.sql` and apply exactly these changes:

1. Rename the function to `place_order_v2` (same parameters as `place_order`).
2. Replace the lock + line-loop (006 lines 61-97) with the offer-resolving version below. Add the declares `v_offer_id uuid;` and `v_seller_id uuid;`.
3. In the line loop, build each `v_items_json` element with the resolved `offer_id`, `seller_id`, and the **offer's** price/name. Pull `name`/`images`/`condition`/`brand` from the **catalog_products** row (joined), since offers don't carry descriptive fields.
4. Replace the `order_items` insert's `product_id` column with `offer_id` (see Step 1a), and the stock `update products …` (006 lines 190-193) with the offer-stock update below.

Lock + loop (replaces 006 lines 61-97):

```sql
  -- Resolve each cart line to the lowest in-stock B2C offer and lock that offer row.
  for v_item in
    select ci.catalog_product_id, ci.qty,
           cp.name, cp.images, cp.condition,
           (select b.name from brands b where b.id = cp.brand_id) as brand_name
      from cart_items ci
      join catalog_products cp on cp.id = ci.catalog_product_id
     where ci.cart_id = v_cart_id and ci.catalog_product_id is not null
     order by ci.catalog_product_id
  loop
    if v_item.catalog_product_id is null then continue; end if;

    -- Cheapest live offer for this product, locked so a concurrent order can't steal stock.
    select o.id, o.seller_id, o.price, o.stock
      into v_offer_id, v_seller_id, v_price, v_stock
      from offers o
     where o.catalog_product_id = v_item.catalog_product_id
       and o.approval_status = 'approved' and o.visible = true and o.stock > 0
     order by o.price asc, o.created_at asc
     limit 1
     for update of o;

    if not found then raise exception 'unavailable:%', v_item.catalog_product_id; end if;
    if v_stock < v_item.qty then raise exception 'insufficient_stock:%', v_item.catalog_product_id; end if;
    if (select cod_available from offers where id = v_offer_id) = false then v_all_cod := false; end if;

    v_subtotal := v_subtotal + (v_price * v_item.qty);
    v_items_json := v_items_json || jsonb_build_object(
      'offer_id',   v_offer_id,
      'seller_id',  v_seller_id,
      'qty',        v_item.qty,
      'unit_price', v_price,
      'line_total', v_price * v_item.qty,
      'name',       v_item.name,
      'brand',      v_item.brand_name,
      'condition',  v_item.condition::text,
      'image',      coalesce((v_item.images)[1], null)
    );
  end loop;
```

Declares to add (with the other `declare`s): `v_offer_id uuid;  v_seller_id uuid;  v_price int;  v_stock int;`
(`v_price`/`v_stock` are new locals here; the 006 cart version didn't declare them — add them.)

order_items insert (replaces 006 lines 178-188) — keys by `offer_id` (see Step 1a for the column):

```sql
  insert into order_items (order_id, offer_id, seller_id, name, brand, condition, image, unit_price, qty, line_total)
  select v_order_id,
         (it->>'offer_id')::uuid,
         (it->>'seller_id')::uuid,
         it->>'name',
         it->>'brand',
         (it->>'condition')::product_condition,
         it->>'image',
         (it->>'unit_price')::int,
         (it->>'qty')::int,
         (it->>'line_total')::int
    from jsonb_array_elements(v_items_json) it;
```

Stock decrement (replaces 006 lines 190-193):

```sql
  update offers o
     set stock = o.stock - (it->>'qty')::int
    from jsonb_array_elements(v_items_json) it
   where o.id = (it->>'offer_id')::uuid;
```

Everything else (coupon block, totals, COD, order insert, coupon redemption, `delete from cart_items`, `update carts`, return) is copied verbatim from `006_tax_inclusive.sql`'s `place_order`.

- [ ] **Step 1a: Make `order_items` accept offers (additive columns)**

`order_items` currently has `product_id`. Add nullable offer columns at the top of `019_place_order_v2.sql` (before the function), so v2 can write them without disturbing the existing `product_id` path:

```sql
alter table order_items add column if not exists offer_id uuid;
alter table order_items add column if not exists seller_id uuid;
```
Mirror these two `alter table` lines into `lib/supabase/schema.sql` on the `order_items` table (as nullable columns with a `-- marketplace v2 (019)` comment).

- [ ] **Step 2: Write the runner**

Create `_dbtools/apply-019.mjs` (copy `apply-017.mjs`'s preamble, file URL `019_place_order_v2.sql`), verifying:

```js
const { rows } = await c.query("select proname from pg_proc where proname = 'place_order_v2'");
console.log(rows.length === 1 ? "RESULT: ✅ 019 applied — place_order_v2 present."
                              : "RESULT: ❌ 019 missing function.");
```

- [ ] **Step 3: Apply**

Run: `node _dbtools/apply-019.mjs`
Expected: `RESULT: ✅ 019 applied — place_order_v2 present.`

- [ ] **Step 4: Commit**

```bash
git add lib/supabase/migrations/019_place_order_v2.sql lib/supabase/schema.sql
git commit -m "feat(marketplace): place_order_v2 resolves lowest in-stock offer (019)"
```

---

## Task 5: Migration 020 — `place_buy_now_order_v2`

**Files:**
- Create: `lib/supabase/migrations/020_place_buy_now_order_v2.sql`
- Create: `_dbtools/apply-020.mjs`

This is `place_buy_now_order` from `014_buy_now.sql` with the single product lock (014 lines 72-104) replaced by resolving the lowest in-stock offer for a **catalog product**.

- [ ] **Step 1: Write the migration**

Create `lib/supabase/migrations/020_place_buy_now_order_v2.sql`. Copy the `place_buy_now_order` body from `014_buy_now.sql` and apply these changes:

1. Rename to `place_buy_now_order_v2`; change the parameter `p_product_id uuid` to `p_catalog_product_id uuid`. Add declares `v_offer_id uuid; v_seller_id uuid;`.
2. Replace the lock + validation (014 lines 72-104) with:

```sql
  -- 1) Resolve + lock the lowest in-stock B2C offer for this catalog product.
  select o.id, o.seller_id, o.price, o.stock, o.cod_available,
         cp.name, cp.images, cp.condition,
         (select b.name from brands b where b.id = cp.brand_id)
    into v_offer_id, v_seller_id, v_price, v_stock, v_cod,
         v_name, v_images, v_condition, v_brand_name
    from offers o
    join catalog_products cp on cp.id = o.catalog_product_id
   where o.catalog_product_id = p_catalog_product_id
     and o.approval_status = 'approved' and o.visible = true and o.stock > 0
     and cp.approval_status = 'approved' and cp.active = true
   order by o.price asc, o.created_at asc
   limit 1
   for update of o;

  if not found then raise exception 'unavailable:%', p_catalog_product_id; end if;

  -- 2) Clamp qty to [1, stock].
  v_qty := greatest(1, coalesce(p_qty, 1));
  if v_stock < v_qty then raise exception 'insufficient_stock:%', p_catalog_product_id; end if;
  if v_cod = false then v_all_cod := false; end if;

  v_subtotal := v_price * v_qty;
  v_items_json := jsonb_build_array(jsonb_build_object(
    'offer_id',   v_offer_id,
    'seller_id',  v_seller_id,
    'qty',        v_qty,
    'unit_price', v_price,
    'line_total', v_price * v_qty,
    'name',       v_name,
    'brand',      v_brand_name,
    'condition',  v_condition::text,
    'image',      coalesce(v_images[1], null)
  ));
```

3. Remove the now-unused `v_b2c`/`v_approval`/`v_visible` declares (replaced by the join filter); keep `v_price/v_stock/v_cod/v_name/v_images/v_condition/v_brand_name`. Add `v_offer_id uuid; v_seller_id uuid;`.
4. Replace the `order_items` insert (014 lines 188-198) with the **offer-keyed** insert from Task 4 Step 1 (same `offer_id, seller_id, …` column list).
5. Replace the stock decrement (014 line 201) with: `update offers set stock = stock - v_qty where id = v_offer_id;`

The coupon block, tax-inclusive totals, COD checks, order-number, `orders` insert, coupon redemption, and return shape are copied verbatim from `014_buy_now.sql`.

- [ ] **Step 2: Runner**

Create `_dbtools/apply-020.mjs` (copy `apply-017.mjs`, file URL `020_place_buy_now_order_v2.sql`), verifying `place_buy_now_order_v2` exists in `pg_proc` (same pattern as Task 4 Step 2).

- [ ] **Step 3: Apply**

Run: `node _dbtools/apply-020.mjs`
Expected: `RESULT: ✅ 020 applied — place_buy_now_order_v2 present.`

- [ ] **Step 4: Commit**

```bash
git add lib/supabase/migrations/020_place_buy_now_order_v2.sql lib/supabase/schema.sql
git commit -m "feat(marketplace): place_buy_now_order_v2 against offers (020)"
```

---

## Task 6: Rolled-back dry-run verification

**Files:**
- Create: `_dbtools/dryrun-marketplace-v2.mjs` (gitignored; not committed)

Proves the v2 RPCs resolve the lowest in-stock offer, decrement THAT offer, and produce GST-inclusive totals identical to the canonical math — all inside a transaction that is **rolled back** so prod data is untouched.

- [ ] **Step 1: Write the dry-run harness**

Create `_dbtools/dryrun-marketplace-v2.mjs`:

```js
// Rolled-back dry-run for place_buy_now_order_v2: insert a temp catalog product
// with TWO offers (₹1000 and ₹800, both in stock), call the RPC, and assert it
// picked the ₹800 offer, decremented only that offer, and returned GST-inclusive
// totals. ROLLBACK at the end — nothing persists.
import pg from "pg";
import { readFileSync } from "node:fs";
const conn = JSON.parse(readFileSync(new URL("./conn.json", import.meta.url)));
const c = new pg.Client(conn);
await c.connect();
await c.query("begin");
try {
  // A real user + address are needed; reuse the seeded customer.
  const { rows: u } = await c.query(
    "select id from auth.users where email = 'customer@tweekart.test' limit 1");
  const userId = u[0].id;
  const { rows: addr } = await c.query(
    "insert into addresses (user_id, name, phone, line1, city, state, pincode) " +
    "values ($1,'T','9999999999','L','C','S','700001') returning id", [userId]);
  const addressId = addr[0].id;

  const { rows: cp } = await c.query(
    "insert into catalog_products (slug,name,condition,approval_status,active) " +
    "values ('dryrun-x','Dryrun X','new','approved',true) returning id");
  const cpId = cp[0].id;
  const { rows: lo } = await c.query(
    "insert into offers (catalog_product_id,seller_id,price,mrp,stock,approval_status,visible) " +
    "values ($1,$2,800,1000,5,'approved',true) returning id", [cpId, userId]);
  await c.query(
    "insert into offers (catalog_product_id,seller_id,price,mrp,stock,approval_status,visible) " +
    "values ($1,gen_random_uuid(),1000,1000,5,'approved',true)", [cpId]);

  const { rows: res } = await c.query(
    "select place_buy_now_order_v2($1,$2,$3,$4,$5,$6) as r",
    [userId, cpId, 2, addressId, JSON.stringify({ city: "C" }), "prepaid"]);
  const r = res[0].r;
  const { rows: oi } = await c.query(
    "select offer_id, unit_price, qty from order_items where order_id = $1", [r.order_id]);
  const { rows: st } = await c.query("select id, stock from offers where catalog_product_id = $1", [cpId]);

  const pickedLowest = oi[0].offer_id === lo[0].id && oi[0].unit_price === 800;
  const gstOk = r.subtotal === 1600 && r.tax === Math.round((1600 * 0.18) / 1.18) && r.total === 1600;
  const stockOk = st.find(s => s.id === lo[0].id).stock === 3; // 5 - 2
  console.log({ pickedLowest, gstOk, stockOk, returned: r });
  console.log(pickedLowest && gstOk && stockOk
    ? "RESULT: ✅ v2 picks lowest offer, GST-inclusive totals correct, only that offer decremented."
    : "RESULT: ❌ dry-run assertion failed — inspect output above.");
} finally {
  await c.query("rollback");
  await c.end();
}
```

- [ ] **Step 2: Run the dry-run**

Run: `node _dbtools/dryrun-marketplace-v2.mjs`
Expected: `RESULT: ✅ v2 picks lowest offer, GST-inclusive totals correct, only that offer decremented.`
If it fails, fix the RPC (migration 019/020), re-apply with the runner, and re-run — do NOT loosen the assertions.

- [ ] **Step 3: Final typecheck + commit marker**

Run: `npm run typecheck` (expected: clean — no app code changed in this task).
The dry-run script is gitignored; nothing to commit here unless the RPC migrations were fixed (commit those if so):

```bash
git add lib/supabase/migrations/ lib/supabase/schema.sql
git commit -m "fix(marketplace): dry-run corrections to v2 order RPCs" || echo "nothing to fix"
```

---

## Self-review notes

- **Spec coverage (Phase 1 only):** catalog_products + offers tables (Task 1) ✓; effective-offer/lowest-in-stock resolver (Task 2) ✓; read models for storefront (Task 3) ✓; offer is the buyable unit + lowest-offer resolution + offer-stock decrement + GST-inclusive math preserved (Tasks 4-5) ✓; dry-run verification per the order-RPC rule (Task 6) ✓. Phase-1 is intentionally **additive**: no storefront/cart wiring, no reset, no `products` drop, no B2B changes — those are Phases 2-4 and are out of scope here.
- **Type consistency:** `offers`/`catalog_products` columns match between migration 017 and `features/catalog/types.ts`. `place_order_v2`/`place_buy_now_order_v2` write `order_items.offer_id`+`seller_id` (added in Task 4 Step 1a) and read price from the resolved offer; both RPCs use the identical offer-resolution ordering (`price asc, created_at asc`) as `catalog_effective_offers()` (Task 2), so the dry-run's "picks lowest" assertion matches storefront display.
- **No placeholders:** the verbatim-copy instructions reference exact line ranges in `006_tax_inclusive.sql` / `014_buy_now.sql`; the offer-resolution deltas are shown in full SQL. The implementer must have those two migrations open while writing 019/020.
- **Deferred to later phases:** storefront/product-page/cart wiring + "available from N sellers" (Phase 4); admin catalog CRUD + queues (Phase 2); seller offer flows (Phase 3); greenfield reset + `products` drop + repointing live RPC calls from `place_order`→`place_order_v2` (Phase 4 cutover); reviews/wishlist repoint (Phase 4); B2B (separate track).
