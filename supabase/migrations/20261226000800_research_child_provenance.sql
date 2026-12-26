begin;

create or replace function public.research_protect_research_child_provenance()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $research_child_provenance$
begin
  if new.project_id is distinct from old.project_id
     or new.created_by is distinct from old.created_by then
    raise exception 'Research child project and creator provenance are immutable'
      using errcode = '42501';
  end if;
  return new;
end;
$research_child_provenance$;

create or replace function public.research_protect_experiment_link_provenance()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $experiment_link_provenance$
begin
  if new.project_id is distinct from old.project_id
     or new.linked_by is distinct from old.linked_by then
    raise exception 'Research experiment link project and linker provenance are immutable'
      using errcode = '42501';
  end if;
  return new;
end;
$experiment_link_provenance$;

create or replace function public.research_protect_project_member_identity()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $project_member_identity$
begin
  if new.project_id is distinct from old.project_id
     or new.user_id is distinct from old.user_id then
    raise exception 'Research project member identity is immutable'
      using errcode = '42501';
  end if;
  return new;
end;
$project_member_identity$;

drop trigger if exists research_protect_citation_provenance on public.research_citations;
create trigger research_protect_citation_provenance
before update on public.research_citations
for each row execute function public.research_protect_research_child_provenance();

drop trigger if exists research_protect_dataset_provenance on public.research_datasets;
create trigger research_protect_dataset_provenance
before update on public.research_datasets
for each row execute function public.research_protect_research_child_provenance();

drop trigger if exists research_protect_evidence_provenance on public.research_evidence;
create trigger research_protect_evidence_provenance
before update on public.research_evidence
for each row execute function public.research_protect_research_child_provenance();

drop trigger if exists research_protect_gap_provenance on public.research_gap_candidates;
create trigger research_protect_gap_provenance
before update on public.research_gap_candidates
for each row execute function public.research_protect_research_child_provenance();

drop trigger if exists research_protect_methodology_provenance on public.research_methodologies;
create trigger research_protect_methodology_provenance
before update on public.research_methodologies
for each row execute function public.research_protect_research_child_provenance();

drop trigger if exists research_protect_experiment_link_provenance on public.research_project_experiments;
create trigger research_protect_experiment_link_provenance
before update on public.research_project_experiments
for each row execute function public.research_protect_experiment_link_provenance();

drop trigger if exists research_protect_project_member_identity on public.research_project_members;
create trigger research_protect_project_member_identity
before update on public.research_project_members
for each row execute function public.research_protect_project_member_identity();

revoke execute on function public.research_protect_research_child_provenance() from public, anon, authenticated;
revoke execute on function public.research_protect_experiment_link_provenance() from public, anon, authenticated;
revoke execute on function public.research_protect_project_member_identity() from public, anon, authenticated;

commit;