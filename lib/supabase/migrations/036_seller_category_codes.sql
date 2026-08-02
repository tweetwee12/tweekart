-- Short human-readable identifiers for the admin Product master sheet:
--   sellers.seller_code    e.g. 'TK001' — assigned sequentially at seller
--                           approval time (see the applications decide route);
--                           backfilled here for existing sellers.
--   categories.category_tag e.g. 'GPU' — admin-assigned, not auto-generated
--                           (a good abbreviation needs human judgement);
--                           seeded here for the current categories.
-- Both are purely reference/display fields — no other code depends on them.

alter table sellers add column if not exists seller_code text unique;
alter table categories add column if not exists category_tag text unique;

-- Backfill existing sellers with sequential codes, oldest first.
do $$
declare
  r record;
  n int := 0;
begin
  for r in select user_id from sellers where seller_code is null order by created_at asc, user_id asc loop
    n := n + 1;
    update sellers set seller_code = 'TK' || lpad(n::text, 3, '0') where user_id = r.user_id;
  end loop;
end $$;

-- Seed short tags for the current electronics categories (migration 021).
-- Admin can rename any of these later — there's no edit UI yet, so this is
-- a direct update; add category_tag support to a categories editor if these
-- need to change often.
update categories set category_tag = case slug
  when 'graphics-card'     then 'GPU'
  when 'printer-scanner'   then 'PRN'
  when 'cctv'              then 'CCT'
  when 'cabinet'           then 'CAB'
  when 'monitor'           then 'MON'
  when 'accessories'       then 'ACC'
  when 'keyboard-mouse'    then 'KBM'
  when 'projector'         then 'PRJ'
  when 'pen'               then 'PEN'
  when 'ram'               then 'RAM'
  when 'power-supply'      then 'PSU'
  when 'hdd-ssd'           then 'STG'
  when 'motherboard'       then 'MBD'
  when 'speaker-headphone' then 'SPK'
  else category_tag
end
where category_tag is null;
