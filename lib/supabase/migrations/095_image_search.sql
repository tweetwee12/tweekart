-- 095_image_search.sql
--
-- "Search by photo": catalogue image embeddings (SigLIP 2, computed by the
-- separate Python inference service in ../tweekart-image-search) and the
-- similarity search over them. See features/image-search/.
--
-- * pgvector, in the `extensions` schema as Supabase installs it.
-- * image_index_models — one row per embedding space (model + pinned revision
--   + preprocessing). `dims` is written from the model's actual output when a
--   version is registered, never assumed here. Every embedding carries its
--   model_version, so a new model is indexed alongside the old one and
--   switched over by flipping `status`, never mixed.
-- * product_image_embeddings — one row per (version, product, variant, image).
--   Doubles as the indexing queue: status pending → indexed | failed, with
--   attempts and a retry time. Products and variants cascade, so deleting
--   either removes its embeddings.
-- * image_index_queue — products whose images may have changed; filled by
--   triggers, drained by the indexer (features/image-search/indexer.ts).
-- * match_product_images() — nearest catalogue images to a query embedding,
--   cosine similarity, over the HNSW index built for that version.
-- * rate_limit_take() — fixed-window counters for the upload endpoint.
--
-- All service-role only (066): the browser never sees embeddings, and the
-- search function is not callable with the anon or user keys.

create extension if not exists vector with schema extensions;

-- ---------------------------------------------------------------------------
-- Model versions
-- ---------------------------------------------------------------------------
create table if not exists image_index_models (
  version        text primary key check (version ~ '^[a-z0-9][a-z0-9_]{1,40}$'),
  model_name     text not null,
  revision       text not null,
  dims           int  check (dims is null or dims between 16 and 4096),
  preprocessing  jsonb not null default '{}',
  -- building: being indexed, not searched · active: searched · retired: kept until deleted
  status         text not null default 'building' check (status in ('building', 'active', 'retired')),
  created_at     timestamptz not null default now(),
  activated_at   timestamptz
);
-- At most one active version at a time.
create unique index if not exists image_index_models_one_active on image_index_models ((true)) where status = 'active';

