begin;

-- Grants and RLS are separate controls; verify the migration grants explicitly.
do $preflight$
begin
  if has_table_privilege('anon', 'public.research_projects', 'select')
     or has_table_privilege('anon', 'public.research_projects', 'insert') then
    raise exception 'Security failed: anon has direct access to research projects';
  end if;

  if not has_table_privilege('authenticated', 'public.research_projects', 'select')
     or not has_table_privilege('authenticated', 'public.research_projects', 'insert')
     or not has_table_privilege('authenticated', 'public.research_projects', 'update')
     or not has_table_privilege('authenticated', 'public.research_projects', 'delete') then
    raise exception 'Security failed: authenticated is missing expected research project grants';
  end if;

  if has_function_privilege('anon', 'public.can_view_research_project(uuid)', 'execute') then
    raise exception 'Security failed: anon can execute the project access helper';
  end if;

  if not has_function_privilege('authenticated', 'public.can_view_research_project(uuid)', 'execute') then
    raise exception 'Security failed: authenticated cannot execute the project access helper';
  end if;

  raise notice 'PASS: table grants and helper-function execute grants are restricted';
end;
$preflight$;

insert into auth.users (id) values
  ('10000000-0000-4000-8000-000000000001'),
  ('10000000-0000-4000-8000-000000000002'),
  ('10000000-0000-4000-8000-000000000003');

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);

insert into public.institutions (id, name, slug, created_by)
values (
  '20000000-0000-4000-8000-000000000001',
  'LabMind RLS Test Institution',
  'labmind-rls-test-institution',
  auth.uid()
);

insert into public.institution_memberships (institution_id, user_id, role, status, joined_at)
values
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002', 'student', 'active', now()),
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000003', 'student', 'active', now());

insert into public.research_projects (id, institution_id, title, domain, research_question, mode, created_by)
values
  ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'RLS visibility project', 'Engineering', 'Can project data be isolated?', 'computational', auth.uid()),
  ('30000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', 'Dataset isolation project', 'Engineering', 'Can evidence be scoped to project datasets?', 'computational', auth.uid());

insert into public.research_project_members (project_id, user_id, role, added_by)
values ('30000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002', 'editor', auth.uid());

insert into public.research_datasets (id, project_id, name, source_description, created_by)
values (
  '40000000-0000-4000-8000-000000000001',
  '30000000-0000-4000-8000-000000000001',
  'Project A dataset',
  'Synthetic CI-only RLS fixture',
  auth.uid()
);

insert into public.research_citations (id, project_id, title, created_by) values (
  '50000000-0000-4000-8000-000000000001',
  '30000000-0000-4000-8000-000000000001',
  'Authorship fixture citation',
  auth.uid()
);

insert into public.research_evidence (id, project_id, label, evidence_kind, source_description, created_by) values (
  '60000000-0000-4000-8000-000000000001',
  '30000000-0000-4000-8000-000000000001',
  'Authorship fixture evidence',
  'observed',
  'Synthetic CI-only fixture',
  auth.uid()
);

insert into public.research_gap_candidates (id, project_id, title, description, created_by) values (
  '70000000-0000-4000-8000-000000000001',
  '30000000-0000-4000-8000-000000000001',
  'Authorship fixture gap',
  'Synthetic candidate used to verify immutable creator fields.',
  auth.uid()
);

insert into public.research_methodologies (id, project_id, title, approach, created_by) values (
  '80000000-0000-4000-8000-000000000001',
  '30000000-0000-4000-8000-000000000001',
  'Authorship fixture method',
  'Synthetic method used to verify immutable creator fields.',
  auth.uid()
);

insert into public.research_project_experiments (id, project_id, experiment_id, title, linked_by) values (
  '90000000-0000-4000-8000-000000000001',
  '30000000-0000-4000-8000-000000000001',
  'rls-smoke-experiment',
  'Authorship fixture experiment',
  auth.uid()
);
-- A project editor may view their own project but must not grant editor/owner roles.
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
do $project_editor_test$
declare
  visible_projects integer;
