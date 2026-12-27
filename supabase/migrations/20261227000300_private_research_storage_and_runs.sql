begin;

-- Dataset objects live in a private bucket. Metadata remains in the research
-- table; no public URL or public bucket is created.
alter table public.research_datasets
  add column if not exists storage_file_name text;

alter table public.research_datasets
  drop constraint if exists research_datasets_storage_file_name_check;

alter table public.research_datasets
  add constraint research_datasets_storage_file_name_check
  check (
    storage_file_name is null
    or (length(storage_file_name) between 1 and 255)
  );

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'labmind-research-private',
  'labmind-research-private',
  false,
  52428800,
  array[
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
  ]::text[]
)
on conflict (id) do update
set
  name = excluded.name,
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Object names have the form project UUID / dataset UUID / random UUID.ext.
-- The helper functions fail closed on malformed paths and verify project and
-- dataset ownership before Storage policies allow access.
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

  if not public.can_edit_research_project(v_project_id) then
    return false;
  end if;

  return exists (
    select 1
    from public.research_datasets as dataset
    where dataset.id = v_dataset_id
      and dataset.project_id = v_project_id
      and dataset.storage_path is null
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
    and exists (
      select 1
      from public.research_datasets as dataset
      where dataset.id = v_dataset_id
        and dataset.project_id = v_project_id
        and dataset.storage_bucket = 'labmind-research-private'
        and dataset.storage_path = target_object_name
    );
exception
  when invalid_text_representation then
    return false;
end;
$can_read_research_dataset_object$;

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
        and dataset.storage_path is null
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

alter table storage.objects enable row level security;

drop policy if exists "LabMind collaborators can read private dataset objects"
  on storage.objects;
create policy "LabMind collaborators can read private dataset objects"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'labmind-research-private'
  and public.can_read_research_dataset_object(name)
);

drop policy if exists "LabMind project editors can upload dataset objects"
  on storage.objects;
create policy "LabMind project editors can upload dataset objects"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'labmind-research-private'
  and public.can_upload_research_dataset_object(name)
);

drop policy if exists "LabMind project editors can remove dataset objects"
  on storage.objects;
create policy "LabMind project editors can remove dataset objects"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'labmind-research-private'
  and public.can_delete_research_dataset_object(name)
);

-- Each saved experiment snapshot is immutable. Revisions distinguish multiple
-- snapshots for the same logical run number; source IDs make repeat saves
-- idempotent.
create table if not exists public.research_experiment_runs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.research_projects(id) on delete cascade,
  experiment_id text not null,
  source_workspace text not null
    check (source_workspace in ('workspace','circuit')),
  source_snapshot_id text not null
    check (length(source_snapshot_id) between 1 and 160),
  run_number integer not null default 0
    check (run_number between 0 and 1000000),
  revision_number integer not null
    check (revision_number between 1 and 1000000),
  provenance_kind text not null
    check (provenance_kind in ('calculated','estimated','simulated')),
  method_version text not null
    check (length(method_version) between 1 and 128),
  engine_version text not null
    check (length(engine_version) between 1 and 128),
  recorded_at timestamptz not null,
  snapshot jsonb not null
    check (
      jsonb_typeof(snapshot) = 'object'
      and octet_length(snapshot::text) <= 1048576
    ),
  snapshot_sha256 text not null
    check (snapshot_sha256 ~ '^[a-f0-9]{64}$'),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint research_experiment_runs_project_experiment_fk
    foreign key (project_id, experiment_id)
    references public.research_project_experiments(project_id, experiment_id)
    on delete restrict,
  constraint research_experiment_runs_source_unique
    unique (project_id, experiment_id, source_workspace, source_snapshot_id),
  constraint research_experiment_runs_revision_unique
    unique (project_id, experiment_id, source_workspace, run_number, revision_number),
  constraint research_experiment_runs_project_id_unique
    unique (project_id, id)
);

alter table public.research_evidence
  add column if not exists experiment_run_id uuid;

alter table public.research_evidence
  drop constraint if exists research_evidence_experiment_run_same_project_fkey;

alter table public.research_evidence
  add constraint research_evidence_experiment_run_same_project_fkey
  foreign key (project_id, experiment_run_id)
  references public.research_experiment_runs(project_id, id)
  on delete restrict;

