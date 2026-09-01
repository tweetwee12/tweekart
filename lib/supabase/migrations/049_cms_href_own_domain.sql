-- 049_cms_href_own_domain.sql
-- Hero slides and promo banners store the admin-typed link verbatim, and the
-- CMS "Link" box was filled in with what the address bar shows —
-- "tweekart.com/seller/apply", with no scheme. next/link treats that as a
-- RELATIVE path, so every one of those banners resolved against the current
-- page (/products/tweekart.com/seller/apply, …) and 404'd.
--
-- Rewrite any href pointing at our own domain to a root-relative path.
-- Text-level replace on the payload, so it covers hero {slides} and promo
-- {banners} in one pass regardless of array length or position. External
-- links (other domains) contain no tweekart.com host and are untouched.
--
-- normalizeCmsHref (lib/cms-href.ts) now applies the same rule on save, so
-- this only has to clean up the rows written before that existed.

update cms_sections
set payload = (
  regexp_replace(
    payload::text,
    '"href"\s*:\s*"(?:https?:)?(?://)?(?:www\.)?tweekart\.com(/[^"]*)?"',
    '"href": "\1"',
    'g'
  )
)::jsonb
where payload::text ~ '"href"\s*:\s*"(?:https?:)?(?://)?(?:www\.)?tweekart\.com';

-- A bare "tweekart.com" with no path collapses to an empty capture group
-- above; make those the homepage rather than "".
update cms_sections
set payload = replace(payload::text, '"href": ""', '"href": "/"')::jsonb
where payload::text like '%"href": ""%';
