begin;

alter table public.research_citations
  add column if not exists abstract text not null default '',
  add column if not exists methods_summary text not null default '',
  add column if not exists key_findings text not null default '',
  add column if not exists limitations text not null default '',
  add column if not exists relevance_notes text not null default '',
  add column if not exists screening_status text not null default 'not-screened',
  add column if not exists screened_by uuid references auth.users(id) on delete set null,
  add column if not exists screened_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

alter table public.research_citations
  drop constraint if exists research_citations_screening_status_check;

alter table public.research_citations
  add constraint research_citations_screening_status_check
  check (screening_status in ('not-screened', 'include', 'exclude'));

create index if not exists research_citations_project_screening_idx
  on public.research_citations(project_id, screening_status);

create index if not exists research_citations_literature_search_idx
  on public.research_citations using gin (
    to_tsvector(
      'english',
      coalesce(title, '') || ' ' ||
      coalesce(abstract, '') || ' ' ||
      coalesce(methods_summary, '') || ' ' ||
      coalesce(key_findings, '') || ' ' ||
      coalesce(limitations, '') || ' ' ||
      coalesce(relevance_notes, '')
    )
  );

create or replace function public.research_touch_citation_updated_at()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists research_touch_citations on public.research_citations;
create trigger research_touch_citations
before update on public.research_citations
for each row execute function public.research_touch_citation_updated_at();

revoke execute on function public.research_touch_citation_updated_at() from public, anon, authenticated;

comment on column public.research_citations.screening_status is
  'Researcher decision for the literature review set; separate from source verification status.';
comment on column public.research_citations.relevance_notes is
  'Researcher-authored screening rationale, inclusion/exclusion reasoning, and relevance notes.';

commit;
