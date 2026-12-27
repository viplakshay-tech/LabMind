begin;

-- Dataset files are versioned as immutable project-scoped records. The
-- research_datasets row remains the logical dataset and points at its latest
-- attached version for backwards-compatible readers.
create unique index if not exists research_datasets_project_id_id_unique
  on public.research_datasets(project_id, id);

create table if not exists public.research_dataset_versions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  dataset_id uuid not null,
  version_number integer not null check (version_number between 1 and 1000000),
  storage_bucket text not null check (storage_bucket = 'labmind-research-private'),
  storage_path text not null,
  storage_file_name text not null check (length(storage_file_name) between 1 and 255),
  media_type text not null check (media_type in (
    'text/csv',
    'text/tab-separated-values',
    'application/json',
    'text/plain',
    'application/pdf',
    'image/png',
    'image/jpeg',
    'image/webp',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/zip',
    'application/vnd.matlab.mat',
    'application/vnd.apache.parquet'
  )),
  size_bytes bigint not null check (size_bytes between 1 and 52428800),
  checksum_sha256 text not null check (checksum_sha256 ~ '^[a-f0-9]{64}$'),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint research_dataset_versions_project_dataset_fk
    foreign key (project_id, dataset_id)
    references public.research_datasets(project_id, id)
    on delete restrict,
  constraint research_dataset_versions_number_unique
    unique (dataset_id, version_number),
  constraint research_dataset_versions_storage_unique
    unique (storage_bucket, storage_path),
  constraint research_dataset_versions_project_id_unique
    unique (project_id, id)
);

create index if not exists research_dataset_versions_dataset_idx
  on public.research_dataset_versions(project_id, dataset_id, version_number desc);

-- Preserve existing valid attachments as version 1. Rows with incomplete or
-- malformed legacy metadata remain readable through the original pointer but
-- are not falsely represented as integrity-verifiable versions.
insert into public.research_dataset_versions (
  project_id,
  dataset_id,
  version_number,
  storage_bucket,
  storage_path,
  storage_file_name,
  media_type,
  size_bytes,
  checksum_sha256,
  created_by,
  created_at
)
select
  dataset.project_id,
  dataset.id,
  1,
  dataset.storage_bucket,
  dataset.storage_path,
  dataset.storage_file_name,
  dataset.media_type,
  dataset.size_bytes,
  dataset.checksum_sha256,
  dataset.created_by,
  dataset.imported_at
from public.research_datasets as dataset
where dataset.storage_path is not null
  and dataset.storage_bucket = 'labmind-research-private'
  and dataset.storage_file_name is not null
  and dataset.media_type in (
    'text/csv','text/tab-separated-values','application/json','text/plain',
    'application/pdf','image/png','image/jpeg','image/webp',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/zip','application/vnd.matlab.mat','application/vnd.apache.parquet'
  )
  and dataset.size_bytes between 1 and 52428800
  and dataset.checksum_sha256 ~ '^[a-f0-9]{64}$'
  and dataset.storage_path ~* (
    '^' || dataset.project_id::text || '/' || dataset.id::text ||
    '/[0-9a-f-]{36}\.(csv|tsv|json|txt|pdf|png|jpe?g|webp|xlsx|xls|zip|mat|parquet)$'
  )
on conflict (storage_bucket, storage_path) do nothing;

create or replace function public.research_dataset_append_only()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $research_dataset_append_only$
begin
  raise exception 'Dataset version and integrity records are append-only'
    using errcode = '42501';
end;
$research_dataset_append_only$;

drop trigger if exists research_dataset_versions_append_only
  on public.research_dataset_versions;
create trigger research_dataset_versions_append_only
before update or delete on public.research_dataset_versions
for each row execute function public.research_dataset_append_only();

alter table public.research_dataset_versions enable row level security;
revoke all on table public.research_dataset_versions from public, anon, authenticated;
grant select on table public.research_dataset_versions to authenticated;

