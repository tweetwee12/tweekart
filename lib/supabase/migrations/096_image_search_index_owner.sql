-- 096_image_search_index_owner.sql
--
-- image_index_ensure_vector_index() (095) creates the HNSW index for a model
-- version once its dims are known. CREATE INDEX needs the table's owner, and
-- the indexer calls it as service_role, so it runs as its owner (security
-- definer) with a fixed search_path. It still only builds an index for a
-- version that is registered with dims, and stays service-role only.

create or replace function image_index_ensure_vector_index(p_version text) returns text
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  d int;
  idx text;
begin
  select dims into d from public.image_index_models where version = p_version;
  if d is null then
    raise exception 'register the model version with its dims first';
  end if;
  -- version is constrained to ^[a-z0-9][a-z0-9_]{1,40}$ by image_index_models.
  idx := 'pie_hnsw_' || p_version;
  execute format(
    'create index if not exists %I on public.product_image_embeddings using hnsw ((embedding::extensions.vector(%s)) extensions.vector_cosine_ops) where model_version = %L and status = %L',
    idx, d, p_version, 'indexed'
  );
  return idx;
end;
$$;

revoke all on function image_index_ensure_vector_index(text) from public, anon, authenticated;
grant execute on function image_index_ensure_vector_index(text) to service_role;
