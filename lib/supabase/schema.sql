-- Tweekart schema — full bootstrap, dependency-ordered so it runs top-to-bottom
-- against an empty `public` schema. Tables are minimal — extend with RLS as
-- production-ready. Auth: Supabase Auth; `user_id` columns hold auth.users.id.

-- =========================================================================
-- Enums.
-- =========================================================================

create type product_condition as enum ('new', 'refurbished');
create type approval_status as enum ('approved', 'pending', 'rejected');

create type order_status as enum (
  'pending_payment',     -- created, awaiting payment
  'placed',              -- payment captured OR COD confirmed
  'confirmed', 'packed', 'shipped', 'delivered',
  'cancelled', 'rejected'
);
create type payment_method as enum ('razorpay', 'cod');
create type payment_status as enum ('pending', 'paid', 'failed', 'refunded');

create type review_status as enum ('pending', 'approved', 'rejected');
create type coupon_kind as enum ('percent', 'flat', 'free_shipping');

create type coin_entry_type as enum ('earn', 'withdraw', 'adjustment', 'reversal');
-- 'pending' = order placed but not yet "eligible" (still in fulfillment /
-- unverified payment). 'confirmed' = credit is final. Withdrawals skip 'pending'.
create type coin_entry_status as enum ('pending', 'confirmed', 'rejected');
create type withdrawal_status as enum ('pending', 'approved', 'rejected', 'paid');

create type seller_app_status as enum ('pending', 'approved', 'rejected');
create type payout_status as enum ('pending', 'payable', 'processing', 'paid', 'failed');

create type b2b_order_status as enum (
  'verification_pending',     -- payment receipt uploaded, awaiting admin
  'payment_verified',         -- admin approved receipt, ready for fulfillment
  'rejected',                 -- admin rejected the receipt
  'confirmed', 'packed', 'shipped', 'delivered',
  'cancelled'
);

-- =========================================================================
-- Identity — thin profile shim over Supabase Auth.
-- =========================================================================

create table if not exists user_profiles (
  user_id uuid primary key,
  role text not null default 'customer',          -- customer | seller | agent | b2b_buyer | admin
  status text not null default 'active',          -- active | suspended | pending
  b2b_verified boolean not null default false,
  -- Per-buyer account manager — optional, UI falls back to a global default.
  -- Shape: { "name": "...", "email": "...", "phone": "..." }
  b2b_account_manager jsonb,
  created_at timestamptz not null default now()
);

-- =========================================================================
-- Catalog — brands, categories, products.
-- =========================================================================

create table if not exists brands (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  logo_url text
);

create table if not exists categories (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  icon text,
  category_tag text unique,  -- short admin-assigned tag (e.g. 'GPU') for the Product master sheet (migration 036)
  -- Platform commission for every product in this category, regardless of
  -- seller — there is no seller-level commission (migration 044). Admin-set
  -- via the Category management dashboard (/admin/categories).
  commission_pct numeric(5,2) not null default 12.00,
  -- Sub-category support (migration 048): null = top-level category, one
  -- level of nesting only (enforced by the admin UI, not this constraint).
  parent_id uuid references categories(id) on delete restrict,
  image_url text
);

create index if not exists idx_categories_parent on categories (parent_id);

-- Admin-configurable variant attributes per category, e.g. Garments ->
-- Color, Size. `values` is a curated list, not free text (migration 046).
create table if not exists category_attributes (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references categories(id) on delete cascade,
  name text not null,
  values text[] not null default '{}',
  position int not null default 0,
  created_at timestamptz not null default now(),
  unique (category_id, name)
);

