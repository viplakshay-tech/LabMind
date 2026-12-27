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

rollback;