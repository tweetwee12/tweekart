-- Shipping package: the size bucket, outer dimensions and weight of the parcel
-- a listing ships in.
--
-- Why four columns and not one "weight": couriers bill on the GREATER of
-- actual weight and volumetric weight (L × W × H / 5000). A box of cushions
-- weighing 2 kg is charged as 12.8 kg at 40 × 40 × 40 cm. Collecting only
-- weight therefore under-quotes delivery on exactly the listings that cost the
-- most to move, and the shortfall lands on us. Shiprocket's serviceability and
-- order APIs take all four.
--
-- `package_size` is kept ALONGSIDE the three dimensions rather than being
-- derived from them. It records what the seller said the parcel is, which is
-- the thing support and warehouse staff talk in ("it's a medium box"), and it
-- is what pre-fills the dimensions in the form. Deriving a bucket back from
-- three numbers would be guesswork at the boundaries.
--
-- Every column is nullable with no default: listings created before this
-- migration have no package recorded, and a null here means "not stated yet",
-- not "zero". The seller form requires them going forward
-- (validateProductDraft), so the nulls drain as sellers next edit a listing.

-- Which bucket the seller picked. Mirrors PACKAGE_SIZES in
-- lib/shipping-package.ts — add a value there and here together.
alter table products add column if not exists package_size text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'products_package_size_check'
  ) then
    alter table products add constraint products_package_size_check
      check (package_size is null or package_size in
        ('envelope', 'small', 'medium', 'large', 'extra_large', 'custom'));
  end if;
end $$;

-- Outer carton dimensions in centimetres — what a courier measures, padding
-- included, not the bare product. numeric(5,1): one decimal place is the
-- finest a warehouse tape measure is read to, and 200 cm is the cap
-- (MAX_PACKAGE_CM) so a 2000 cm typo is refused at the database too.
alter table products add column if not exists package_length_cm numeric(5,1);
alter table products add column if not exists package_width_cm  numeric(5,1);
alter table products add column if not exists package_height_cm numeric(5,1);

-- Actual weight in kilograms. numeric(6,3) keeps grams: 0.010 kg (a SIM tray
-- tool) through 50.000 kg (MAX_PACKAGE_KG), above which no standard Indian
-- courier accepts a single parcel.
alter table products add column if not exists package_weight_kg numeric(6,3);

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'products_package_dimensions_check'
  ) then
    alter table products add constraint products_package_dimensions_check
      check (
        (package_length_cm is null or (package_length_cm >= 1 and package_length_cm <= 200)) and
        (package_width_cm  is null or (package_width_cm  >= 1 and package_width_cm  <= 200)) and
        (package_height_cm is null or (package_height_cm >= 1 and package_height_cm <= 200)) and
        (package_weight_kg is null or (package_weight_kg >= 0.01 and package_weight_kg <= 50))
      );
  end if;
end $$;

comment on column products.package_size is
  'Seller-selected package bucket (envelope|small|medium|large|extra_large|custom); pre-fills the dimensions below. See lib/shipping-package.ts.';
comment on column products.package_weight_kg is
  'Actual parcel weight in kg. Couriers bill max(this, L*W*H/5000) — see billableWeightKg().';

-- No index: the columns are read per-listing (form load, shipment creation),
-- never filtered or aggregated across products.
