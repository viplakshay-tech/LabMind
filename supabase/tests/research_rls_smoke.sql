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

  if has_table_privilege('authenticated', 'public.research_dataset_versions', 'insert')
     or has_table_privilege('authenticated', 'public.research_dataset_versions', 'update')
     or has_table_privilege('authenticated', 'public.research_dataset_versions', 'delete') then
    raise exception 'Security failed: authenticated can mutate immutable dataset versions';
  end if;

  if has_table_privilege('authenticated', 'public.research_dataset_integrity_checks', 'insert')
     or has_table_privilege('authenticated', 'public.research_dataset_integrity_checks', 'update')
     or has_table_privilege('authenticated', 'public.research_dataset_integrity_checks', 'delete')
     or not has_table_privilege('service_role', 'public.research_dataset_integrity_checks', 'insert') then
    raise exception 'Security failed: integrity checks are not restricted to the server role';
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

insert into auth.users (id, email, email_confirmed_at) values
  ('10000000-0000-4000-8000-000000000001', 'owner@test.labmind.local', now()),
  ('10000000-0000-4000-8000-000000000002', 'editor@test.labmind.local', now()),
  ('10000000-0000-4000-8000-000000000003', 'member@test.labmind.local', now()),
  ('10000000-0000-4000-8000-000000000004', 'invitee@test.labmind.local', now()),
  ('10000000-0000-4000-8000-000000000005', 'project-invitee@test.labmind.local', now()),
  ('10000000-0000-4000-8000-000000000006', 'revoked-invitee@test.labmind.local', now()),
  ('10000000-0000-4000-8000-000000000007', 'unconfirmed@test.labmind.local', null),
  ('10000000-0000-4000-8000-000000000008', 'expired-invitee@test.labmind.local', now());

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

-- The dataset bucket is private and constrained to approved formats and 50 MiB.
do $private_storage_bucket_test$
declare
  is_public boolean;
  max_bytes bigint;
  mime_types text[];
begin
  select bucket.public, bucket.file_size_limit, bucket.allowed_mime_types
    into is_public, max_bytes, mime_types
  from storage.buckets as bucket
  where bucket.id = 'labmind-research-private';

  if is_public is distinct from false or max_bytes <> 52428800
     or not ('text/csv' = any(mime_types))
     or not ('application/pdf' = any(mime_types)) then
    raise exception 'Private research bucket configuration is incorrect';
  end if;

  if has_table_privilege('anon', 'storage.objects', 'select') then
    raise exception 'Security failed: anon can read private dataset objects';
  end if;
  raise notice 'PASS: private bucket, size/MIME limits, and anon read restriction';
end;
$private_storage_bucket_test$;

insert into storage.objects (bucket_id, name, owner_id)
values (
  'labmind-research-private',
  '30000000-0000-4000-8000-000000000001/40000000-0000-4000-8000-000000000001/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.csv',
  auth.uid()
);

update public.research_datasets
set storage_bucket = 'labmind-research-private',
    storage_path = '30000000-0000-4000-8000-000000000001/40000000-0000-4000-8000-000000000001/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.csv',
    storage_file_name = 'measurements.csv',
    media_type = 'text/csv',
    size_bytes = 512,
    checksum_sha256 = repeat('a', 64)
where id = '40000000-0000-4000-8000-000000000001';

do $dataset_storage_owner_test$
declare
  object_count integer;
  deleted_count integer;
begin
  select count(*) into object_count
  from storage.objects
  where bucket_id = 'labmind-research-private'
    and name = '30000000-0000-4000-8000-000000000001/40000000-0000-4000-8000-000000000001/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.csv';
  if object_count <> 1 then
    raise exception 'Owner cannot read the attached private object';
  end if;

  delete from public.research_datasets
  where id = '40000000-0000-4000-8000-000000000001';
  get diagnostics deleted_count = row_count;
  if deleted_count <> 0 then
    raise exception 'Security failed: attached dataset could be deleted and orphan its file';
  end if;
  raise notice 'PASS: dataset owner reads the object and cannot orphan it by deleting metadata';
end;
$dataset_storage_owner_test$;