create table if not exists products (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  brand_id uuid references brands(id),
  category_id uuid references categories(id),
  condition product_condition not null default 'new',
  price integer not null check (price >= 0),
  mrp integer not null check (mrp >= 0),
  stock integer not null default 0,
  images text[] not null default '{}',
  videos text[] not null default '{}',
  specs jsonb not null default '{}',
  processor text,
  rating_avg numeric(2,1) not null default 0,
  rating_count integer not null default 0,
  review_count integer not null default 0,
  cod_available boolean not null default true,
  free_delivery boolean not null default false,
  delivery_eta_days integer,
  approval_status approval_status not null default 'pending',
  visible boolean not null default false,
  -- Seller + rejection metadata.
  seller_id uuid,
  description text,
  rejection_reason text,
  rejected_at timestamptz,
  submitted_at timestamptz,
  -- Channel availability. A listing is exposed on the customer storefront
  -- iff b2c_available, and in the B2B portal iff b2b_available. Sellers pick
  -- one channel at create-time; admins can flip via the edit screen.
  b2c_available boolean not null default true,
  b2b_available boolean not null default false,
  b2b_moq integer,                                  -- minimum order qty for B2B
  -- Optional product identifiers captured at upload (migration 015).
  hsn_code text,                                    -- GST HSN code; shown on tax invoices
  sku text,                                         -- seller-facing stock keeping unit; internal only
  is_catalog_template boolean not null default false,  -- promoted by admin as a reusable template (migration 016)
  catalog_promoted_at timestamptz,                     -- when promoted; null when not a template
  product_code text unique,                            -- seller_code + category_tag + sequence, e.g. 'TK001-GPU-001' (migration 043)
  -- Variant groups (migration 051). Sibling LISTINGS of the same item in a
  -- different variation (size, capacity, pack…) — each with its own slug, price, stock and
  -- approval. Null = standalone product. Distinct from product_variants,
  -- which swaps options inside a single listing.
  variant_group_id uuid,                               -- shared across the family; null when standalone
  variant_label text,                                  -- what marks this member out, e.g. 'Grey'
  -- Shipping package (migration 056). The parcel this listing ships in, as the
  -- courier sees it. Dimensions matter independently of weight: billing is on
  -- max(actual, L*W*H/5000), so a light bulky box costs like a heavy one.
  -- Nullable = not stated yet (listings predating the migration).
  package_size text,                                   -- envelope|small|medium|large|extra_large|custom
  package_length_cm numeric(5,1),                      -- outer carton, cm (1–200)
  package_width_cm numeric(5,1),
  package_height_cm numeric(5,1),
  package_weight_kg numeric(6,3),                      -- actual weight, kg (0.01–50)
  -- Warranty (migration 058). Months of cover, collected for electronics and
  -- appliances only. null = never stated (pre-058, or a category that isn't
  -- asked); 0 = explicitly "No warranty". See lib/warranty.ts.
  warranty_months integer,                             -- 0–120
  created_at timestamptz not null default now()
);

create index if not exists idx_products_storefront
  on products (approval_status, visible, stock)
  where approval_status = 'approved'
    and visible = true
    and stock > 0
    and b2c_available = true;
create index if not exists idx_products_seller on products (seller_id, approval_status);
create index if not exists idx_products_catalog
  on products (is_catalog_template, name)
  where is_catalog_template = true;

-- One row per attribute combination a seller has listed for a product (e.g.
-- Color=Red, Size=M), each with its own image(s) and stock. price/mrp null
-- = inherit the parent product's. variant_key is a deterministic
-- serialization of `attributes` (sorted by name) computed in application
-- code — jsonb equality is order-sensitive, so it can't back a unique
-- constraint directly (migration 046).
create table if not exists product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id) on delete cascade,
  attributes jsonb not null default '{}',
  variant_key text not null,
  sku text,
  price integer,
  mrp integer,
  stock integer not null default 0,
  images text[] not null default '{}',
  created_at timestamptz not null default now(),
  unique (product_id, variant_key)
);
create index if not exists idx_product_variants_product on product_variants (product_id);

-- Stock movement history for products.stock, populated by a trigger
-- (log_stock_change, migration 038) rather than application code — see that
-- migration for why. Powers the Product master sheet's Opening/Sales/Add/
-- Closing columns via the product_stock_movement() reporting function.
-- variant_id (migration 046) is set when the row describes a specific
-- variant's movement rather than a non-variant product's.
create table if not exists stock_ledger (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id) on delete cascade,
  variant_id uuid references product_variants(id) on delete cascade,
  qty_delta integer not null,
  balance_after integer not null,
  change_type text not null check (change_type in ('sale', 'add', 'initial')),
  created_at timestamptz not null default now()
);
create index if not exists idx_stock_ledger_product on stock_ledger (product_id, created_at desc);
create index if not exists idx_stock_ledger_variant on stock_ledger (variant_id, created_at desc) where variant_id is not null;

