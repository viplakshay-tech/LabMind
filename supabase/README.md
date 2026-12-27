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
11. 20261227000300_private_research_storage_and_runs.sql
12. 20261227000400_dataset_versions_and_integrity.sql

These twelve migrations introduce institution membership and tenant boundaries, research projects and collaborators, citations and literature screening, dataset/evidence provenance, research gap candidates, methodology records, experiment links, review-state separation, same-project dataset/run references, immutable authorship/tenant provenance, invitation workflows, private dataset Storage policies, an immutable versioned experiment-run ledger, append-only dataset file versions, and server-recorded checksum-verification history.

The eleventh migration provisions the private labmind-research-private Storage bucket (50 MiB object limit and MIME allow-list), project/dataset-scoped object policies, and an append-only experiment-run ledger with an authenticated recording RPC, browser-computed SHA-256 snapshot fingerprints, and revision numbering.

The twelfth migration adds immutable dataset file versions and an integrity-check history. Each new upload creates a new version and advances the dataset's current-file pointer; earlier file objects remain retained and can still be downloaded. A version-registration RPC verifies the project role, object path, object existence, size and declared checksum format before appending the version. A server route (/api/research/datasets/verify-checksum) downloads the file through the requesting user's RLS-scoped Storage access, recomputes SHA-256 from the actual bytes, compares the byte count and digest, and writes an immutable verification result through a server-only service-role client. Configure SUPABASE_SERVICE_ROLE_KEY only as a server-side secret; never expose it with a NEXT_PUBLIC_ prefix. The integrity route returns a configuration error until this secret is present.

Attached dataset versions are intentionally not deletable through the client so historical evidence and reproducibility references are not silently broken. There is no permanent deletion, retention-expiry, or garbage-collection workflow yet. The only Storage delete path is for an uploaded object that failed before registration as an immutable version. The CI database job creates a minimal Storage schema contract; it does not run the hosted Supabase Storage service.

The invitation migrations add single-use, expiring institution/project links bound to the invited email. Token values are returned only once by the creation RPC and are never exposed by list RPCs; invitees must have a confirmed Supabase Auth email. Project invitations are limited to editor/reviewer/viewer roles. A project-only external collaborator cannot create unrelated institution projects. Invitation links are manually copied/shared; outbound email delivery is not configured.

The migration history must be inspected before pushing. If the development database already contains manual schema changes, stop and reconcile them first; do not blindly push or repair migration history.

## Dry-run first, then apply only to development

    npx supabase db push --dry-run --remote

Review the target identity and exact migration list. Confirm that it is the development project and that all twelve migrations are the intended pending changes.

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
- Verify evidence cannot reference a dataset or run record from another project.
- Verify private Storage objects can be read only by collaborators in their own project and uploaded only by project editors; confirm no anonymous/public access and that attached dataset metadata cannot be deleted leaving an orphaned object.
- Verify experiment-run records are append-only, repeated source snapshots are idempotent, revision numbers increase, and evidence cannot reference a run from another project.
- Verify invitation tokens are not readable through direct table grants and only the intended confirmed email can accept a token once.
- Verify ordinary members and project editors cannot issue invitations, invited roles remain least-privilege, project-only external collaborators cannot create new institution projects, and revoked/expired links fail.
- Verify citations, dataset records, evidence, gaps, methodologies, project-experiment links, Storage objects, and saved run records remain scoped to their project.
- Run Supabase database advisors and inspect any warnings before production consideration.

## Important application boundary

Research project drafts and local experiment histories still start in browser local storage. The private Storage and run-ledger paths are explicit authenticated actions; they do not automatically move drafts, continuously synchronize changes, or enable offline/multi-device conflict resolution.

The Research Workspace now has Supabase Auth, institution and project invitations, project collaborator management, explicit project backup/restore, private dataset file upload/download, and versioned experiment-run recording. Files are stored in the private labmind-research-private bucket, limited to 50 MiB and a MIME allow-list. The upload client computes SHA-256 and records the fingerprint; the database currently checks its format but does not independently recompute it against file bytes. Dataset file replacement and deletion/retention workflows are not yet implemented. Run snapshots are saved only when a researcher explicitly requests it and are append-only/idempotent with per-run revisions. Invitation links are manually shared; outbound invitation email delivery is not configured.

CI applies the migrations and exercises the Storage policies against a minimal PostgreSQL Storage schema contract. It does not run the hosted Supabase Storage service. No client flow or new storage/run migration has been exercised against a verified LabMind development project; configure and verify that project before use.

Do not connect production or migrate live data until the development project has passed tenant-isolation tests and the application persistence adapter is ready.