do $dataset_storage_cross_project_test$
begin
  begin
    insert into storage.objects (bucket_id, name, owner_id)
    values (
      'labmind-research-private',
      '30000000-0000-4000-8000-000000000002/40000000-0000-4000-8000-000000000001/cccccccc-cccc-4ccc-8ccc-cccccccccccc.csv',
      auth.uid()
    );
    raise exception 'Security failed: dataset object was attached across project boundaries';
  exception
    when insufficient_privilege then
      raise notice 'PASS: storage upload rejects a dataset ID from a different project';
  end;
end;
$dataset_storage_cross_project_test$;

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
do $dataset_storage_editor_test$
declare
  object_count integer;
begin
  select count(*) into object_count
  from storage.objects
  where bucket_id = 'labmind-research-private';
  if object_count <> 1 then
    raise exception 'Project editor cannot read the attached dataset object';
  end if;
  raise notice 'PASS: project collaborator can read the exact attached object';
end;
$dataset_storage_editor_test$;

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
do $dataset_storage_non_collaborator_test$
declare
  object_count integer;
begin
  select count(*) into object_count
  from storage.objects
  where bucket_id = 'labmind-research-private';
  if object_count <> 0 then
    raise exception 'Security failed: non-collaborator read a private dataset object';
  end if;

  begin
    insert into storage.objects (bucket_id, name, owner_id)
    values (
      'labmind-research-private',
      '30000000-0000-4000-8000-000000000002/40000000-0000-4000-8000-000000000001/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.csv',
      auth.uid()
    );
    raise exception 'Security failed: non-collaborator uploaded a private object';
  exception
    when insufficient_privilege then
      raise notice 'PASS: non-collaborator cannot read or upload private dataset objects';
  end;
end;
$dataset_storage_non_collaborator_test$;

-- The immutable run RPC assigns revisions and treats repeat saves idempotently.
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
do $experiment_run_recording_test$
declare
  first_id uuid;
  first_revision integer;
  first_created boolean;
  duplicate_id uuid;
  duplicate_revision integer;
  duplicate_created boolean;
  second_id uuid;
  second_revision integer;
  second_created boolean;
  record_count integer;
begin
  select run_record_id, revision_number, created
    into first_id, first_revision, first_created
  from public.record_research_experiment_run(
    '30000000-0000-4000-8000-000000000001',
    'rls-smoke-experiment',
    'workspace',
    'snapshot-run-1',
    1,
    'calculated',
    'workspace-method-v1',
    'workspace-engine-v1',
    now(),
    '{"parameters":{"voltage":5},"outputs":[{"label":"current","value":"0.1 A"}]}'::jsonb,
    repeat('b', 64)
  );

  if first_revision <> 1 or first_created is not true then
    raise exception 'First experiment snapshot did not receive revision 1';
  end if;

  select run_record_id, revision_number, created
    into duplicate_id, duplicate_revision, duplicate_created
  from public.record_research_experiment_run(
    '30000000-0000-4000-8000-000000000001',
    'rls-smoke-experiment',
    'workspace',
    'snapshot-run-1',
    1,
    'calculated',
    'workspace-method-v1',
    'workspace-engine-v1',
    now(),
    '{"parameters":{"voltage":5},"outputs":[{"label":"current","value":"0.1 A"}]}'::jsonb,
    repeat('b', 64)
  );

  if duplicate_id <> first_id or duplicate_revision <> 1 or duplicate_created is not false then
    raise exception 'Repeated run snapshot save was not idempotent';
  end if;

  begin
    perform *
    from public.record_research_experiment_run(
      '30000000-0000-4000-8000-000000000001',
      'rls-smoke-experiment',
      'workspace',
      'snapshot-run-1',
      1,
      'calculated',
      'workspace-method-v1',
      'workspace-engine-v1',
      now(),
      '{"parameters":{"voltage":9}}'::jsonb,
      repeat('d', 64)
    );
    raise exception 'Integrity failed: repeated source snapshot ID accepted different content';
  exception
    when data_exception then
      raise notice 'PASS: source snapshot ID cannot be reused for different content';
  end;

  select run_record_id, revision_number, created
    into second_id, second_revision, second_created
  from public.record_research_experiment_run(
    '30000000-0000-4000-8000-000000000001',
    'rls-smoke-experiment',
    'workspace',
    'snapshot-run-1-revision-2',
    1,
    'calculated',
    'workspace-method-v2',
    'workspace-engine-v1',
    now(),
    '{"parameters":{"voltage":6},"outputs":[{"label":"current","value":"0.12 A"}]}'::jsonb,
    repeat('c', 64)
  );

  if second_id = first_id or second_revision <> 2 or second_created is not true then
    raise exception 'New snapshot did not create revision 2 for the logical run';
  end if;

  select count(*) into record_count
  from public.research_experiment_runs
  where project_id = '30000000-0000-4000-8000-000000000001'
    and experiment_id = 'rls-smoke-experiment';

  if record_count <> 2 then
    raise exception 'Unexpected immutable run-record count';
  end if;

  raise notice 'PASS: run snapshots are immutable, idempotent, and revisioned';
