begin;

create table if not exists public.research_project_experiments (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.research_projects(id) on delete cascade,
  experiment_id text not null,
  title text not null,
  department text not null default '',
  subject text not null default '',
  engine_type text not null default '',
  linked_by uuid not null references auth.users(id) on delete restrict,
  linked_at timestamptz not null default now(),
  unique (project_id, experiment_id)
);

create index if not exists research_project_experiments_project_idx
  on public.research_project_experiments(project_id, linked_at desc);

alter table public.research_project_experiments enable row level security;
revoke all on table public.research_project_experiments from public, anon, authenticated;
grant select, insert, update, delete on table public.research_project_experiments to authenticated;

drop policy if exists "Project collaborators can view linked experiments" on public.research_project_experiments;
create policy "Project collaborators can view linked experiments"
on public.research_project_experiments for select
using (public.can_view_research_project(project_id));

drop policy if exists "Project editors can link experiments" on public.research_project_experiments;
create policy "Project editors can link experiments"
on public.research_project_experiments for insert
with check (
  linked_by = auth.uid()
  and public.can_edit_research_project(project_id)
);

drop policy if exists "Project editors can update experiment links" on public.research_project_experiments;
create policy "Project editors can update experiment links"
on public.research_project_experiments for update
using (public.can_edit_research_project(project_id))
with check (public.can_edit_research_project(project_id));

drop policy if exists "Project editors can unlink experiments" on public.research_project_experiments;
create policy "Project editors can unlink experiments"
on public.research_project_experiments for delete
using (public.can_edit_research_project(project_id));

comment on table public.research_project_experiments is
  'Links research projects to catalogue experiments for traceable workflows.';

commit;
