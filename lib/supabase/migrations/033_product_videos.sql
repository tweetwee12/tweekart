-- 033: let sellers attach short product videos alongside images.
-- Max count/size are enforced in the app (see lib/product-media.ts), not here.

alter table products add column if not exists videos text[] not null default '{}';
