begin;

create table if not exists public.institutions (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  institution_type text not null default 'university'
    check (institution_type in ('school','college','university','research-institute','industrial-training','corporate-r-and-d','independent-lab','other')),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.institution_memberships (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner','institution_admin','department_admin','faculty','researcher','student','technician','auditor','external_collaborator')),
  status text not null default 'active' check (status in ('invited','active','suspended')),
  joined_at timestamptz,
  created_at timestamptz not null default now(),
  unique (institution_id, user_id)
);

create table if not exists public.research_projects (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  title text not null,
  domain text not null,
  summary text not null default '',
  research_question text not null,
  hypothesis text not null default '',
  mode text not null check (mode in ('virtual','physical','hybrid','computational')),
  stage text not null default 'idea' check (stage in ('idea','literature','gap','question','methodology','design','data','analysis','validation','interpretation','documentation','collaboration','archive')),
  status text not null default 'active' check (status in ('active','on-hold','archived')),
  tags text[] not null default '{}',
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.research_project_members (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.research_projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'viewer' check (role in ('owner','editor','reviewer','viewer')),
  added_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (project_id, user_id)
);

create table if not exists public.research_citations (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.research_projects(id) on delete cascade,
  title text not null,
  authors text,
  publication_year integer check (publication_year is null or publication_year between 1400 and 2200),
  doi text,
  source_url text,
  verification_status text not null default 'unverified' check (verification_status in ('unverified','researcher-verified')),
  notes text not null default '',
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);

create table if not exists public.research_datasets (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.research_projects(id) on delete cascade,
  name text not null,
  source_description text not null,
  storage_bucket text,
  storage_path text,
  media_type text,
  size_bytes bigint check (size_bytes is null or size_bytes >= 0),
  checksum_sha256 text,
  license text,
  collected_at timestamptz,
  imported_at timestamptz not null default now(),
  units jsonb not null default '{}'::jsonb,
  provenance_notes text not null default '',
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  check ((storage_bucket is null and storage_path is null) or (storage_bucket is not null and storage_path is not null))
);

create table if not exists public.research_evidence (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.research_projects(id) on delete cascade,
  label text not null,
  evidence_kind text not null check (evidence_kind in ('observed','simulated','calculated','predicted','ai-generated')),
  source_description text not null,
  payload jsonb not null default '{}'::jsonb,
  method_version text,
  dataset_id uuid references public.research_datasets(id) on delete set null,
  validated boolean not null default false,
  validation_notes text not null default '',
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);

create index if not exists institution_memberships_user_idx on public.institution_memberships(user_id, status);
create index if not exists research_projects_institution_updated_idx on public.research_projects(institution_id, updated_at desc);
create index if not exists research_project_members_user_idx on public.research_project_members(user_id, project_id);
create index if not exists research_citations_project_idx on public.research_citations(project_id);
create index if not exists research_datasets_project_idx on public.research_datasets(project_id);
create index if not exists research_evidence_project_idx on public.research_evidence(project_id);

create or replace function public.research_touch_updated_at()
returns trigger language plpgsql set search_path = pg_catalog as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.is_active_institution_member(target_institution_id uuid)
returns boolean language sql stable security definer set search_path = pg_catalog as $$
  select exists (
    select 1 from public.institution_memberships membership
    where membership.institution_id = target_institution_id
      and membership.user_id = auth.uid()
      and membership.status = 'active'
  );
$$;

create or replace function public.is_institution_admin(target_institution_id uuid)
returns boolean language sql stable security definer set search_path = pg_catalog as $$
  select exists (
    select 1 from public.institution_memberships membership
    where membership.institution_id = target_institution_id
      and membership.user_id = auth.uid()
      and membership.status = 'active'
      and membership.role in ('owner','institution_admin')
  );
$$;

create or replace function public.is_institution_owner(target_institution_id uuid)
returns boolean language sql stable security definer set search_path = pg_catalog as $$
  select exists (
    select 1 from public.institution_memberships membership
    where membership.institution_id = target_institution_id
      and membership.user_id = auth.uid()
      and membership.status = 'active'
      and membership.role = 'owner'
  );
$$;

create or replace function public.can_view_research_project(target_project_id uuid)
returns boolean language sql stable security definer set search_path = pg_catalog as $labmind$
  select exists (
    select 1 from public.research_projects project
    where project.id = target_project_id
      and (
        (
          project.created_by = auth.uid()
          and public.is_active_institution_member(project.institution_id)
        )
        or public.is_institution_admin(project.institution_id)
        or exists (
          select 1 from public.research_project_members project_member
          where project_member.project_id = project.id
            and project_member.user_id = auth.uid()
            and public.is_active_institution_member(project.institution_id)
        )
      )
  );
$labmind$;

create or replace function public.can_edit_research_project(target_project_id uuid)
returns boolean language sql stable security definer set search_path = pg_catalog as $labmind$
  select exists (
    select 1 from public.research_projects project
    where project.id = target_project_id
      and (
        (
          project.created_by = auth.uid()
          and public.is_active_institution_member(project.institution_id)
        )
        or public.is_institution_admin(project.institution_id)
        or exists (
          select 1 from public.research_project_members project_member
          where project_member.project_id = project.id
            and project_member.user_id = auth.uid()
            and project_member.role in ('owner','editor')
            and public.is_active_institution_member(project.institution_id)
        )
      )
  );
$labmind$;

create or replace function public.can_manage_research_project(target_project_id uuid)
returns boolean language sql stable security definer set search_path = pg_catalog as $labmind$
  select exists (
    select 1 from public.research_projects project
    where project.id = target_project_id
      and (
        (
          project.created_by = auth.uid()
          and public.is_active_institution_member(project.institution_id)
        )
        or public.is_institution_admin(project.institution_id)
        or exists (
          select 1 from public.research_project_members project_member
          where project_member.project_id = project.id
            and project_member.user_id = auth.uid()
            and project_member.role = 'owner'
            and public.is_active_institution_member(project.institution_id)
        )
      )
  );
$labmind$;

create or replace function public.is_active_project_institution_member(
  target_project_id uuid,
  target_user_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $labmind$
  select exists (
    select 1
    from public.research_projects project
    join public.institution_memberships membership
      on membership.institution_id = project.institution_id
    where project.id = target_project_id
      and membership.user_id = target_user_id
      and membership.status = 'active'
  );
$labmind$;

create or replace function public.research_protect_institution_creator()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $protect_institution$
begin
  if new.created_by is distinct from old.created_by then
    raise exception 'Institution creator is immutable'
      using errcode = '42501';
  end if;
  return new;
end;
$protect_institution$;

create or replace function public.research_protect_project_tenant()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $protect_project$
begin
  if new.institution_id is distinct from old.institution_id
     or new.created_by is distinct from old.created_by then
    raise exception 'Research project institution and creator are immutable'
      using errcode = '42501';
  end if;
  return new;
end;
$protect_project$;

create or replace function public.research_bootstrap_institution_owner()
returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  insert into public.institution_memberships (institution_id, user_id, role, status, joined_at)
  values (new.id, new.created_by, 'owner', 'active', now())
  on conflict (institution_id, user_id) do nothing;
  return new;
end;
$$;

create or replace function public.research_bootstrap_project_owner()
returns trigger language plpgsql security definer set search_path = pg_catalog as $$
begin
  insert into public.research_project_members (project_id, user_id, role, added_by)
  values (new.id, new.created_by, 'owner', new.created_by)
  on conflict (project_id, user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists research_touch_institutions on public.institutions;
create trigger research_touch_institutions before update on public.institutions
for each row execute function public.research_touch_updated_at();
drop trigger if exists research_protect_institution_creator on public.institutions;
create trigger research_protect_institution_creator
before update on public.institutions
for each row execute function public.research_protect_institution_creator();

drop trigger if exists research_protect_project_tenant on public.research_projects;
create trigger research_protect_project_tenant
before update on public.research_projects
for each row execute function public.research_protect_project_tenant();

drop trigger if exists research_touch_projects on public.research_projects;
create trigger research_touch_projects before update on public.research_projects
for each row execute function public.research_touch_updated_at();
drop trigger if exists research_institution_owner_bootstrap on public.institutions;
create trigger research_institution_owner_bootstrap after insert on public.institutions
for each row execute function public.research_bootstrap_institution_owner();
drop trigger if exists research_project_owner_bootstrap on public.research_projects;
create trigger research_project_owner_bootstrap after insert on public.research_projects
for each row execute function public.research_bootstrap_project_owner();

revoke execute on function public.research_protect_institution_creator() from public, anon, authenticated;
revoke execute on function public.research_protect_project_tenant() from public, anon, authenticated;
revoke execute on function public.research_touch_updated_at() from public, anon, authenticated;
revoke execute on function public.research_bootstrap_institution_owner() from public, anon, authenticated;
revoke execute on function public.research_bootstrap_project_owner() from public, anon, authenticated;
revoke execute on function public.is_active_institution_member(uuid) from public, anon, authenticated;
revoke execute on function public.is_institution_admin(uuid) from public, anon, authenticated;
revoke execute on function public.is_institution_owner(uuid) from public, anon, authenticated;
revoke execute on function public.can_view_research_project(uuid) from public, anon, authenticated;
revoke execute on function public.can_edit_research_project(uuid) from public, anon, authenticated;
revoke execute on function public.can_manage_research_project(uuid) from public, anon, authenticated;
revoke execute on function public.is_active_project_institution_member(uuid, uuid) from public, anon, authenticated;
grant execute on function public.is_active_institution_member(uuid) to authenticated;
grant execute on function public.is_institution_admin(uuid) to authenticated;
grant execute on function public.is_institution_owner(uuid) to authenticated;
grant execute on function public.can_view_research_project(uuid) to authenticated;
grant execute on function public.can_edit_research_project(uuid) to authenticated;
grant execute on function public.can_manage_research_project(uuid) to authenticated;
grant execute on function public.is_active_project_institution_member(uuid, uuid) to authenticated;

alter table public.institutions enable row level security;
alter table public.institution_memberships enable row level security;
alter table public.research_projects enable row level security;
alter table public.research_project_members enable row level security;
alter table public.research_citations enable row level security;
alter table public.research_datasets enable row level security;
alter table public.research_evidence enable row level security;

revoke create on schema public from public, anon, authenticated;
grant usage on schema public to authenticated;
revoke all on table public.institutions, public.institution_memberships, public.research_projects, public.research_project_members, public.research_citations, public.research_datasets, public.research_evidence from public, anon, authenticated;
grant select, insert, update, delete on table public.institutions, public.institution_memberships, public.research_projects, public.research_project_members, public.research_citations, public.research_datasets, public.research_evidence to authenticated;

drop policy if exists "Institution members can view their institutions" on public.institutions;
create policy "Institution members can view their institutions" on public.institutions
for select using (created_by = auth.uid() or public.is_active_institution_member(id));
drop policy if exists "Authenticated users can create an institution" on public.institutions;
create policy "Authenticated users can create an institution" on public.institutions
for insert with check (created_by = auth.uid());
drop policy if exists "Institution admins can update institutions" on public.institutions;
create policy "Institution admins can update institutions" on public.institutions
for update using (public.is_institution_admin(id)) with check (public.is_institution_admin(id));
drop policy if exists "Institution owners can delete institutions" on public.institutions;
create policy "Institution owners can delete institutions" on public.institutions
for delete using (public.is_institution_owner(id));

drop policy if exists "Members can view institution memberships" on public.institution_memberships;
create policy "Members can view institution memberships" on public.institution_memberships
for select using (user_id = auth.uid() or public.is_institution_admin(institution_id));
drop policy if exists "Institution admins can add memberships" on public.institution_memberships;
create policy "Institution admins can add memberships" on public.institution_memberships
for insert with check (
  public.is_institution_admin(institution_id)
  and (
    role not in ('owner', 'institution_admin')
    or public.is_institution_owner(institution_id)
  )
);
drop policy if exists "Institution admins can update memberships" on public.institution_memberships;
create policy "Institution admins can update memberships" on public.institution_memberships
for update
using (
  public.is_institution_owner(institution_id)
  or (
    public.is_institution_admin(institution_id)
    and role not in ('owner', 'institution_admin')
  )
)
with check (
  public.is_institution_admin(institution_id)
  and (
    role not in ('owner', 'institution_admin')
    or public.is_institution_owner(institution_id)
  )
);
drop policy if exists "Institution admins can remove memberships" on public.institution_memberships;
create policy "Institution admins can remove memberships" on public.institution_memberships
for delete using (
  public.is_institution_owner(institution_id)
  or (
    public.is_institution_admin(institution_id)
    and role not in ('owner', 'institution_admin')
  )
);

drop policy if exists "Project collaborators can view projects" on public.research_projects;
create policy "Project collaborators can view projects" on public.research_projects
for select using (public.can_view_research_project(id));
drop policy if exists "Institution members can create projects" on public.research_projects;
create policy "Institution members can create projects" on public.research_projects
for insert with check (created_by = auth.uid() and public.is_active_institution_member(institution_id));
drop policy if exists "Project editors can update projects" on public.research_projects;
create policy "Project editors can update projects" on public.research_projects
for update using (public.can_edit_research_project(id)) with check (public.can_edit_research_project(id));
drop policy if exists "Project owners can delete projects" on public.research_projects;
create policy "Project owners can delete projects" on public.research_projects
for delete using (public.can_manage_research_project(id));

drop policy if exists "Project collaborators can view project members" on public.research_project_members;
create policy "Project collaborators can view project members" on public.research_project_members
for select using (public.can_view_research_project(project_id));
drop policy if exists "Project editors can add project members" on public.research_project_members;
create policy "Project editors can add project members" on public.research_project_members
for insert with check (
  added_by = auth.uid()
  and public.is_active_project_institution_member(project_id, user_id)
  and (
    (
      role in ('viewer', 'reviewer')
      and public.can_edit_research_project(project_id)
    )
    or (
      role in ('owner', 'editor')
      and public.can_manage_research_project(project_id)
    )
  )
);
drop policy if exists "Project owners can update project members" on public.research_project_members;
create policy "Project owners can update project members" on public.research_project_members
for update using (public.can_manage_research_project(project_id))
with check (
  public.can_manage_research_project(project_id)
  and public.is_active_project_institution_member(project_id, user_id)
);
drop policy if exists "Project owners can remove members" on public.research_project_members;
create policy "Project owners can remove members" on public.research_project_members
for delete using (public.can_manage_research_project(project_id) or (user_id = auth.uid() and role <> 'owner'));

drop policy if exists "Project collaborators can view citations" on public.research_citations;
create policy "Project collaborators can view citations" on public.research_citations
for select using (public.can_view_research_project(project_id));
drop policy if exists "Project editors can add citations" on public.research_citations;
create policy "Project editors can add citations" on public.research_citations
for insert with check (created_by = auth.uid() and public.can_edit_research_project(project_id));
drop policy if exists "Project editors can update citations" on public.research_citations;
create policy "Project editors can update citations" on public.research_citations
for update using (public.can_edit_research_project(project_id)) with check (public.can_edit_research_project(project_id));
drop policy if exists "Project editors can delete citations" on public.research_citations;
create policy "Project editors can delete citations" on public.research_citations
for delete using (public.can_edit_research_project(project_id));

drop policy if exists "Project collaborators can view datasets" on public.research_datasets;
create policy "Project collaborators can view datasets" on public.research_datasets
for select using (public.can_view_research_project(project_id));
drop policy if exists "Project editors can add datasets" on public.research_datasets;
create policy "Project editors can add datasets" on public.research_datasets
for insert with check (created_by = auth.uid() and public.can_edit_research_project(project_id));
drop policy if exists "Project editors can update datasets" on public.research_datasets;
create policy "Project editors can update datasets" on public.research_datasets
for update using (public.can_edit_research_project(project_id)) with check (public.can_edit_research_project(project_id));
drop policy if exists "Project editors can delete datasets" on public.research_datasets;
create policy "Project editors can delete datasets" on public.research_datasets
for delete using (public.can_edit_research_project(project_id));

drop policy if exists "Project collaborators can view evidence" on public.research_evidence;
create policy "Project collaborators can view evidence" on public.research_evidence
for select using (public.can_view_research_project(project_id));
drop policy if exists "Project editors can add evidence" on public.research_evidence;
create policy "Project editors can add evidence" on public.research_evidence
for insert with check (created_by = auth.uid() and public.can_edit_research_project(project_id));
drop policy if exists "Project editors can update evidence" on public.research_evidence;
create policy "Project editors can update evidence" on public.research_evidence
for update using (public.can_edit_research_project(project_id)) with check (public.can_edit_research_project(project_id));
drop policy if exists "Project editors can delete evidence" on public.research_evidence;
create policy "Project editors can delete evidence" on public.research_evidence
for delete using (public.can_edit_research_project(project_id));

comment on table public.institutions is 'Institution boundary for LabMind deployments.';
comment on table public.institution_memberships is 'Institution-scoped memberships and roles.';
comment on table public.research_projects is 'Institution-owned research projects and lifecycle state.';
comment on table public.research_project_members is 'Project-level collaboration roles.';
comment on table public.research_citations is 'Research references with explicit verification status.';
comment on table public.research_datasets is 'Dataset metadata and provenance; binary data belongs in private object storage.';
comment on table public.research_evidence is 'Evidence with explicit observed, simulated, calculated, predicted, or AI-generated provenance.';

commit;
