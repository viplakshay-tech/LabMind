begin;

create table if not exists public.research_gap_candidates (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.research_projects(id) on delete cascade,
  title text not null,
  description text not null,
  evidence_rationale text not null default '',
  origin text not null default 'researcher-authored'
    check (origin in ('researcher-authored', 'ai-suggested')),
  status text not null default 'candidate'
    check (status in ('candidate', 'under-review', 'reviewed', 'rejected')),
  review_notes text not null default '',
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (project_id, id)
);

create unique index if not exists research_citations_project_id_id_uidx
  on public.research_citations(project_id, id);

create table if not exists public.research_gap_candidate_citations (
  project_id uuid not null,
  gap_candidate_id uuid not null,
  citation_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (project_id, gap_candidate_id, citation_id),
  foreign key (project_id, gap_candidate_id)
    references public.research_gap_candidates(project_id, id) on delete cascade,
  foreign key (project_id, citation_id)
    references public.research_citations(project_id, id) on delete cascade
);

create table if not exists public.research_methodologies (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.research_projects(id) on delete cascade,
  title text not null,
  approach text not null,
  variables text not null default '',
  controls text not null default '',
  procedure text not null default '',
  assumptions text not null default '',
  limitations text not null default '',
  method_version text not null default 'v1',
  status text not null default 'draft' check (status in ('draft', 'reviewed')),
  created_by uuid not null references auth.users(id) on delete restrict,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists research_gap_candidates_project_idx
  on public.research_gap_candidates(project_id, created_at desc);
create index if not exists research_methodologies_project_idx
  on public.research_methodologies(project_id, updated_at desc);

create or replace function public.research_touch_methodology_updated_at()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists research_touch_methodologies on public.research_methodologies;
create trigger research_touch_methodologies
before update on public.research_methodologies
for each row execute function public.research_touch_methodology_updated_at();

revoke execute on function public.research_touch_methodology_updated_at() from public, anon, authenticated;
revoke all on table public.research_gap_candidates, public.research_gap_candidate_citations, public.research_methodologies from public, anon, authenticated;
grant select, insert, update, delete on table public.research_gap_candidates, public.research_gap_candidate_citations, public.research_methodologies to authenticated;

alter table public.research_gap_candidates enable row level security;
alter table public.research_gap_candidate_citations enable row level security;
alter table public.research_methodologies enable row level security;

drop policy if exists "Project collaborators can view gap candidates" on public.research_gap_candidates;
create policy "Project collaborators can view gap candidates"
on public.research_gap_candidates for select
using (public.can_view_research_project(project_id));

drop policy if exists "Project editors can add gap candidates" on public.research_gap_candidates;
create policy "Project editors can add gap candidates"
on public.research_gap_candidates for insert
with check (
  created_by = auth.uid()
  and public.can_edit_research_project(project_id)
);

drop policy if exists "Project editors can update gap candidates" on public.research_gap_candidates;
create policy "Project editors can update gap candidates"
on public.research_gap_candidates for update
using (public.can_edit_research_project(project_id))
with check (public.can_edit_research_project(project_id));

drop policy if exists "Project editors can delete gap candidates" on public.research_gap_candidates;
create policy "Project editors can delete gap candidates"
on public.research_gap_candidates for delete
using (public.can_edit_research_project(project_id));

drop policy if exists "Project collaborators can view gap source links" on public.research_gap_candidate_citations;
create policy "Project collaborators can view gap source links"
on public.research_gap_candidate_citations for select
using (public.can_view_research_project(project_id));

drop policy if exists "Project editors can add gap source links" on public.research_gap_candidate_citations;
create policy "Project editors can add gap source links"
on public.research_gap_candidate_citations for insert
with check (public.can_edit_research_project(project_id));

drop policy if exists "Project editors can remove gap source links" on public.research_gap_candidate_citations;
create policy "Project editors can remove gap source links"
on public.research_gap_candidate_citations for delete
using (public.can_edit_research_project(project_id));

drop policy if exists "Project collaborators can view methodologies" on public.research_methodologies;
create policy "Project collaborators can view methodologies"
on public.research_methodologies for select
using (public.can_view_research_project(project_id));

drop policy if exists "Project editors can add methodologies" on public.research_methodologies;
create policy "Project editors can add methodologies"
on public.research_methodologies for insert
with check (
  created_by = auth.uid()
  and public.can_edit_research_project(project_id)
);

drop policy if exists "Project editors can update methodologies" on public.research_methodologies;
create policy "Project editors can update methodologies"
on public.research_methodologies for update
using (public.can_edit_research_project(project_id))
with check (public.can_edit_research_project(project_id));

drop policy if exists "Project editors can delete methodologies" on public.research_methodologies;
create policy "Project editors can delete methodologies"
on public.research_methodologies for delete
using (public.can_edit_research_project(project_id));

comment on table public.research_gap_candidates is
  'Researcher-reviewed candidate research gaps. AI suggestions remain labelled as suggestions.';
comment on table public.research_gap_candidate_citations is
  'Links candidate gaps to citations within the same research project.';
comment on table public.research_methodologies is
  'Versioned methodology and experiment-design records for a research project.';

commit;
