# Supabase development setup and migrations

## What the repository confirms

LabMind contains a Supabase JS client and uses these public environment variables:

- NEXT_PUBLIC_SUPABASE_URL
- NEXT_PUBLIC_SUPABASE_ANON_KEY

A safe template is provided at the repository root as .env.example. Copy it to .env.local and replace the placeholders with credentials from the development project.

The repository currently contains no linked Supabase project reference, no supabase/config.toml, and no environment-specific configuration that identifies an existing project. Do not infer a project ref from the app name or guess one.

## Identify the development project before linking

1. Open the Supabase dashboard and inspect the project list.
2. Select the project explicitly intended for LabMind development or staging, not production.
3. Confirm its project name, project ref, region, and that it is safe to modify.
4. Copy the project ref from the dashboard URL: https://supabase.com/dashboard/project/PROJECT_REF.
5. Keep that ref visible while running the CLI checks below. Verify every Target or linked-project output names that same project.

Do not share database passwords, service-role keys, or access tokens in chat or commit them to GitHub.

## Initialize and link locally

Run these from the repository root in Windows CMD or PowerShell:

    npx supabase login
    npx supabase init
    npx supabase link --project-ref DEV_PROJECT_REF

Replace DEV_PROJECT_REF with the exact ref from the development project's dashboard. The supabase init command creates the local CLI configuration; review the generated supabase/config.toml before committing it. It does not identify or prove which hosted project should receive migrations.

## Inspect migration history before changing anything

    npx supabase migration list --remote

The current migration set is:

1. 20261226000100_research_workspace.sql
2. 20261226000200_research_gap_methodology.sql
3. 20261226000300_literature_screening.sql
4. 20261226000400_research_project_experiments.sql
5. 20261226000500_estimated_evidence_kind.sql
6. 20261226000600_evidence_review_state.sql
7. 20261226000700_evidence_dataset_project_integrity.sql
8. 20261226000800_research_child_provenance.sql
9. 20261227000100_research_invitations.sql
10. 20261227000200_research_invitation_security_hardening.sql

These migrations introduce institution membership and tenant boundaries, research projects and collaborators, citations and literature screening, datasets and evidence provenance, research gap candidates, methodology records, experiment links, review-state separation, and same-project dataset references, and immutable authorship/tenant provenance on research child records.

The invitation migrations add single-use, expiring institution/project links bound to the invited email. Token values are returned only once by the creation RPC and are never exposed by list RPCs; invitees must have a confirmed Supabase Auth email. Project invitations are limited to editor/reviewer/viewer roles. A project-only external collaborator cannot create unrelated institution projects. Invitation links are manually copied/shared; outbound email delivery is not configured.

The migration history must be inspected before pushing. If the development database already contains manual schema changes, stop and reconcile them first; do not blindly push or repair migration history.

## Dry-run first, then apply only to development

    npx supabase db push --dry-run --remote

Review the target identity and exact migration list. Confirm that it is the development project and that the eight migrations are the intended pending changes.

Only after the dry-run and SQL review pass, apply to the development project:

    npx supabase db push --remote

Do not use --yes for the first run. Current Supabase CLI v3 uses explicit remote targeting for hosted database operations and prompts before changing a hosted project. A plain db push without --remote can target the local stack.

## Validation after applying to development

- Confirm all expected tables and functions exist.
- Confirm RLS is enabled on every institution/research table.
- Create two test users and two test institutions.
- Verify cross-institution reads are denied.
- Verify inactive or suspended memberships lose project access.
- Verify institution admins cannot add, remove, or promote owner/admin membership rows.
- Verify project editors can add viewers/reviewers but cannot grant owner/editor.
- Verify evidence cannot reference a dataset from another project.
- Verify invitation tokens are not readable through direct table grants and only the intended confirmed email can accept a token once.
- Verify ordinary members and project editors cannot issue invitations, invited roles remain least-privilege, project-only external collaborators cannot create new institution projects, and revoked/expired links fail.
- Verify citations, dataset records, evidence, gaps, methodologies, and project-experiment links remain scoped to their project.
- Run Supabase database advisors and inspect any warnings before production consideration.

## Important application boundary

The Research Workspace, experiment run history, and circuit history still use browser local storage. These migrations do not automatically move those drafts into Supabase or enable cross-device collaboration.

The Research Workspace now has Supabase Auth sign-in/sign-up, active institution selection, institution creation, institution and project invitation links, project collaborator role management, and explicit one-time backup/restore of local research records through the authenticated client and RLS. Invitation links are manually shared; outbound email delivery is not configured. It does not yet provide automatic/background synchronization, conflict resolution, private Storage, or dataset binary upload. These client flows have not been exercised against an actual LabMind development project; configure and verify that project before use.

Do not connect production or migrate live data until the development project has passed tenant-isolation tests and the application persistence adapter is ready.