drop policy if exists "Project collaborators can view dataset versions"
  on public.research_dataset_versions;
create policy "Project collaborators can view dataset versions"
on public.research_dataset_versions
for select
to authenticated
using (public.can_view_research_project(project_id));

-- Integrity attestations are written only by the server after it downloads the
-- object with the caller's own RLS-scoped access token and hashes the bytes.
create table if not exists public.research_dataset_integrity_checks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  dataset_id uuid not null,
  version_id uuid not null,
  expected_checksum_sha256 text not null check (expected_checksum_sha256 ~ '^[a-f0-9]{64}$'),
  computed_checksum_sha256 text not null check (computed_checksum_sha256 ~ '^[a-f0-9]{64}$'),
  verification_status text not null check (verification_status in ('verified','mismatch')),
  byte_size bigint not null check (byte_size between 0 and 52428800),
  verified_by uuid not null references auth.users(id) on delete restrict,
  verified_at timestamptz not null default now(),
  constraint research_dataset_integrity_checks_version_fk
    foreign key (project_id, version_id)
    references public.research_dataset_versions(project_id, id)
    on delete restrict,
  constraint research_dataset_integrity_checks_dataset_fk
    foreign key (project_id, dataset_id)
    references public.research_datasets(project_id, id)
    on delete restrict
);

create index if not exists research_dataset_integrity_checks_version_idx
  on public.research_dataset_integrity_checks(project_id, version_id, verified_at desc);

drop trigger if exists research_dataset_integrity_checks_append_only
  on public.research_dataset_integrity_checks;
create trigger research_dataset_integrity_checks_append_only
before update or delete on public.research_dataset_integrity_checks
for each row execute function public.research_dataset_append_only();

alter table public.research_dataset_integrity_checks enable row level security;
revoke all on table public.research_dataset_integrity_checks from public, anon, authenticated;
grant select on table public.research_dataset_integrity_checks to authenticated;
grant usage on schema public to service_role;
grant insert on table public.research_dataset_integrity_checks to service_role;

drop policy if exists "Project collaborators can view dataset integrity checks"
  on public.research_dataset_integrity_checks;
create policy "Project collaborators can view dataset integrity checks"
on public.research_dataset_integrity_checks
for select
to authenticated
using (public.can_view_research_project(project_id));

revoke execute on function public.research_dataset_append_only()
  from public, anon, authenticated;

-- Permit editors to upload a new random object for an existing dataset. An
-- object already recorded as a version or already selected as current is
-- never eligible for another upload.
create or replace function public.can_upload_research_dataset_object(
  target_object_name text
)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog
as $can_upload_research_dataset_object$
declare
  v_folders text[];
  v_project_id uuid;
  v_dataset_id uuid;
begin
  v_folders := storage.foldername(target_object_name);
  if v_folders is null or cardinality(v_folders) <> 2 then
    return false;
  end if;

  if v_folders[1] !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or v_folders[2] !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or target_object_name !~* '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(csv|tsv|json|txt|pdf|png|jpe?g|webp|xlsx|xls|zip|mat|parquet)$' then
    return false;
  end if;

  v_project_id := v_folders[1]::uuid;
  v_dataset_id := v_folders[2]::uuid;

  return public.can_edit_research_project(v_project_id)
    and exists (
      select 1
      from public.research_datasets as dataset
      where dataset.id = v_dataset_id
        and dataset.project_id = v_project_id
    )
    and not exists (
      select 1
      from public.research_dataset_versions as version
      where version.storage_bucket = 'labmind-research-private'
        and version.storage_path = target_object_name
    )
    and not exists (
      select 1
      from public.research_datasets as dataset
      where dataset.id = v_dataset_id
        and dataset.project_id = v_project_id
        and dataset.storage_path = target_object_name
    );
exception
  when invalid_text_representation then
    return false;
end;
$can_upload_research_dataset_object$;

