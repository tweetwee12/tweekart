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
