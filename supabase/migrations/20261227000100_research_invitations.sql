begin;

create table if not exists public.research_invitations (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  project_id uuid references public.research_projects(id) on delete cascade,
  invitee_email text not null check (
    invitee_email = lower(btrim(invitee_email))
    and invitee_email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  ),
  institution_role text not null check (
    institution_role in (
      'institution_admin',
      'department_admin',
      'faculty',
      'researcher',
      'student',
      'technician',
      'auditor',
      'external_collaborator'
    )
  ),
  project_role text check (project_role in ('editor','reviewer','viewer')),
  token uuid not null unique default gen_random_uuid(),
  status text not null default 'pending'
    check (status in ('pending','accepted','revoked','expired')),
  invited_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  accepted_by uuid references auth.users(id) on delete restrict,
  accepted_at timestamptz,
  revoked_at timestamptz,
  constraint research_invitation_scope_role_check check (
    (project_id is null and project_role is null)
    or
    (project_id is not null and project_role is not null
      and institution_role = 'external_collaborator')
  ),
  constraint research_invitation_acceptance_check check (
    (status = 'accepted' and accepted_by is not null and accepted_at is not null)
    or
    (status <> 'accepted' and accepted_by is null and accepted_at is null)
  )
);

create index if not exists research_invitations_institution_created_idx
  on public.research_invitations(institution_id, created_at desc);
create index if not exists research_invitations_project_created_idx
  on public.research_invitations(project_id, created_at desc)
  where project_id is not null;
create unique index if not exists research_invitations_pending_email_scope_idx
  on public.research_invitations (
    institution_id,
    coalesce(project_id, '00000000-0000-0000-0000-000000000000'::uuid),
    invitee_email
  )
  where status = 'pending';

alter table public.research_invitations enable row level security;
revoke all on table public.research_invitations from public, anon, authenticated;

create or replace function public.create_research_invitation(
  p_institution_id uuid,
  p_project_id uuid,
  p_invitee_email text,
  p_role text,
  p_expires_in_hours integer default 168
)
returns table (
  invitation_id uuid,
  invitation_token uuid,
  expires_at timestamptz
)
language plpgsql
security definer
set search_path = pg_catalog
as $create_research_invitation$
declare
  v_actor_id uuid := auth.uid();
  v_institution_id uuid;
  v_institution_role text;
  v_project_role text;
  v_email text;
  v_existing_membership_status text;
  v_has_existing_membership boolean := false;
begin
  if v_actor_id is null then
    raise exception 'Sign in before creating an invitation'
      using errcode = '42501';
  end if;

  v_email := lower(btrim(coalesce(p_invitee_email, '')));
  if length(v_email) < 6 or length(v_email) > 254
     or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Enter a valid invitee email address'
      using errcode = '22023';
  end if;

  if p_expires_in_hours is null or p_expires_in_hours < 1
     or p_expires_in_hours > 720 then
    raise exception 'Invitation expiry must be between 1 and 720 hours'
      using errcode = '22023';
  end if;

  if p_project_id is null then
    if p_institution_id is null then
      raise exception 'Choose an institution for this invitation'
        using errcode = '22023';
    end if;
    v_institution_id := p_institution_id;
    if not public.is_institution_admin(v_institution_id) then
      raise exception 'Only an institution owner or administrator can invite institution members'
        using errcode = '42501';
    end if;
    if p_role not in (
      'institution_admin','department_admin','faculty','researcher',
      'student','technician','auditor','external_collaborator'
    ) then
      raise exception 'This institution role cannot be invited'
        using errcode = '22023';
    end if;
    if p_role = 'institution_admin'
       and not public.is_institution_owner(v_institution_id) then
      raise exception 'Only the institution owner can invite another institution administrator'
        using errcode = '42501';
    end if;
    v_institution_role := p_role;
    v_project_role := null;
  else
    select project.institution_id
      into v_institution_id
    from public.research_projects as project
    where project.id = p_project_id;

    if v_institution_id is null then
      raise exception 'Research project was not found'
        using errcode = 'P0002';
    end if;
    if p_institution_id is not null
       and p_institution_id <> v_institution_id then
      raise exception 'The selected project does not belong to the selected institution'
        using errcode = '22023';
    end if;
    if not public.can_manage_research_project(p_project_id) then
      raise exception 'Only a project owner or institution administrator can invite project collaborators'
        using errcode = '42501';
    end if;
    if p_role not in ('editor','reviewer','viewer') then
      raise exception 'Project invitations may grant editor, reviewer, or viewer access only'
        using errcode = '22023';
    end if;
    v_institution_role := 'external_collaborator';
    v_project_role := p_role;
  end if;

  select membership.status
    into v_existing_membership_status
  from auth.users as account
  join public.institution_memberships as membership
    on membership.user_id = account.id
  where lower(account.email) = v_email
    and membership.institution_id = v_institution_id
  limit 1;
  v_has_existing_membership := found;

  if p_project_id is null and v_has_existing_membership then
    raise exception 'This email already has an institution membership; manage the existing membership instead'
      using errcode = '23505';
  end if;

  if p_project_id is not null
     and v_has_existing_membership
     and v_existing_membership_status <> 'active' then
    raise exception 'This email belongs to a suspended or pending institution membership'
      using errcode = '42501';
  end if;

  update public.research_invitations as invitation
  set status = 'expired'
  where invitation.institution_id = v_institution_id
    and invitation.project_id is not distinct from p_project_id
    and invitation.invitee_email = v_email
    and invitation.status = 'pending'
    and invitation.expires_at <= now();

  if exists (
    select 1
    from public.research_invitations as invitation
    where invitation.institution_id = v_institution_id
      and invitation.project_id is not distinct from p_project_id
      and invitation.invitee_email = v_email
      and invitation.status = 'pending'
  ) then
    raise exception 'A pending invitation already exists for this email and workspace'
      using errcode = '23505';
  end if;

  insert into public.research_invitations (
    institution_id,
    project_id,
    invitee_email,
    institution_role,
    project_role,
    invited_by,
    expires_at
  )
  values (
    v_institution_id,
    p_project_id,
    v_email,
    v_institution_role,
    v_project_role,
    v_actor_id,
    now() + make_interval(hours => p_expires_in_hours)
  )
  returning id, token, research_invitations.expires_at
    into invitation_id, invitation_token, expires_at;

  return next;