create or replace function public.can_read_research_dataset_object(
  target_object_name text
)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog
as $can_read_research_dataset_object$
declare
  v_folders text[];
  v_project_id uuid;
  v_dataset_id uuid;
begin
  v_folders := storage.foldername(target_object_name);
  if v_folders is null or cardinality(v_folders) <> 2 then
    return false;
  end if;

  if v_folders[1] !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or v_folders[2] !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;

  v_project_id := v_folders[1]::uuid;
  v_dataset_id := v_folders[2]::uuid;

  return public.can_view_research_project(v_project_id)
    and (
      exists (
        select 1
        from public.research_dataset_versions as version
        where version.project_id = v_project_id
          and version.dataset_id = v_dataset_id
          and version.storage_bucket = 'labmind-research-private'
          and version.storage_path = target_object_name
      )
      or exists (
        select 1
        from public.research_datasets as dataset
        where dataset.id = v_dataset_id
          and dataset.project_id = v_project_id
          and dataset.storage_bucket = 'labmind-research-private'
          and dataset.storage_path = target_object_name
      )
    );
exception
  when invalid_text_representation then
    return false;
end;
$can_read_research_dataset_object$;

-- Removal is restricted to an unregistered upload that failed before its
-- immutable version row was created. Attached versions are never deleted by
-- the Storage policy.
create or replace function public.can_delete_research_dataset_object(
  target_object_name text
)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog
as $can_delete_research_dataset_object$
declare
  v_folders text[];
  v_project_id uuid;
  v_dataset_id uuid;
begin
  v_folders := storage.foldername(target_object_name);
  if v_folders is null or cardinality(v_folders) <> 2 then
    return false;
  end if;

  if v_folders[1] !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or v_folders[2] !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;

  v_project_id := v_folders[1]::uuid;
  v_dataset_id := v_folders[2]::uuid;

  return public.can_edit_research_project(v_project_id)
    and exists (
      select 1
      from public.research_datasets as dataset
      where dataset.id = v_dataset_id
        and dataset.project_id = v_project_id
        and dataset.storage_path is distinct from target_object_name
    )
    and not exists (
      select 1
      from public.research_dataset_versions as version
      where version.storage_bucket = 'labmind-research-private'
        and version.storage_path = target_object_name
    );
exception
  when invalid_text_representation then
    return false;
end;
$can_delete_research_dataset_object$;

revoke execute on function public.can_upload_research_dataset_object(text)
  from public, anon, authenticated;
revoke execute on function public.can_read_research_dataset_object(text)
  from public, anon, authenticated;
revoke execute on function public.can_delete_research_dataset_object(text)
  from public, anon, authenticated;
grant execute on function public.can_upload_research_dataset_object(text)
  to authenticated;
grant execute on function public.can_read_research_dataset_object(text)
  to authenticated;
grant execute on function public.can_delete_research_dataset_object(text)
  to authenticated;

-- This RPC is the only authenticated route that can advance the logical
-- dataset's current pointer. Every uploaded file gets its own immutable row.
create or replace function public.record_research_dataset_version(
  p_project_id uuid,
  p_dataset_id uuid,
  p_storage_path text,
  p_storage_file_name text,
  p_media_type text,
  p_size_bytes bigint,
  p_checksum_sha256 text
)
returns table (
  dataset_version_id uuid,
  version_number integer,
  created boolean
)
language plpgsql
security definer
set search_path = pg_catalog
as $record_research_dataset_version$
declare
  v_actor_id uuid := auth.uid();
  v_existing_id uuid;
  v_existing_number integer;
  v_existing_checksum text;
  v_next_number integer;
  v_new_id uuid;