-- =========================================================================
-- Marketplace Phase 1: canonical catalog products + seller offers (migration 017).
-- =========================================================================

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

-- =========================================================================
-- Addresses.
-- =========================================================================

create table if not exists addresses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  label text not null,                       -- "Home", "Office"
  name text not null,
  phone text not null,
  line1 text not null,
  line2 text,
  city text not null,
  state text not null,
  pincode text not null check (char_length(pincode) = 6),
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_addresses_user on addresses (user_id);

-- =========================================================================
-- Checkout phone verification (WhatsApp OTP). See migration 023.
-- =========================================================================

create table if not exists verified_phones (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  phone text not null,
  verified_at timestamptz not null default now(),
  unique (user_id, phone)
);

create index if not exists idx_verified_phones_user on verified_phones (user_id);

create table if not exists phone_otp_challenges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  phone text not null,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts int not null default 0,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_phone_otp_user_phone
  on phone_otp_challenges (user_id, phone, created_at desc);

-- =========================================================================
-- Bank accounts — admin-configured; referenced by sellers, payouts, B2B.
-- =========================================================================

create table if not exists bank_accounts (
  id uuid primary key default gen_random_uuid(),
  beneficiary_name text not null,
  account_number text not null,
  ifsc text not null,
  bank_name text not null,
  branch text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- =========================================================================
-- B2C orders.
-- =========================================================================

create table if not exists orders (
  id uuid primary key default gen_random_uuid(),
  order_no text unique not null,                       -- human-readable: TK-4421-9182
  user_id uuid not null,
  address_id uuid not null references addresses(id),
  -- Snapshot of address at order time — addresses can be edited/deleted later.
  address_snapshot jsonb not null,
  payment_method payment_method not null,
  payment_status payment_status not null default 'pending',
  status order_status not null default 'pending_payment',
  -- Locked totals — what the user agreed to. Never recompute these.
  subtotal integer not null,
  discount integer not null default 0,
  delivery_fee integer not null default 0,
  tax integer not null default 0,
  total integer not null,
  razorpay_order_id text,
  razorpay_payment_id text,
  estimated_delivery_at timestamptz,
  placed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_orders_user on orders (user_id, created_at desc);

create table if not exists order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  product_id uuid references products(id),  -- nullable: marketplace v2 (019) keys lines by offer_id
  variant_id uuid references product_variants(id),  -- which variant was bought, if any (migration 046)
  variant_attributes jsonb,                          -- e.g. {"Color":"Red"} snapshot (migration 047)
  -- Snapshot — product may change/delete later but the receipt is immutable.
  name text not null,
  brand text,
  condition product_condition not null,
  image text,
  unit_price integer not null,           -- locked price the user agreed to
  qty integer not null check (qty > 0),
  line_total integer not null,
  -- Per-order-item commission breakdown (B2C).
  seller_id uuid,
  offer_id uuid,                          -- marketplace v2 (019)
  commission_pct numeric(5,2),
  commission_amount integer default 0,
  net_to_seller integer default 0
);

create index if not exists idx_order_items_order on order_items (order_id);

-- =========================================================================
-- Reviews, wishlist, coupons.
-- =========================================================================

create table if not exists reviews (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id) on delete cascade,
  user_id uuid not null,
  rating integer not null check (rating between 1 and 5),
  title text,
  body text,
  verified_purchase boolean not null default false,
  status review_status not null default 'approved',
  created_at timestamptz not null default now(),
  unique (product_id, user_id)
);

create index if not exists idx_reviews_product on reviews (product_id, status, created_at desc);