create index if not exists research_evidence_experiment_run_idx
  on public.research_evidence(project_id, experiment_run_id)
  where experiment_run_id is not null;

create index if not exists research_experiment_runs_project_recorded_idx
  on public.research_experiment_runs(project_id, recorded_at desc);
create index if not exists research_experiment_runs_experiment_recorded_idx
  on public.research_experiment_runs(project_id, experiment_id, recorded_at desc);

create or replace function public.research_experiment_runs_immutable()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $research_experiment_runs_immutable$
begin
  raise exception 'Experiment run snapshots are immutable; create a new revision instead'
    using errcode = '42501';
end;
$research_experiment_runs_immutable$;

drop trigger if exists research_experiment_runs_immutable
  on public.research_experiment_runs;
create trigger research_experiment_runs_immutable
before update or delete on public.research_experiment_runs
for each row execute function public.research_experiment_runs_immutable();

revoke execute on function public.research_experiment_runs_immutable()
  from public, anon, authenticated;

alter table public.research_experiment_runs enable row level security;
revoke all on table public.research_experiment_runs from public, anon, authenticated;
grant select on table public.research_experiment_runs to authenticated;

drop policy if exists "Project collaborators can view immutable experiment runs"
  on public.research_experiment_runs;
create policy "Project collaborators can view immutable experiment runs"
on public.research_experiment_runs
for select
to authenticated
using (public.can_view_research_project(project_id));

-- The SECURITY DEFINER RPC is the only authenticated write path. It checks
-- the linked experiment and edit permission, serializes revision assignment,
-- and returns the existing row when the same source snapshot is saved twice.
create or replace function public.record_research_experiment_run(
  p_project_id uuid,
  p_experiment_id text,
  p_source_workspace text,
  p_source_snapshot_id text,
  p_run_number integer,
  p_provenance_kind text,
  p_method_version text,
  p_engine_version text,
  p_recorded_at timestamptz,
  p_snapshot jsonb,
  p_snapshot_sha256 text
)
returns table (
  run_record_id uuid,
  revision_number integer,
  created boolean
)
language plpgsql
security definer
set search_path = pg_catalog
as $record_research_experiment_run$
declare
  v_actor_id uuid := auth.uid();
  v_revision integer;
  v_existing_id uuid;
  v_existing_revision integer;
  v_existing_checksum text;
  v_new_id uuid;
