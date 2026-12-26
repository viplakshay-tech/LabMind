begin;

alter table public.research_evidence
  drop constraint if exists research_evidence_evidence_kind_check;

alter table public.research_evidence
  add constraint research_evidence_evidence_kind_check
  check (
    evidence_kind in (
      'observed',
      'simulated',
      'calculated',
      'estimated',
      'predicted',
      'ai-generated'
    )
  );

comment on column public.research_evidence.evidence_kind is
  'Evidence origin; estimated template outputs remain distinct from calculated results, simulation output, predictions, and observations.';

commit;