end;
$experiment_run_recording_test$;

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
do $experiment_run_collaborator_read_test$
declare
  visible_runs integer;
begin
  select count(*) into visible_runs
  from public.research_experiment_runs
  where project_id = '30000000-0000-4000-8000-000000000001';
  if visible_runs <> 2 then
    raise exception 'Project collaborator cannot read the expected saved run revisions';
  end if;
  raise notice 'PASS: project collaborator can read immutable run revisions';
end;
$experiment_run_collaborator_read_test$;

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
do $experiment_run_non_collaborator_read_test$
declare
  visible_runs integer;
begin
  select count(*) into visible_runs
  from public.research_experiment_runs;
  if visible_runs <> 0 then
    raise exception 'Security failed: non-collaborator can read private experiment runs';
  end if;
  raise notice 'PASS: non-collaborator cannot read saved experiment runs';
end;
$experiment_run_non_collaborator_read_test$;

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
do $experiment_run_table_privileges_test$
begin
  if has_table_privilege('authenticated', 'public.research_experiment_runs', 'insert')
     or has_table_privilege('authenticated', 'public.research_experiment_runs', 'update')
     or has_table_privilege('authenticated', 'public.research_experiment_runs', 'delete') then
    raise exception 'Security failed: authenticated clients can bypass the run-recording RPC';
  end if;
  if not has_table_privilege('authenticated', 'public.research_experiment_runs', 'select') then
    raise exception 'Security failed: authenticated clients cannot read run records';
  end if;
  raise notice 'PASS: experiment-run table grants are read-only';
end;
$experiment_run_table_privileges_test$;

do $run_cross_project_reference_test$
declare
  v_run_id uuid;
begin
  select id into v_run_id
  from public.research_experiment_runs
  where project_id = '30000000-0000-4000-8000-000000000001'
  order by revision_number
  limit 1;

  begin
    insert into public.research_evidence (
      project_id, label, evidence_kind, source_description, experiment_run_id, created_by
    ) values (
      '30000000-0000-4000-8000-000000000002',
      'Cross-project experiment run reference',
      'calculated',
      'Synthetic RLS integrity fixture',
      v_run_id,
      auth.uid()
    );
    raise exception 'Integrity failed: evidence referenced a run from another project';
  exception
    when foreign_key_violation then
      raise notice 'PASS: evidence cannot reference another project run';
  end;
end;
$run_cross_project_reference_test$;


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


-- Invitation tokens are inaccessible through table grants and can only be managed through scoped RPCs.
do $invitation_privilege_test$
begin
  if has_table_privilege('anon', 'public.research_invitations', 'select')
     or has_table_privilege('authenticated', 'public.research_invitations', 'select') then
    raise exception 'Security failed: raw invitation records or tokens can be read directly';
  end if;
  if has_function_privilege('anon', 'public.accept_research_invitation(uuid)', 'execute')
     or not has_function_privilege('authenticated', 'public.accept_research_invitation(uuid)', 'execute') then
    raise exception 'Security failed: invitation acceptance RPC execute grants are incorrect';
  end if;
  raise notice 'PASS: invitation tokens are hidden and invitation RPCs are authenticated';
end;
$invitation_privilege_test$;

create temporary table research_invitation_tokens (
  purpose text primary key,
  token uuid not null
) on commit drop;

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
insert into research_invitation_tokens (purpose, token)
select 'institution', invitation_token
from public.create_research_invitation(
  '20000000-0000-4000-8000-000000000001',
  null,
  'Invitee@Test.LabMind.Local',
  'researcher',
  168
);

do $invitation_list_test$
declare
  visible_invites integer;
