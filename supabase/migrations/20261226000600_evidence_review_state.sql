begin;

alter table public.research_evidence
  add column if not exists reviewed boolean not null default false,
  add column if not exists review_notes text not null default '',
  add column if not exists reviewed_by uuid references auth.users(id) on delete set null,
  add column if not exists reviewed_at timestamptz;

comment on column public.research_evidence.reviewed is
  'Whether a researcher has recorded a review of this evidence item; this is not technical validation.';
comment on column public.research_evidence.validated is
  'Whether domain-specific validation has been performed and recorded, separate from researcher review.';

commit;