end;
$create_research_invitation$;

create or replace function public.list_research_invitations(
  p_institution_id uuid default null,
  p_project_id uuid default null
)
returns table (
  invitation_id uuid,
  invitee_email text,
  invitation_scope text,
  role text,
  status text,
  created_at timestamptz,
  expires_at timestamptz,
  accepted_at timestamptz
)
language plpgsql
security definer
set search_path = pg_catalog
as $list_research_invitations$
declare
  v_institution_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in before viewing invitations'
      using errcode = '42501';
  end if;

  if p_project_id is not null then
    select project.institution_id
      into v_institution_id
    from public.research_projects as project
    where project.id = p_project_id;

    if v_institution_id is null
       or (p_institution_id is not null and p_institution_id <> v_institution_id)
       or not public.can_manage_research_project(p_project_id) then
      raise exception 'You cannot manage invitations for this research project'
        using errcode = '42501';
    end if;
  else
    v_institution_id := p_institution_id;
    if v_institution_id is null
       or not public.is_institution_admin(v_institution_id) then
      raise exception 'You cannot manage invitations for this institution'
        using errcode = '42501';
    end if;
  end if;

  return query
  select
    invitation.id,
    invitation.invitee_email,
    case when invitation.project_id is null then 'institution' else 'project' end,
    case
      when invitation.project_id is null then invitation.institution_role
      else invitation.project_role
    end,
    case
      when invitation.status = 'pending' and invitation.expires_at <= now()
        then 'expired'
      else invitation.status
    end,
    invitation.created_at,
    invitation.expires_at,
    invitation.accepted_at
  from public.research_invitations as invitation
  where invitation.institution_id = v_institution_id
    and (
      (p_project_id is null and invitation.project_id is null)
      or invitation.project_id = p_project_id
    )
  order by invitation.created_at desc;
end;
$list_research_invitations$;