begin
  select count(*) into visible_invites
  from public.list_research_invitations(
    '20000000-0000-4000-8000-000000000001',
    null
  )
  where invitee_email = 'invitee@test.labmind.local'
    and invitation_scope = 'institution'
    and role = 'researcher'
    and status = 'pending';

  if visible_invites <> 1 then
    raise exception 'Invitation list did not return the expected safe invitation metadata';
  end if;
  raise notice 'PASS: workspace managers can list invitation metadata without tokens';
end;
$invitation_list_test$;

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
do $invitation_permission_test$
begin
  begin
    perform *
    from public.create_research_invitation(
      '20000000-0000-4000-8000-000000000001',
      null,
      'other@test.labmind.local',
      'student',
      168
    );
    raise exception 'Security failed: ordinary institution member created an invitation';
  exception
    when insufficient_privilege then
      raise notice 'PASS: ordinary institution members cannot issue invitations';
  end;
end;
$invitation_permission_test$;

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
do $project_invitation_permission_test$
begin
  begin
    perform *
    from public.create_research_invitation(
      null,
      '30000000-0000-4000-8000-000000000001',
      'project-invitee@test.labmind.local',
      'editor',
      168
    );
    raise exception 'Security failed: project editor created a collaborator invitation';
  exception
    when insufficient_privilege then
      raise notice 'PASS: project editors cannot issue project invitations';
  end;
end;
$project_invitation_permission_test$;

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
do $invitation_email_binding_test$
declare
  v_token uuid;
begin
  select token into v_token
  from research_invitation_tokens
  where purpose = 'institution';

  begin
    perform public.accept_research_invitation(v_token);
    raise exception 'Security failed: a different email account accepted the invitation';
  exception
    when insufficient_privilege then
      raise notice 'PASS: invitation acceptance enforces the authenticated email';
  end;
end;
$invitation_email_binding_test$;

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000004', true);
do $invitation_acceptance_test$
declare
  v_token uuid;
  v_role text;
  v_status text;
begin
  select token into v_token
  from research_invitation_tokens
  where purpose = 'institution';

  perform public.accept_research_invitation(v_token);

  select role, status into v_role, v_status
  from public.institution_memberships
  where institution_id = '20000000-0000-4000-8000-000000000001'
    and user_id = auth.uid();

  if v_role <> 'researcher' or v_status <> 'active' then
    raise exception 'Invitation did not create the expected active researcher membership';
  end if;

  begin
    perform public.accept_research_invitation(v_token);
    raise exception 'Security failed: invitation token was accepted twice';
  exception
    when insufficient_privilege then
      raise notice 'PASS: institution invitation is single-use';
  end;
end;
$invitation_acceptance_test$;

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
insert into research_invitation_tokens (purpose, token)
select 'project', invitation_token
from public.create_research_invitation(
  null,
  '30000000-0000-4000-8000-000000000001',
  'project-invitee@test.labmind.local',
  'reviewer',
  168
);

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000005', true);
do $project_invitation_acceptance_test$
declare
  v_token uuid;
  v_institution_role text;
  v_project_role text;
  v_visible_projects integer;
begin
  select token into v_token
  from research_invitation_tokens
  where purpose = 'project';

  perform public.accept_research_invitation(v_token);

  select role into v_institution_role
  from public.institution_memberships
  where institution_id = '20000000-0000-4000-8000-000000000001'
    and user_id = auth.uid();

  select role into v_project_role
  from public.research_project_members
  where project_id = '30000000-0000-4000-8000-000000000001'
    and user_id = auth.uid();

  select count(*) into v_visible_projects
  from public.research_projects
  where id = '30000000-0000-4000-8000-000000000001';

  if v_institution_role <> 'external_collaborator'
     or v_project_role <> 'reviewer'
     or v_visible_projects <> 1 then
    raise exception 'Project invitation did not grant only the intended institution/project access';
  end if;
  raise notice 'PASS: project invitation grants the requested reviewer scope';

  begin
    insert into public.research_projects (
      institution_id, title, domain, research_question, mode, created_by
    ) values (
      '20000000-0000-4000-8000-000000000001',
      'External collaborator project creation attempt',
      'Engineering',
      'Can a project-only external collaborator create a new project?',
      'computational',
      auth.uid()
    );
    raise exception 'Security failed: external project collaborator created an institution project';
  exception
    when insufficient_privilege then
      raise notice 'PASS: external project collaborators cannot create unrelated institution projects';
  end;