begin
  if v_actor_id is null then
    raise exception 'Sign in before attaching a dataset version'
      using errcode = '42501';
  end if;

  if not public.can_edit_research_project(p_project_id)
     or not exists (
       select 1 from public.research_datasets as dataset
       where dataset.id = p_dataset_id
         and dataset.project_id = p_project_id
     ) then
    raise exception 'You cannot add a version to this research dataset'
      using errcode = '42501';
  end if;

  if p_storage_path is null
     or p_storage_path !~* (
       '^' || p_project_id::text || '/' || p_dataset_id::text ||
       '/[0-9a-f-]{36}\.(csv|tsv|json|txt|pdf|png|jpe?g|webp|xlsx|xls|zip|mat|parquet)$'
     ) then
    raise exception 'Dataset object path is outside the project/dataset boundary'
      using errcode = '22023';
  end if;

  if p_storage_file_name is null
     or length(btrim(p_storage_file_name)) not between 1 and 255
     or p_media_type not in (
       'text/csv','text/tab-separated-values','application/json','text/plain',
       'application/pdf','image/png','image/jpeg','image/webp',
       'application/vnd.ms-excel',
       'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
       'application/zip','application/vnd.matlab.mat','application/vnd.apache.parquet'
     )
     or p_size_bytes is null or p_size_bytes not between 1 and 52428800
     or p_checksum_sha256 is null or p_checksum_sha256 !~ '^[a-f0-9]{64}$' then
    raise exception 'Dataset version metadata is invalid'
      using errcode = '22023';
  end if;

  if not exists (
    select 1
    from storage.objects as object
    where object.bucket_id = 'labmind-research-private'
      and object.name = p_storage_path
  ) then
    raise exception 'The uploaded private object was not found'
      using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_dataset_id::text, 0));

  select version.id, version.version_number, version.checksum_sha256
    into v_existing_id, v_existing_number, v_existing_checksum
  from public.research_dataset_versions as version
  where version.storage_bucket = 'labmind-research-private'
    and version.storage_path = p_storage_path;

  if found then
    if v_existing_checksum <> p_checksum_sha256 then
      raise exception 'This dataset object path is already registered with different content'
        using errcode = '22000';
    end if;
    return query select v_existing_id, v_existing_number, false;
    return;
  end if;

  select coalesce(max(version.version_number), 0) + 1
    into v_next_number
  from public.research_dataset_versions as version
  where version.dataset_id = p_dataset_id;

  insert into public.research_dataset_versions (
    project_id,
    dataset_id,
    version_number,
    storage_bucket,
    storage_path,
    storage_file_name,
    media_type,
    size_bytes,
    checksum_sha256,
    created_by
  ) values (
    p_project_id,
    p_dataset_id,
    v_next_number,
    'labmind-research-private',
    p_storage_path,
    btrim(p_storage_file_name),
    p_media_type,
    p_size_bytes,
    p_checksum_sha256,
    v_actor_id
  )
  returning id into v_new_id;

  update public.research_datasets as dataset
  set storage_bucket = 'labmind-research-private',
      storage_path = p_storage_path,
      storage_file_name = btrim(p_storage_file_name),
      media_type = p_media_type,
      size_bytes = p_size_bytes,
      checksum_sha256 = p_checksum_sha256
  where dataset.id = p_dataset_id
    and dataset.project_id = p_project_id;

  return query select v_new_id, v_next_number, true;
end;
$record_research_dataset_version$;

revoke execute on function public.record_research_dataset_version(
  uuid, uuid, text, text, text, bigint, text
) from public, anon, authenticated;
grant execute on function public.record_research_dataset_version(
  uuid, uuid, text, text, text, bigint, text
) to authenticated;

comment on table public.research_dataset_versions is
  'Append-only file-version history. Replacing the current dataset file creates a new version and retains previous objects for reproducibility.';
comment on table public.research_dataset_integrity_checks is
  'Append-only server-computed SHA-256 checks. Inserts are restricted to the server-side service role.';
comment on function public.record_research_dataset_version(
  uuid, uuid, text, text, text, bigint, text
) is
  'Only authenticated write path for immutable dataset file versions and current-file pointer updates.';

commit;