create table if not exists wishlist_items (
  user_id uuid not null,
  product_id uuid not null references products(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (user_id, product_id)
);

create index if not exists idx_wishlist_user on wishlist_items (user_id, added_at desc);

create table if not exists coupons (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  kind coupon_kind not null,
  value integer not null,                          -- percent (0–100) or paise / ₹
  min_subtotal integer not null default 0,
  max_discount integer,                            -- caps percent discounts; null = uncapped
  valid_from timestamptz,
  valid_to timestamptz,
  usage_limit integer,                             -- total across all users; null = unlimited
  per_user_limit integer not null default 1,
  first_order_only boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists coupon_redemptions (
  id uuid primary key default gen_random_uuid(),
  coupon_id uuid not null references coupons(id) on delete cascade,
  user_id uuid not null,
  order_id uuid,                                   -- null until checkout completes
  discount integer not null,
  redeemed_at timestamptz not null default now()
);

create index if not exists idx_redemptions_coupon on coupon_redemptions (coupon_id);
create index if not exists idx_redemptions_user on coupon_redemptions (user_id);

-- =========================================================================
-- B2C cart. Holds the applied coupon code; the resolved discount is
-- recomputed on every read so the user always sees current eligibility.
-- =========================================================================

create table if not exists carts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique,
  applied_coupon_code text,
  created_at timestamptz not null default now()
);

create table if not exists cart_items (
  id uuid primary key default gen_random_uuid(),
  cart_id uuid not null references carts(id) on delete cascade,
  product_id uuid not null references products(id) on delete cascade,
  variant_id uuid references product_variants(id) on delete cascade,  -- migration 046
  qty integer not null check (qty > 0),
  -- Snapshot of unit price at the time of add. Lets us flag "price changed"
  -- in the cart UI without storing the full product state.
  price_at_add integer not null,
  added_at timestamptz not null default now(),
  catalog_product_id uuid references catalog_products(id)  -- B2C marketplace (migration 017)
);
-- Two partial indexes, not one plain unique(cart_id, product_id, variant_id):
-- SQL treats every NULL as distinct, so a plain constraint wouldn't stop two
-- rows for the same non-variant product (migration 046).
create unique index if not exists idx_cart_items_no_variant on cart_items (cart_id, product_id) where variant_id is null;
create unique index if not exists idx_cart_items_variant on cart_items (cart_id, product_id, variant_id) where variant_id is not null;

create index if not exists idx_cart_items_cart on cart_items (cart_id);

-- =========================================================================
-- Admin — audit trail + banner CMS + homepage sections.
-- =========================================================================

create table if not exists audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid not null,
  entity_type text not null,                 -- 'product' | 'seller' | 'order' | 'b2b_payment' | 'payout' | 'agent_withdrawal' | 'cms_section' | 'banner' | 'refund'
  entity_id uuid,
  action text not null,                      -- 'approve' | 'reject' | 'suspend' | 'unsuspend' | 'status_override' | 'commission_set' | 'cms_reorder' | 'cms_toggle' | 'banner_create' | 'banner_update' | 'refund_initiated'
  payload jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_entity on audit_logs (entity_type, entity_id, created_at desc);
create index if not exists idx_audit_actor on audit_logs (actor_user_id, created_at desc);

-- Admin-editable reference for the "typical GST rate" badge on the HSN
-- picker (migration 034) — not read by checkout/invoice math.
create table if not exists gst_rate_reference (
  hsn_chapter text primary key,
  label text not null,
  rate_pct numeric(5,2) not null,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

create table if not exists banners (
  id uuid primary key default gen_random_uuid(),
  image_url text not null,
  title text,
  link_href text,
  placement text not null,                   -- 'home_hero' | 'home_strip' | 'b2b_banner' etc.
  position integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_banners_placement on banners (placement, position);

create table if not exists cms_sections (
  id uuid primary key default gen_random_uuid(),
  surface text not null,        -- 'home', 'b2b', etc.
  slot text not null,           -- 'hero', 'flash_sale_1', ...
  kind text not null,           -- 'hero' | 'category_strip' | 'product_row' | 'flash_sale' | 'brand_spotlight' | 'testimonials' | 'service_highlights'
  payload jsonb not null,       -- structured content (see features/cms/types.ts)
  position integer not null,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

-- =========================================================================
-- Agent — referral codes, coin ledger, withdrawals.
-- =========================================================================

create table if not exists agents (
  user_id uuid primary key,
  display_name text not null,
  referral_code text unique not null,            -- short shareable code, e.g. TK-A1F4
  commission_pct numeric(5,2) not null default 2.5,
  created_at timestamptz not null default now()
);

create index if not exists idx_agents_code on agents (referral_code);

-- B2B buyers linked to their referring agent at signup. One agent per buyer (lifetime).
create table if not exists agent_referrals (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null,                         -- references agents.user_id
  buyer_id uuid not null unique,                  -- the b2b_buyer user_id
  referral_code text not null,
  registered_at timestamptz not null default now()
);

create index if not exists idx_referrals_agent on agent_referrals (agent_id, registered_at desc);

-- Seller-side referrals. Lets an agent earn from sellers they brought in and
-- gives them edit-rights over those sellers' catalogue (see features/agent).
create table if not exists agent_seller_referrals (
  agent_id uuid not null,
  seller_id uuid not null,                        -- references sellers.user_id
  referral_code text not null,
  registered_at timestamptz not null default now(),
  primary key (seller_id)
);

create index if not exists idx_agent_seller_referrals_agent
  on agent_seller_referrals (agent_id, registered_at desc);

create table if not exists agent_ledger (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null,
  entry_type coin_entry_type not null,
  status coin_entry_status not null default 'pending',
  amount integer not null,                        -- positive = credit, negative = debit
  source text not null,                           -- 'b2b_order' | 'withdrawal' | 'admin_adjustment'
  related_order_id uuid,                          -- nullable; b2b_orders.id when source = 'b2b_order'
  related_buyer_id uuid,
  related_withdrawal_id uuid,
  note text,
  created_at timestamptz not null default now(),
  confirmed_at timestamptz
);

create index if not exists idx_ledger_agent on agent_ledger (agent_id, created_at desc);
create index if not exists idx_ledger_agent_status on agent_ledger (agent_id, status);

create table if not exists agent_withdrawals (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null,
  amount integer not null check (amount > 0),
  -- destination: either UPI or bank details. Stored as jsonb to keep shape flexible.
  destination jsonb not null,
  status withdrawal_status not null default 'pending',
  requested_at timestamptz not null default now(),
  reviewed_by uuid,
  reviewed_at timestamptz,
  reviewer_note text,
  paid_at timestamptz,
  utr text
);

create index if not exists idx_withdrawals_agent on agent_withdrawals (agent_id, requested_at desc);

-- =========================================================================
-- Seller — applications, sellers, payouts.
-- =========================================================================

create table if not exists seller_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique,
  business_name text not null,
  contact_phone text not null,
  contact_email text,                           -- required at app layer (see submitSellerApplication)
  gst_number text,                              -- required at app layer (see submitSellerApplication)
  pan_number text,                              -- required at app layer; must match the GSTIN when one is given (migration 050)
  pickup_address jsonb not null,
  reason text,                                  -- why they want to sell
  referral_code text,                           -- optional agent referral at signup
  agreement_version text,                       -- seller agreement revision accepted; null pre-checkbox (migration 060)
  agreement_accepted_at timestamptz,            -- when the checkbox was ticked (migration 060)
  status seller_app_status not null default 'pending',
  rejection_reason text,
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists sellers (
  user_id uuid primary key,
  business_name text not null,
  commission_pct numeric(5,2) not null default 12.0,    -- platform commission, admin-set
  default_payout_account_id uuid references bank_accounts(id),
  seller_code text unique,  -- sequential short code (e.g. 'TK001'), assigned at approval (migration 036)
  created_at timestamptz not null default now()
);

create table if not exists payouts (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null,
  period_start date not null,
  period_end date not null,
  gross integer not null,
  commission_pct numeric(5,2) not null,
  commission_amount integer not null,
  net integer not null,
  status payout_status not null default 'pending',
  bank_account_id uuid references bank_accounts(id),
  utr text,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_payouts_seller on payouts (seller_id, period_end desc);

-- =========================================================================
-- B2B — completely separate from B2C cart/orders.
-- =========================================================================

-- Per-product tier pricing. Each tier is a [min_qty, max_qty] band with
-- a fixed unit price. max_qty IS NULL = open-ended (e.g. 51+).
create table if not exists b2b_price_tiers (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id) on delete cascade,
  label text not null,                              -- "A" | "B" | "C" or "11–50"
  min_qty integer not null check (min_qty >= 1),
  max_qty integer,                                  -- null = unlimited
  unit_price integer not null check (unit_price >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_b2b_tiers_product on b2b_price_tiers (product_id, active);

create table if not exists b2b_carts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique,
  created_at timestamptz not null default now()
);

create table if not exists b2b_cart_items (
  id uuid primary key default gen_random_uuid(),
  cart_id uuid not null references b2b_carts(id) on delete cascade,
  product_id uuid not null references products(id) on delete cascade,
  variant_id uuid references product_variants(id) on delete cascade,  -- migration 046
  qty integer not null check (qty > 0),
  added_at timestamptz not null default now()
);
create unique index if not exists idx_b2b_cart_items_no_variant on b2b_cart_items (cart_id, product_id) where variant_id is null;
create unique index if not exists idx_b2b_cart_items_variant on b2b_cart_items (cart_id, product_id, variant_id) where variant_id is not null;

create table if not exists b2b_orders (
  id uuid primary key default gen_random_uuid(),
  order_no text unique not null,
  user_id uuid not null,
  address_id uuid not null references addresses(id),
  address_snapshot jsonb not null,
  status b2b_order_status not null default 'verification_pending',
  -- Locked totals.
  subtotal integer not null,
  delivery_fee integer not null default 0,
  tax integer not null default 0,
  total integer not null,
  submitted_at timestamptz,
  verified_at timestamptz,
  estimated_delivery_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_b2b_orders_user on b2b_orders (user_id, created_at desc);

create table if not exists b2b_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references b2b_orders(id) on delete cascade,
  product_id uuid not null references products(id),
  variant_id uuid references product_variants(id),  -- migration 046
  name text not null,
  brand text,
  condition product_condition not null,
  image text,
  qty integer not null check (qty > 0),
  tier_label text not null,
  unit_price integer not null,           -- locked tier price the buyer agreed to
  line_total integer not null,
  -- Per-order-item commission breakdown, same model as order_items (B2C) —
  -- one commission_pct per seller, applied to both channels (migration 037).
  seller_id uuid,
  commission_pct numeric(5,2),
  commission_amount integer not null default 0,
  net_to_seller integer not null default 0
);

create table if not exists b2b_payment_receipts (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references b2b_orders(id) on delete cascade,
  bank_account_id uuid references bank_accounts(id),
  -- Stores the R2 object KEY (private bucket), not a URL — see lib/r2.ts.
  file_url text not null,
  file_name text not null,
  file_size integer not null,
  content_type text not null,
  payer_note text,
  status text not null default 'verification_pending',  -- 'verification_pending' | 'verified' | 'rejected'
  reviewer_note text,
  uploaded_at timestamptz not null default now(),
  reviewed_at timestamptz
);

create index if not exists idx_b2b_receipts_order on b2b_payment_receipts (order_id);

-- =========================================================================
-- Returns & refunds.
-- A buyer files a return on a delivered B2C order. Admin walks it through:
-- requested → approved → received (item arrived at warehouse) → refunded.
-- 'rejected' is terminal from requested. Every transition is audit-logged.
-- =========================================================================

create table if not exists returns (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  user_id uuid not null,
  reason text not null,
  status text not null default 'requested',
    -- 'requested' | 'approved' | 'rejected' | 'received' | 'refunded'
  refund_amount integer,                  -- whole rupees (like orders.total); locked when approved/refunded
  reviewer_note text,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  received_at timestamptz,
  refunded_at timestamptz
);

create index if not exists idx_returns_status on returns (status, created_at desc);
create index if not exists idx_returns_order on returns (order_id);
create index if not exists idx_returns_user on returns (user_id, created_at desc);

-- =========================================================================
-- Row-level security.
--
-- This app does ALL authorization in the service layer (requireAdmin,
-- requireB2BUser, requireSeller, …) and talks to PostgREST with the anon key
-- for both reads and writes. There are no RLS policies in the codebase, so
-- Supabase's default "RLS on, no policy" would make every table return zero
-- rows. We explicitly disable RLS to match the app's design.
--
-- ⚠️  PRODUCTION: the anon key is shipped to the browser. With RLS off, anyone
--     could hit PostgREST directly and bypass the service-layer checks. Before
--     going live, either (a) author a full RLS policy suite, or (b) route all
--     DB access through the service-role key on the server only. This is a
--     known gap, acceptable for local/dev.
-- =========================================================================

do $$
declare t text;
begin
  for t in
    select tablename from pg_tables where schemaname = 'public'
  loop
    execute format('alter table public.%I disable row level security', t);
  end loop;
end $$;

-- =========================================================================
-- Functions
-- =========================================================================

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