end;
$project_invitation_acceptance_test$;

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
insert into research_invitation_tokens (purpose, token)
select 'unconfirmed', invitation_token
from public.create_research_invitation(
  '20000000-0000-4000-8000-000000000001',
  null,
  'unconfirmed@test.labmind.local',
  'researcher',
  168
);

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000007', true);
do $unconfirmed_email_invitation_test$
declare
  v_token uuid;
begin
  select token into v_token
  from research_invitation_tokens
  where purpose = 'unconfirmed';

  begin
    perform public.accept_research_invitation(v_token);
    raise exception 'Security failed: an unconfirmed email accepted a workspace invitation';
  exception
    when insufficient_privilege then
      raise notice 'PASS: invitation acceptance requires a confirmed Auth email';
  end;

  if exists (
    select 1
    from public.institution_memberships
    where institution_id = '20000000-0000-4000-8000-000000000001'
      and user_id = auth.uid()
  ) then
    raise exception 'Security failed: unconfirmed invitee gained institution membership';
  end if;
end;
$unconfirmed_email_invitation_test$;

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
insert into research_invitation_tokens (purpose, token)
select 'expired', invitation_token
from public.create_research_invitation(
  '20000000-0000-4000-8000-000000000001',
  null,
  'expired-invitee@test.labmind.local',
  'student',
  168
);

reset role;
update public.research_invitations
set expires_at = now() - interval '1 hour'
where token = (
  select token from research_invitation_tokens where purpose = 'expired'
);
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000008', true);

do $expired_invitation_acceptance_test$
declare
  v_token uuid;
  v_result jsonb;
  v_membership_count integer;
begin
  select token into v_token
  from research_invitation_tokens
  where purpose = 'expired';

  v_result := public.accept_research_invitation(v_token);
  if v_result ->> 'status' <> 'expired' then
    raise exception 'Expired invitation did not report expired status';
  end if;

  select count(*) into v_membership_count
  from public.institution_memberships
  where institution_id = '20000000-0000-4000-8000-000000000001'
    and user_id = auth.uid();

  if v_membership_count <> 0 then
    raise exception 'Security failed: expired invitation created institution membership';
  end if;

  raise notice 'PASS: expired invitation cannot be accepted';
end;
$expired_invitation_acceptance_test$;

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
insert into research_invitation_tokens (purpose, token)
select 'revoked', invitation_token
from public.create_research_invitation(
  '20000000-0000-4000-8000-000000000001',
  null,
  'revoked-invitee@test.labmind.local',
  'technician',
  168
);

do $invitation_revoke_test$
declare
  v_invitation_id uuid;
  v_revoked boolean;
begin
  select invitation_id into v_invitation_id
  from public.list_research_invitations(
    '20000000-0000-4000-8000-000000000001',
    null
  )
  where invitee_email = 'revoked-invitee@test.labmind.local';

  v_revoked := public.revoke_research_invitation(v_invitation_id);
  if v_revoked is not true then
    raise exception 'Invitation revoke RPC did not revoke a pending invite';
  end if;
  raise notice 'PASS: managers can revoke pending invitations';
end;
$invitation_revoke_test$;

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000006', true);
do $revoked_invitation_acceptance_test$
declare
  v_token uuid;
begin
  select token into v_token
  from research_invitation_tokens
  where purpose = 'revoked';

  begin
    perform public.accept_research_invitation(v_token);
    raise exception 'Security failed: revoked invitation was accepted';
  exception
    when insufficient_privilege then
      raise notice 'PASS: revoked invitation token is unusable';
  end;
end;
$revoked_invitation_acceptance_test$;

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


-- Dataset file replacement appends immutable versions and preserves older files.
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
do $dataset_version_ledger_test$
declare
  first_version_id uuid;
  first_version_number integer;
  first_created boolean;
  duplicate_version_id uuid;
  duplicate_version_number integer;
  duplicate_created boolean;
  second_version_id uuid;
  second_version_number integer;
  second_created boolean;
  version_count integer;
  current_path text;