-- ---------------------------------------------------------------------------
-- Embeddings (and the indexing queue)
-- ---------------------------------------------------------------------------
create table if not exists product_image_embeddings (
  id              bigint generated always as identity primary key,
  model_version   text not null references image_index_models (version) on delete cascade,
  product_id      uuid not null references products (id) on delete cascade,
  variant_id      uuid references product_variants (id) on delete cascade,
  image_url       text not null,
  image_position  int  not null default 0,
  image_hash      text,                 -- sha256 of the image bytes that were embedded
  embedding       extensions.vector,    -- unit length; size = image_index_models.dims
  status          text not null default 'pending' check (status in ('pending', 'indexed', 'failed')),
  attempts        int  not null default 0,
  last_error      text,
  next_attempt_at timestamptz not null default now(),
  indexed_at      timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create unique index if not exists product_image_embeddings_uniq
  on product_image_embeddings (model_version, product_id, coalesce(variant_id, '00000000-0000-0000-0000-000000000000'::uuid), image_url);
create index if not exists product_image_embeddings_todo
  on product_image_embeddings (model_version, next_attempt_at) where status in ('pending', 'failed');
create index if not exists product_image_embeddings_product on product_image_embeddings (product_id);
create index if not exists product_image_embeddings_hash on product_image_embeddings (model_version, image_hash) where status = 'indexed';

-- An embedding must have exactly the size its model produces.
create or replace function product_image_embeddings_check_dims() returns trigger
language plpgsql
set search_path = public, extensions
as $$
declare
  d int;
begin
  if new.embedding is null then
    return new;
  end if;
  select dims into d from image_index_models where version = new.model_version;
  if d is null then
    raise exception 'image_index_models.dims is not set for %', new.model_version;
  end if;
  if extensions.vector_dims(new.embedding) <> d then
    raise exception 'embedding has % dims, model % expects %', extensions.vector_dims(new.embedding), new.model_version, d;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists product_image_embeddings_check_dims on product_image_embeddings;
create trigger product_image_embeddings_check_dims
  before insert or update of embedding on product_image_embeddings
  for each row execute function product_image_embeddings_check_dims();

-- ---------------------------------------------------------------------------
-- Change queue: products whose photos (or searchability) may have changed
-- ---------------------------------------------------------------------------
create table if not exists image_index_queue (
  product_id uuid primary key,
  queued_at  timestamptz not null default now()
);

create or replace function image_index_enqueue_product() returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE' then
    return old; -- embeddings cascade with the product
  end if;
  if tg_op = 'INSERT'
     or new.images is distinct from old.images
     or new.approval_status is distinct from old.approval_status
     or new.visible is distinct from old.visible
     or new.b2c_available is distinct from old.b2c_available
     or ((old.stock > 0) is distinct from (new.stock > 0)) then
    insert into image_index_queue (product_id) values (new.id)
      on conflict (product_id) do update set queued_at = now();
  end if;
  return new;
end;
$$;
drop trigger if exists image_index_enqueue_product on products;
create trigger image_index_enqueue_product
  after insert or update on products
  for each row execute function image_index_enqueue_product();

create or replace function image_index_enqueue_variant() returns trigger
language plpgsql
as $$
declare
  pid uuid := coalesce(new.product_id, old.product_id);
begin
  if tg_op = 'UPDATE' and new.images is not distinct from old.images then
    return new;
  end if;
  insert into image_index_queue (product_id) values (pid)
    on conflict (product_id) do update set queued_at = now();
  return coalesce(new, old);
end;
$$;
drop trigger if exists image_index_enqueue_variant on product_variants;
create trigger image_index_enqueue_variant
  after insert or update or delete on product_variants
  for each row execute function image_index_enqueue_variant();

-- ---------------------------------------------------------------------------
-- Vector index per model version (built once dims are known)
-- ---------------------------------------------------------------------------
create or replace function image_index_ensure_vector_index(p_version text) returns text
language plpgsql
set search_path = public, extensions
as $$
declare
  d int;
  idx text;
begin
  select dims into d from image_index_models where version = p_version;
  if d is null then
    raise exception 'register the model version with its dims first';
  end if;
  idx := 'pie_hnsw_' || p_version;
  execute format(
    'create index if not exists %I on product_image_embeddings using hnsw ((embedding::extensions.vector(%s)) extensions.vector_cosine_ops) where model_version = %L and status = %L',
    idx, d, p_version, 'indexed'
  );
  return idx;
end;
$$;

-- ---------------------------------------------------------------------------
-- Similarity search
-- ---------------------------------------------------------------------------
-- Nearest catalogue images to a unit-length query embedding, best first.
-- similarity = 1 - cosine distance (both sides normalised, so this is the dot
-- product). Raw similarity is a ranking signal, not a probability.
create or replace function match_product_images(p_version text, p_query float4[], p_limit int default 200)
returns table (product_id uuid, variant_id uuid, image_url text, similarity float8)
language plpgsql
stable
set search_path = public, extensions
as $$
declare
  d int;
begin
  select dims into d from image_index_models where version = p_version;
  if d is null then
    raise exception 'unknown or unregistered model version %', p_version;
  end if;
  if array_length(p_query, 1) is distinct from d then
    raise exception 'query has % dims, model % expects %', array_length(p_query, 1), p_version, d;
  end if;
  perform set_config('hnsw.ef_search', greatest(40, least(1000, p_limit))::text, true);
  -- The cast must match the index expression for the HNSW index to be used.
  return query execute format(
    'select e.product_id, e.variant_id, e.image_url,
            1 - ((e.embedding::extensions.vector(%1$s)) <=> ($1::extensions.vector(%1$s))) as similarity
       from product_image_embeddings e
      where e.model_version = $2 and e.status = ''indexed''
      order by (e.embedding::extensions.vector(%1$s)) <=> ($1::extensions.vector(%1$s))
      limit $3',
    d
  ) using p_query::extensions.vector, p_version, greatest(1, least(p_limit, 2000));
end;
$$;

-- Counts for the admin page.
create or replace function image_index_status(p_version text)
returns table (status text, images bigint, products bigint)
language sql
stable
as $$
  select e.status, count(*), count(distinct e.product_id)
    from product_image_embeddings e
   where e.model_version = p_version
   group by e.status;
$$;

-- ---------------------------------------------------------------------------
-- Rate limiting (fixed window; works across serverless instances)
-- ---------------------------------------------------------------------------
create table if not exists rate_limit_counters (
  key          text not null,
  window_start timestamptz not null,
  hits         int not null default 0,
  primary key (key, window_start)
);

-- True when this hit is within the limit. Old windows are swept occasionally.
create or replace function rate_limit_take(p_key text, p_window_s int, p_max int) returns boolean
language plpgsql
as $$
declare
  w timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_s) * p_window_s);
  n int;
begin
  insert into rate_limit_counters (key, window_start, hits) values (p_key, w, 1)
    on conflict (key, window_start) do update set hits = rate_limit_counters.hits + 1
    returning hits into n;
  if random() < 0.01 then
    delete from rate_limit_counters where window_start < now() - interval '1 day';
  end if;
  return n <= p_max;
end;
$$;

-- ---------------------------------------------------------------------------
-- Lock down (066): service role only
-- ---------------------------------------------------------------------------
alter table image_index_models       enable row level security;
alter table product_image_embeddings enable row level security;
alter table image_index_queue        enable row level security;
alter table rate_limit_counters      enable row level security;
revoke all on image_index_models, product_image_embeddings, image_index_queue, rate_limit_counters from anon, authenticated;
revoke all on function match_product_images(text, float4[], int)      from public, anon, authenticated;
revoke all on function image_index_ensure_vector_index(text)           from public, anon, authenticated;
revoke all on function image_index_status(text)                        from public, anon, authenticated;
revoke all on function rate_limit_take(text, int, int)                 from public, anon, authenticated;
revoke all on function product_image_embeddings_check_dims()           from public, anon, authenticated;
revoke all on function image_index_enqueue_product()                   from public, anon, authenticated;
revoke all on function image_index_enqueue_variant()                   from public, anon, authenticated;
