begin;

-- Evidence may only reference a dataset belonging to the same research project.
alter table public.research_datasets
  add constraint research_datasets_project_id_id_unique
  unique (project_id, id);

alter table public.research_evidence
  drop constraint if exists research_evidence_dataset_id_fkey;

alter table public.research_evidence
  add constraint research_evidence_dataset_same_project_fkey
  foreign key (project_id, dataset_id)
  references public.research_datasets(project_id, id)
  on delete restrict;

comment on constraint research_evidence_dataset_same_project_fkey
  on public.research_evidence is
  'Prevents evidence in one research project from referencing a dataset owned by another project.';

commit;