begin
  if v_actor_id is null then
    raise exception 'Sign in before saving an experiment run'
      using errcode = '42501';
  end if;

  if p_experiment_id is null or length(btrim(p_experiment_id)) not between 1 and 160 then
    raise exception 'Experiment ID must contain between 1 and 160 characters'
      using errcode = '22023';
  end if;

  if p_source_workspace not in ('workspace','circuit') then
    raise exception 'Unsupported experiment run source'
      using errcode = '22023';
  end if;

  if p_source_snapshot_id is null
     or length(p_source_snapshot_id) not between 1 and 160 then
    raise exception 'Source snapshot ID must contain between 1 and 160 characters'
      using errcode = '22023';
  end if;

  if p_run_number is null or p_run_number < 0 or p_run_number > 1000000 then
    raise exception 'Run number is outside the supported range'
      using errcode = '22023';
  end if;

  if p_provenance_kind not in ('calculated','estimated','simulated') then
    raise exception 'Unsupported experiment run provenance'
      using errcode = '22023';
  end if;

  if p_method_version is null or length(p_method_version) not between 1 and 128
     or p_engine_version is null or length(p_engine_version) not between 1 and 128 then
    raise exception 'Method and engine versions are required'
      using errcode = '22023';
  end if;

  if p_recorded_at is null
     or p_snapshot is null
     or jsonb_typeof(p_snapshot) <> 'object'
     or octet_length(p_snapshot::text) > 1048576 then
    raise exception 'Snapshot must be a JSON object no larger than one MiB'
      using errcode = '22023';
  end if;

  if p_snapshot_sha256 is null
     or p_snapshot_sha256 !~ '^[a-f0-9]{64}$' then
    raise exception 'Snapshot SHA-256 checksum is invalid'
      using errcode = '22023';
  end if;

  if not public.can_edit_research_project(p_project_id)
     or not exists (
       select 1
       from public.research_project_experiments as linked
       where linked.project_id = p_project_id
         and linked.experiment_id = p_experiment_id
     ) then
    raise exception 'You cannot save runs for this unlinked or inaccessible experiment'
      using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(
      p_project_id::text || ':' || p_experiment_id || ':' ||
      p_source_workspace || ':snapshot:' || p_source_snapshot_id,
      0
    )
  );

  select run_record.id, run_record.revision_number, run_record.snapshot_sha256
    into v_existing_id, v_existing_revision, v_existing_checksum
  from public.research_experiment_runs as run_record
  where run_record.project_id = p_project_id
    and run_record.experiment_id = p_experiment_id
    and run_record.source_workspace = p_source_workspace
    and run_record.source_snapshot_id = p_source_snapshot_id;

  if found then
    if v_existing_checksum <> p_snapshot_sha256 then
      raise exception 'Source snapshot ID already exists with different content'
        using errcode = '22000';
    end if;
    return query select v_existing_id, v_existing_revision, false;
    return;
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(
      p_project_id::text || ':' || p_experiment_id || ':' ||
      p_source_workspace || ':' || p_run_number::text,
      0
    )
  );

  -- Re-check after the lock so concurrent repeat saves cannot create a second
  -- revision for the same source snapshot.
  select run_record.id, run_record.revision_number, run_record.snapshot_sha256
    into v_existing_id, v_existing_revision, v_existing_checksum
  from public.research_experiment_runs as run_record
  where run_record.project_id = p_project_id
    and run_record.experiment_id = p_experiment_id
    and run_record.source_workspace = p_source_workspace
    and run_record.source_snapshot_id = p_source_snapshot_id;

  if found then
    if v_existing_checksum <> p_snapshot_sha256 then
      raise exception 'Source snapshot ID already exists with different content'
        using errcode = '22000';
    end if;
    return query select v_existing_id, v_existing_revision, false;
    return;
  end if;

  select coalesce(max(run_record.revision_number), 0) + 1
    into v_revision
  from public.research_experiment_runs as run_record
  where run_record.project_id = p_project_id
    and run_record.experiment_id = p_experiment_id
    and run_record.source_workspace = p_source_workspace
    and run_record.run_number = p_run_number;

  insert into public.research_experiment_runs (
    project_id,
    experiment_id,
    source_workspace,
    source_snapshot_id,
    run_number,
    revision_number,
    provenance_kind,
    method_version,
    engine_version,
    recorded_at,
    snapshot,
    snapshot_sha256,
    created_by
  )
  values (
    p_project_id,
    p_experiment_id,
    p_source_workspace,
    p_source_snapshot_id,
    p_run_number,
    v_revision,
    p_provenance_kind,
    p_method_version,
    p_engine_version,
    p_recorded_at,
    p_snapshot,
    p_snapshot_sha256,
    v_actor_id
  )
  returning id into v_new_id;

  return query select v_new_id, v_revision, true;
end;
$record_research_experiment_run$;

revoke execute on function public.record_research_experiment_run(
  uuid, text, text, text, integer, text, text, text, timestamptz, jsonb, text
) from public, anon, authenticated;
grant execute on function public.record_research_experiment_run(
  uuid, text, text, text, integer, text, text, text, timestamptz, jsonb, text
) to authenticated;

-- Do not allow a metadata-only dataset delete to orphan an attached private object.
drop policy if exists "Project editors can delete datasets" on public.research_datasets;
drop policy if exists "Project editors can delete datasets without stored files"
  on public.research_datasets;
create policy "Project editors can delete datasets without stored files"
on public.research_datasets
for delete
using (
  public.can_edit_research_project(project_id)
  and storage_path is null
);

comment on table public.research_datasets is
  'Dataset provenance metadata; attached binary objects are stored in the private LabMind research bucket.';
comment on table public.research_experiment_runs is
  'Append-only, project-scoped snapshots of linked experiment runs with source provenance, checksums, and revisions.';
comment on function public.record_research_experiment_run(
  uuid, text, text, text, integer, text, text, text, timestamptz, jsonb, text
) is
  'The only authenticated write path for immutable experiment-run snapshots. Repeat saves of the same source snapshot are idempotent.';

commit;
