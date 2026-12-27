begin;

-- External collaborators can participate in explicitly shared projects,
-- but cannot create unrelated institution projects.
create or replace function public.can_create_research_project(
  target_institution_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $can_create_research_project$
  select exists (
    select 1
    from public.institution_memberships as membership
    where membership.institution_id = target_institution_id
      and membership.user_id = auth.uid()
      and membership.status = 'active'
      and membership.role <> 'external_collaborator'
  );
$can_create_research_project$;

revoke execute on function public.can_create_research_project(uuid)
  from public, anon, authenticated;
grant execute on function public.can_create_research_project(uuid)
  to authenticated;

drop policy if exists "Institution members can create projects"
  on public.research_projects;
create policy "Eligible institution members can create projects"
on public.research_projects
for insert
with check (
  created_by = auth.uid()
  and public.can_create_research_project(institution_id)
);

-- A matching email address is not sufficient until Supabase Auth has
-- confirmed that email address. This prevents an unverified account from
-- accepting an emailed invitation if confirmation is disabled or bypassed
-- in a particular Auth configuration.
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
  v_email_confirmed_at timestamptz;
  v_invitation public.research_invitations%rowtype;
  v_membership_status text;
  v_has_membership boolean := false;
begin
  if v_user_id is null then
    raise exception 'Sign in before accepting an invitation'
      using errcode = '42501';
  end if;

  select lower(account.email), account.email_confirmed_at
    into v_user_email, v_email_confirmed_at
  from auth.users as account
  where account.id = v_user_id;

  if v_user_email is null then
    raise exception 'The signed-in account does not have an email address'
      using errcode = '42501';
  end if;

  if v_email_confirmed_at is null then
    raise exception 'Confirm the invited email address through Supabase Auth before accepting'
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

revoke execute on function public.accept_research_invitation(uuid)
  from public, anon, authenticated;
grant execute on function public.accept_research_invitation(uuid)
  to authenticated;

commit;
