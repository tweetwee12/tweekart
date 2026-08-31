-- Reference table for the "typical GST rate" badge shown next to the HSN
-- description on the product forms (see lib/gst-rate-reference.ts,
-- components/HsnCodeField.tsx). Deliberately editable by admin, not
-- hardcoded in code — GST rate schedules change by government notification,
-- so an admin should be able to update a chapter's rate without a deploy.
-- Purely informational: never read by checkout/invoice math, which stays on
-- the flat GST_RATE in lib/pricing.ts.

create table if not exists gst_rate_reference (
  hsn_chapter text primary key,   -- 2-digit HSN chapter prefix, e.g. '84'
  label text not null,            -- what the chapter covers, for the admin UI
  rate_pct numeric(5,2) not null,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

-- Seed with the chapters this marketplace's own catalog falls under
-- (PC hardware/electronics) — see lib/gst-rate-reference.ts for why the
-- table isn't a full national HSN schedule.
insert into gst_rate_reference (hsn_chapter, label, rate_pct) values
  ('84', 'Machinery & computers — motherboards, storage, PSUs, printers, cooling', 18),
  ('85', 'Electrical/electronic equipment — GPUs, RAM, cables, monitors, speakers, CCTV', 18),
  ('73', 'Iron/steel articles — cabinets, racks, mounts', 18),
  ('39', 'Plastic articles — cases, packaging', 18)
on conflict (hsn_chapter) do nothing;