begin
  select count(*) into visible_projects
  from public.research_projects
  where id = '30000000-0000-4000-8000-000000000001';
  if visible_projects <> 1 then
    raise exception 'RLS failed: project editor could not see their project';
  end if;

  begin
    insert into public.research_project_members (project_id, user_id, role, added_by)
    values (
      '30000000-0000-4000-8000-000000000001',
      '10000000-0000-4000-8000-000000000003',
      'editor',
      auth.uid()
    );
    raise exception 'RLS failed: project editor escalated another member to editor';
  exception
    when insufficient_privilege then
      raise notice 'PASS: project editor cannot grant elevated roles';
  end;


  begin
    update public.research_citations
    set created_by = auth.uid()
    where id = '50000000-0000-4000-8000-000000000001';
    raise exception 'Security failed: editor changed citation creator';
  exception
    when insufficient_privilege then
      raise notice 'PASS: citation creator provenance is immutable';
  end;

  begin
    update public.research_datasets
    set created_by = auth.uid()
    where id = '40000000-0000-4000-8000-000000000001';
    raise exception 'Security failed: editor changed dataset creator';
  exception
    when insufficient_privilege then
      raise notice 'PASS: dataset creator provenance is immutable';
  end;

  begin
    update public.research_evidence
    set created_by = auth.uid()
    where id = '60000000-0000-4000-8000-000000000001';
    raise exception 'Security failed: editor changed evidence creator';
  exception
    when insufficient_privilege then
      raise notice 'PASS: evidence creator provenance is immutable';
  end;

  begin
    update public.research_gap_candidates
    set created_by = auth.uid()
    where id = '70000000-0000-4000-8000-000000000001';
    raise exception 'Security failed: editor changed gap creator';
  exception
    when insufficient_privilege then
      raise notice 'PASS: research-gap creator provenance is immutable';
  end;

  begin
    update public.research_methodologies
    set created_by = auth.uid()
    where id = '80000000-0000-4000-8000-000000000001';
    raise exception 'Security failed: editor changed methodology creator';
  exception
    when insufficient_privilege then
      raise notice 'PASS: methodology creator provenance is immutable';
  end;

  begin
    update public.research_project_experiments
    set linked_by = auth.uid()
    where id = '90000000-0000-4000-8000-000000000001';
    raise exception 'Security failed: editor changed experiment linker';
  exception
    when insufficient_privilege then
      raise notice 'PASS: experiment-link authorship is immutable';
  end;

  begin
    update public.research_projects
    set created_by = auth.uid()
    where id = '30000000-0000-4000-8000-000000000001';
    raise exception 'Security failed: project editor changed the project creator';
  exception
    when insufficient_privilege then
      raise notice 'PASS: project creator cannot be replaced by an editor';
  end;
end;
$project_editor_test$;

-- Project owners can manage memberships, but cannot mutate row identity.
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
do $project_member_identity_test$
begin
  begin
    update public.research_project_members
    set user_id = '10000000-0000-4000-8000-000000000003'
    where project_id = '30000000-0000-4000-8000-000000000001'
      and user_id = '10000000-0000-4000-8000-000000000002';
    raise exception 'Security failed: owner changed project membership identity';
  exception
    when insufficient_privilege then
      raise notice 'PASS: project membership identity is immutable';
  end;
end;
$project_member_identity_test$;

-- An institution admin cannot promote another member to owner/admin.
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
update public.institution_memberships
set role = 'institution_admin'
where institution_id = '20000000-0000-4000-8000-000000000001'
  and user_id = '10000000-0000-4000-8000-000000000002';

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
do $institution_role_test$
declare
  affected_rows integer;
begin
  begin
    update public.institution_memberships
    set role = 'institution_admin'
    where institution_id = '20000000-0000-4000-8000-000000000001'
      and user_id = '10000000-0000-4000-8000-000000000003';
    raise exception 'RLS failed: institution admin promoted another member to admin';
  exception
    when insufficient_privilege then
      raise notice 'PASS: institution admin cannot grant elevated institution roles';
  end;

  delete from public.institution_memberships
  where institution_id = '20000000-0000-4000-8000-000000000001'
    and user_id = '10000000-0000-4000-8000-000000000001';
  get diagnostics affected_rows = row_count;
  if affected_rows <> 0 then
    raise exception 'RLS failed: institution admin removed the institution owner';
  end if;
  raise notice 'PASS: institution admin cannot remove the owner membership';

  begin
    update public.institutions
    set created_by = auth.uid()
    where id = '20000000-0000-4000-8000-000000000001';
    raise exception 'Security failed: institution admin changed the institution creator';
  exception
    when insufficient_privilege then
      raise notice 'PASS: institution creator cannot be replaced by an admin';
  end;
end;
$institution_role_test$;

-- Suspending an institution member revokes project access even if project membership remains.
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
update public.institution_memberships
set status = 'suspended'
where institution_id = '20000000-0000-4000-8000-000000000001'
  and user_id = '10000000-0000-4000-8000-000000000002';

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
do $suspended_member_test$
declare
  visible_projects integer;
begin
  select count(*) into visible_projects
  from public.research_projects
  where id = '30000000-0000-4000-8000-000000000001';
  if visible_projects <> 0 then
    raise exception 'RLS failed: suspended institution member retained project access';
  end if;
  raise notice 'PASS: suspended institution member loses project access';
end;
$suspended_member_test$;

-- An active institution member who is not a project collaborator must not see the project.
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
do $non_collaborator_test$
declare
  visible_projects integer;
begin
  select count(*) into visible_projects
  from public.research_projects
  where id = '30000000-0000-4000-8000-000000000001';
  if visible_projects <> 0 then
    raise exception 'RLS failed: non-collaborator could see a private project';
  end if;
  raise notice 'PASS: non-collaborator cannot see the project';
end;
$non_collaborator_test$;

-- Evidence in project B must not reference a dataset from project A.
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
do $cross_project_dataset_test$
begin
  begin
    insert into public.research_evidence (
      project_id, label, evidence_kind, source_description, dataset_id, created_by
    ) values (
      '30000000-0000-4000-8000-000000000002',
      'Cross-project dataset reference attempt',
      'observed',
      'Synthetic CI-only RLS fixture',
      '40000000-0000-4000-8000-000000000001',
      auth.uid()
    );
    raise exception 'Integrity failed: evidence referenced a dataset from another project';
  exception
    when foreign_key_violation then
      raise notice 'PASS: evidence cannot reference another project dataset';
  end;
end;
$cross_project_dataset_test$;

rollback;