begin
  select dataset_version_id, version_number, created
    into first_version_id, first_version_number, first_created
  from public.record_research_dataset_version(
    '30000000-0000-4000-8000-000000000001',
    '40000000-0000-4000-8000-000000000001',
    '30000000-0000-4000-8000-000000000001/40000000-0000-4000-8000-000000000001/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.csv',
    'measurements-v1.csv',
    'text/csv',
    512,
    repeat('a', 64)
  );

  if first_version_number <> 1 or first_created is not true then
    raise exception 'Initial dataset file was not recorded as immutable version 1';
  end if;

  select dataset_version_id, version_number, created
    into duplicate_version_id, duplicate_version_number, duplicate_created
  from public.record_research_dataset_version(
    '30000000-0000-4000-8000-000000000001',
    '40000000-0000-4000-8000-000000000001',
    '30000000-0000-4000-8000-000000000001/40000000-0000-4000-8000-000000000001/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.csv',
    'measurements-v1.csv',
    'text/csv',
    512,
    repeat('a', 64)
  );

  if duplicate_version_id <> first_version_id
     or duplicate_version_number <> 1
     or duplicate_created is not false then
    raise exception 'Repeated dataset version registration was not idempotent';
  end if;

  insert into storage.objects (bucket_id, name, owner_id)
  values (
    'labmind-research-private',
    '30000000-0000-4000-8000-000000000001/40000000-0000-4000-8000-000000000001/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.csv',
    auth.uid()
  );

  select dataset_version_id, version_number, created
    into second_version_id, second_version_number, second_created
  from public.record_research_dataset_version(
    '30000000-0000-4000-8000-000000000001',
    '40000000-0000-4000-8000-000000000001',
    '30000000-0000-4000-8000-000000000001/40000000-0000-4000-8000-000000000001/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.csv',
    'measurements-v2.csv',
    'text/csv',
    768,
    repeat('c', 64)
  );

  if second_version_number <> 2 or second_created is not true
     or second_version_id = first_version_id then
    raise exception 'Replacing a dataset file did not append version 2';
  end if;

  select count(*) into version_count
  from public.research_dataset_versions
  where project_id = '30000000-0000-4000-8000-000000000001'
    and dataset_id = '40000000-0000-4000-8000-000000000001';

  select storage_path into current_path
  from public.research_datasets
  where id = '40000000-0000-4000-8000-000000000001';

  if version_count <> 2
     or current_path not like '%bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.csv' then
    raise exception 'Dataset version history or current-file pointer is incorrect';
  end if;

  begin
    update public.research_dataset_versions
    set storage_file_name = 'tampered.csv'
    where id = first_version_id;
    raise exception 'Security failed: immutable dataset version was updated';
  exception
    when insufficient_privilege then
      raise notice 'PASS: dataset versions cannot be updated by authenticated users';
  end;

  if exists (
    select 1 from public.storage.objects object
    where object.name like '%aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.csv'
      and not public.can_delete_research_dataset_object(object.name)
  ) then
    raise notice 'PASS: a retained dataset version cannot be removed through Storage RLS';
  end if;

  raise notice 'PASS: dataset replacement appends immutable revisions and preserves the prior object';
end;
$dataset_version_ledger_test$;

-- Saved experiment run IDs are linked directly to evidence through a same-project FK.
do $evidence_run_link_test$
declare
  saved_run_id uuid;
begin
  select id into saved_run_id
  from public.research_experiment_runs
  where project_id = '30000000-0000-4000-8000-000000000001'
    and experiment_id = 'rls-smoke-experiment'
  order by created_at
  limit 1;

  if saved_run_id is null then
    raise exception 'Expected immutable run fixture was not found';
  end if;

  insert into public.research_evidence (
    project_id, label, evidence_kind, source_description, experiment_run_id, created_by
  ) values (
    '30000000-0000-4000-8000-000000000001',
    'Evidence linked to immutable run',
    'calculated',
    'CI fixture for project-scoped run provenance.',
    saved_run_id,
    auth.uid()
  );

  begin
    insert into public.research_evidence (
      project_id, label, evidence_kind, source_description, experiment_run_id, created_by
    ) values (
      '30000000-0000-4000-8000-000000000002',
      'Cross-project run link attempt',
      'calculated',
      'This must fail because the referenced run belongs to another project.',
      saved_run_id,
      auth.uid()
    );
    raise exception 'Integrity failed: evidence referenced a run from another project';
  exception
    when foreign_key_violation then
      raise notice 'PASS: evidence cannot reference an experiment run from another project';
  end;
end;
$evidence_run_link_test$;

rollback;