-- Product variants (e.g. a T-shirt in multiple Color/Size combinations, each
-- with its own image and stock). Two new tables plus additive columns on
-- cart/order tables — nothing here changes existing behavior for a product
-- with no variants (the overwhelming majority today).
--
-- Deliberately does NOT touch place_order / place_buy_now_order /
-- place_b2b_order in this migration — those are being actively rewritten by
-- concurrent work (migration 037, commission tracking). Variant-aware
-- checkout logic is a separate, later migration once this foundation is in
-- place, so as not to collide with that in-flight work.
--
-- Both new tables get row-level security explicitly disabled below. Every
-- new table added this session has come up with RLS enabled and zero
-- policies attached by default (confirmed repeatedly — see migrations
-- 040/041/042) — with no policy, supabaseServer()'s RLS-restricted
-- `authenticated` role silently sees/writes nothing, while supabaseAdmin()
-- (service role, BYPASSRLS) works fine and masks the bug in any code path
-- that happens to use it. Disabling it here up front avoids yet another
-- silent-empty-results incident once the storefront and seller form (which
-- both read these via supabaseServer()) start using them.

-- ---------------------------------------------------------------------------
-- Admin-configurable attributes per category, e.g. Garments -> Color, Size.
-- `values` is the curated list a seller picks from when building variants —
-- kept short and consistent (not free text) so "M" and "Medium" don't split
-- the same size across two spellings.
-- ---------------------------------------------------------------------------
create table if not exists category_attributes (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references categories(id) on delete cascade,
  name text not null,
  values text[] not null default '{}',
  position int not null default 0,
  created_at timestamptz not null default now(),
  unique (category_id, name)
);
alter table category_attributes disable row level security;

-- ---------------------------------------------------------------------------
-- One row per attribute combination a seller has actually listed (e.g.
-- {"Color":"Red","Size":"M"}). variant_key is a deterministic serialization
-- of `attributes` (sorted by attribute name, computed in application code)
-- used for the uniqueness constraint — jsonb equality is order-sensitive
-- across inputs, so a plain unique(product_id, attributes) is unreliable.
-- price/mrp are nullable: null means "inherit the parent product's price",
-- so a seller only sets a variant price when it actually differs.
-- ---------------------------------------------------------------------------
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
alter table product_variants disable row level security;

-- ---------------------------------------------------------------------------
-- stock_ledger gains an optional variant_id (migration 038 created the
-- table). When set, the row is this variant's own movement, not the parent
-- product's aggregate.
-- ---------------------------------------------------------------------------
alter table stock_ledger add column if not exists variant_id uuid references product_variants(id) on delete cascade;
create index if not exists idx_stock_ledger_variant on stock_ledger (variant_id, created_at desc) where variant_id is not null;

-- log_stock_change() (migration 038) fires on every products.stock write,
-- including the derived write this migration's own variant-sync trigger
-- makes below — for a product WITH variants, that would double-log every
-- movement (once generically here, once correctly against the specific
-- variant). Guard it: skip logging at the product level once a product has
-- variants: their stock changes are logged at the variant level instead,
-- and roll up into products.stock through the sync trigger below. Products
-- with no variants are completely unaffected — same behavior as before.
create or replace function log_stock_change() returns trigger
language plpgsql
as $$
begin
  if new.stock is distinct from old.stock then
    if exists (select 1 from product_variants where product_id = new.id) then
      return new;
    end if;
    insert into stock_ledger (product_id, qty_delta, balance_after, change_type)
    values (
      new.id,
      new.stock - old.stock,
      new.stock,
      case when new.stock < old.stock then 'sale' else 'add' end
    );
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Variant stock changes: log against the variant, then roll the parent
-- product's stock up to the sum of all its variants — so every existing
-- reader of products.stock (low-stock alerts, storefront in-stock checks,
-- the Product master sheet) keeps working unchanged for variant products.
-- ---------------------------------------------------------------------------
create or replace function log_variant_stock_change() returns trigger
language plpgsql
as $$
begin
  if new.stock is distinct from old.stock then
    insert into stock_ledger (product_id, variant_id, qty_delta, balance_after, change_type)
    values (new.product_id, new.id, new.stock - old.stock, new.stock, case when new.stock < old.stock then 'sale' else 'add' end);
  end if;
  update products set stock = (select coalesce(sum(v.stock), 0) from product_variants v where v.product_id = new.product_id)
   where id = new.product_id;
  return new;
end;
$$;

drop trigger if exists trg_log_variant_stock_change on product_variants;
create trigger trg_log_variant_stock_change
  after update of stock on product_variants
  for each row
  execute function log_variant_stock_change();

create or replace function log_variant_stock_insert() returns trigger
language plpgsql
as $$
begin
  insert into stock_ledger (product_id, variant_id, qty_delta, balance_after, change_type)
  values (new.product_id, new.id, new.stock, new.stock, 'initial');
  update products set stock = (select coalesce(sum(v.stock), 0) from product_variants v where v.product_id = new.product_id)
   where id = new.product_id;
  return new;
end;
$$;

drop trigger if exists trg_log_variant_stock_insert on product_variants;
create trigger trg_log_variant_stock_insert
  after insert on product_variants
  for each row
  execute function log_variant_stock_insert();

create or replace function log_variant_stock_delete() returns trigger
language plpgsql
as $$
begin
  update products set stock = (select coalesce(sum(v.stock), 0) from product_variants v where v.product_id = old.product_id)
   where id = old.product_id;
  return old;
end;
$$;

drop trigger if exists trg_log_variant_stock_delete on product_variants;
create trigger trg_log_variant_stock_delete
  after delete on product_variants
  for each row
  execute function log_variant_stock_delete();

-- ---------------------------------------------------------------------------
-- Cart/order lines: nullable variant_id everywhere, additive. A plain unique
-- constraint on (cart_id, product_id, variant_id) would NOT work as intended
-- — SQL treats each NULL as distinct, so it wouldn't stop two rows for the
-- same non-variant product. Two partial unique indexes express the real
-- rule: at most one row per (cart, product) when there's no variant, and at
-- most one row per (cart, product, variant) when there is.
-- ---------------------------------------------------------------------------
alter table cart_items add column if not exists variant_id uuid references product_variants(id) on delete cascade;
alter table cart_items drop constraint if exists cart_items_cart_id_product_id_key;
create unique index if not exists idx_cart_items_no_variant on cart_items (cart_id, product_id) where variant_id is null;
create unique index if not exists idx_cart_items_variant on cart_items (cart_id, product_id, variant_id) where variant_id is not null;

alter table b2b_cart_items add column if not exists variant_id uuid references product_variants(id) on delete cascade;
alter table b2b_cart_items drop constraint if exists b2b_cart_items_cart_id_product_id_key;
create unique index if not exists idx_b2b_cart_items_no_variant on b2b_cart_items (cart_id, product_id) where variant_id is null;
create unique index if not exists idx_b2b_cart_items_variant on b2b_cart_items (cart_id, product_id, variant_id) where variant_id is not null;

alter table order_items add column if not exists variant_id uuid references product_variants(id);
alter table b2b_order_items add column if not exists variant_id uuid references product_variants(id);