create or replace function public.revoke_research_invitation(
  p_invitation_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog
as $revoke_research_invitation$
declare
  v_invitation public.research_invitations%rowtype;
begin
  select invitation.*
    into v_invitation
  from public.research_invitations as invitation
  where invitation.id = p_invitation_id
  for update;

  if not found then
    return false;
  end if;

  if v_invitation.project_id is null then
    if not public.is_institution_admin(v_invitation.institution_id) then
      raise exception 'You cannot revoke this institution invitation'
        using errcode = '42501';
    end if;
  else
    if not public.can_manage_research_project(v_invitation.project_id) then
      raise exception 'You cannot revoke this project invitation'
        using errcode = '42501';
    end if;
  end if;

  if v_invitation.status <> 'pending'
     or v_invitation.expires_at <= now() then
    if v_invitation.status = 'pending' then
      update public.research_invitations
      set status = 'expired'
      where id = v_invitation.id;
    end if;
    return false;
  end if;

  update public.research_invitations
  set status = 'revoked',
      revoked_at = now()
  where id = v_invitation.id
    and status = 'pending';

  return found;
end;
$revoke_research_invitation$;

create or replace function public.accept_research_invitation(
  p_invitation_token uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $accept_research_invitation$
declare
  v_user_id uuid := auth.uid();
  v_user_email text;
  v_invitation public.research_invitations%rowtype;
  v_membership_status text;
  v_has_membership boolean := false;
begin
  if v_user_id is null then
    raise exception 'Sign in with the invited email address before accepting'
      using errcode = '42501';
  end if;

  select lower(account.email)
    into v_user_email
  from auth.users as account
  where account.id = v_user_id;

  if v_user_email is null then
    raise exception 'The signed-in account does not have an email address'
      using errcode = '42501';
  end if;

  select invitation.*
    into v_invitation
  from public.research_invitations as invitation
  where invitation.token = p_invitation_token
  for update;

  if not found then
    raise exception 'This invitation link is invalid or has already been removed'
      using errcode = '42501';
  end if;

  if v_invitation.status <> 'pending' then
    raise exception 'This invitation is no longer pending'
      using errcode = '42501';
  end if;

  if v_invitation.expires_at <= now() then
    update public.research_invitations
    set status = 'expired'
    where id = v_invitation.id;
    return jsonb_build_object('status', 'expired');
  end if;

  if v_user_email <> v_invitation.invitee_email then
    raise exception 'Sign in using the exact email address this invitation was sent to'
      using errcode = '42501';
  end if;

  if v_invitation.project_id is null then
    if exists (
      select 1
      from public.institution_memberships as membership
      where membership.institution_id = v_invitation.institution_id
        and membership.user_id = v_user_id
    ) then
      raise exception 'This account already has an institution membership'
        using errcode = '23505';
    end if;

    insert into public.institution_memberships (
      institution_id,
      user_id,
      role,
      status,
      joined_at
    )
    values (
      v_invitation.institution_id,
      v_user_id,
      v_invitation.institution_role,
      'active',
      now()
    );
  else
    select membership.status
      into v_membership_status
    from public.institution_memberships as membership
    where membership.institution_id = v_invitation.institution_id
      and membership.user_id = v_user_id;
    v_has_membership := found;

    if v_has_membership and v_membership_status <> 'active' then
      raise exception 'Your institution membership is suspended or pending; contact an institution administrator'
        using errcode = '42501';
    end if;

    if not v_has_membership then
      insert into public.institution_memberships (
        institution_id,
        user_id,
        role,
        status,
        joined_at
      )
      values (
        v_invitation.institution_id,
        v_user_id,
        'external_collaborator',
        'active',
        now()
      );
    end if;

    if exists (
      select 1
      from public.research_project_members as project_member
      where project_member.project_id = v_invitation.project_id
        and project_member.user_id = v_user_id
    ) then
      raise exception 'This account already has access to the research project'
        using errcode = '23505';
    end if;

    insert into public.research_project_members (
      project_id,
      user_id,
      role,
      added_by
    )
    values (
      v_invitation.project_id,
      v_user_id,
      v_invitation.project_role,
      v_invitation.invited_by
    );
  end if;

  update public.research_invitations
  set status = 'accepted',
      accepted_by = v_user_id,
      accepted_at = now()
  where id = v_invitation.id
    and status = 'pending';

  return jsonb_build_object(
    'status', 'accepted',
    'scope', case when v_invitation.project_id is null then 'institution' else 'project' end,
    'institution_id', v_invitation.institution_id,
    'project_id', v_invitation.project_id
  );
end;
$accept_research_invitation$;

revoke execute on function public.create_research_invitation(uuid, uuid, text, text, integer)
  from public, anon, authenticated;
revoke execute on function public.list_research_invitations(uuid, uuid)
  from public, anon, authenticated;
revoke execute on function public.revoke_research_invitation(uuid)
  from public, anon, authenticated;
revoke execute on function public.accept_research_invitation(uuid)
  from public, anon, authenticated;

grant execute on function public.create_research_invitation(uuid, uuid, text, text, integer)
  to authenticated;
grant execute on function public.list_research_invitations(uuid, uuid)
  to authenticated;
grant execute on function public.revoke_research_invitation(uuid)
  to authenticated;
grant execute on function public.accept_research_invitation(uuid)
  to authenticated;

comment on table public.research_invitations is
  'Single-use, expiring institution and project invitations. Raw UUID tokens are never exposed by list APIs.';
comment on function public.accept_research_invitation(uuid) is
  'Accepts an invitation only when the authenticated Supabase user email matches the normalized invitation email.';

commit;
