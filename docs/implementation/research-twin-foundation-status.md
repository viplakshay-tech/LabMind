# Research + Digital Twin Foundation — implementation status

Branch: `labmind/research-twin-foundation`

This document separates committed code, isolated CI verification, and hosted infrastructure. A migration file or UI screen does not mean a feature is cloud-connected or production-ready.

## Implemented in this branch

### Research infrastructure

- Research project creation and a 13-stage, researcher-controlled lifecycle.
- Crossref bibliographic metadata discovery and project import.
- Manual citation records, source-verification state, methods/findings/limitations notes, and inclusion/exclusion screening with rationale.
- Source-linked candidate research gaps and researcher review notes.
- Versioned methodology and experiment-design records with approach, variables, controls, procedure, assumptions, and limitations.
- Dataset provenance register, private file upload/download controls, and explicit file attachment state.
- Evidence provenance types: observed, simulated, calculated, estimated, predicted, and AI-generated.
- Separate researcher review and technical-validation fields.
- Links from experiment workspaces to research projects.
- Explicit save/load of immutable, revisioned run snapshots for linked experiments. Each snapshot retains source workspace and source ID, run/revision number, provenance kind, method/engine versions, timestamp, JSON payload, and a SHA-256 fingerprint. Repeated saves of the same source ID are idempotent.
- Deliberate import of saved experiment runs and core circuit-state snapshots into project evidence, preserving origin and captured payload.
- Markdown research report and JSON export.
- Source-grounded AI research-gap suggestions. The endpoint requires a valid Supabase Auth access token, constrains request size and source count, validates returned source IDs against the submitted whitelist, and saves nothing until the researcher explicitly selects a candidate.
- The browser-local project record determines which references are marked researcher-verified and included before the UI submits them. The server does not independently verify DOI/publisher records or the browser-local screening decision; Crossref supplies metadata, not proof of source validity.
- Supabase Auth sign-in/sign-up, active institution selection, and first-institution creation with a visible development-project confirmation guard.
- Explicit, one-time manual backup and restore of local research projects to/from a selected institution using the signed-in user's RLS-scoped client. Repeated backup preserves existing creator/linker identities and dataset storage metadata; backup does not delete remote rows.

### Digital Twin foundation

- Capability coverage is explicit. Procedural 3D scenes and generic temporal workflow previews are not presented as experiment-specific state-linked twins.
- Eight original digital-electronics circuit workspaces record distinct logic input/output/fault states.
- The same software logic state drives each supported circuit's 3D scene, telemetry view, and 4D state replay.
- Historical circuit frames are read-only; return to Live before editing.
- Generic non-core workspace outputs remain local run history and are conservatively classified as estimates.
- No physical device or live hardware telemetry is claimed to be connected.

### Supabase schema and access control

- Twelve migrations cover institutions, memberships, research projects and collaborators, citations and screening, dataset/evidence provenance, gap candidates, methodology, experiment links, review-state separation, same-project dataset/run integrity, immutable creator/linker/tenant provenance, email-bound invitations, private dataset Storage policies, and immutable versioned experiment runs.
- Explicit table grants are separate from row-level security policies. Anonymous research-table access is revoked; authenticated access remains subject to RLS.
- PostgreSQL smoke tests cover tenant isolation, suspended memberships, role escalation boundaries, immutable authorship/identity fields, same-project evidence/dataset/run references, invitation-token confidentiality, confirmed-email binding, single-use acceptance, role limits, revocation, external collaborator project-creation restrictions, Storage bucket policy and project isolation, attached-object orphan prevention, run immutability, idempotent recording, revision assignment, and read access.

### CI verification

- GitHub Actions runs ESLint, TypeScript validation, a Next.js production build, all SQL migrations against an isolated PostgreSQL 17 service, and RLS/tenant-integrity smoke tests. The CI Storage schema is a minimal SQL contract for policy testing, not the hosted Supabase Storage service.
- CI reports all npm advisories and production-only advisories separately, applies semver-compatible npm security fixes without `--force`, requires no moderate-or-higher production advisories and no high/critical advisory in the full tree, then commits the refreshed lockfile only after lint, type-check, and build pass. On 2026-12-27, the completed audit reported zero vulnerabilities in both the full and production dependency trees. The Next.js runtime and matching ESLint config are pinned to 16.5.3.
- A green CI run validates the checked-out code and isolated PostgreSQL schema only. It does not connect to or validate a hosted Supabase project.

## Not yet deployed, connected, or complete

- No LabMind development Supabase project has been identified or linked from the repository. A separate project is suspected, but its project ref is unconfirmed.
- No migration has been applied to any hosted Supabase project. Auth, institution creation, and backup/restore have not been exercised against the actual development project.
- The development-project checkbox is a deliberate user confirmation; it cannot independently prove that the configured endpoint is development rather than production.
- Research drafts and experiment histories start browser-local. Project metadata backup and saved run snapshots are explicit user actions; there is no automatic/background sync, offline synchronization, conflict resolution, or deletion propagation.
- A project backup consists of multiple authenticated database requests rather than one cross-table transaction. A failure can leave some records saved; repeatable backup is designed to allow the user to retry, but this is not atomic project-wide backup.
- Institution/project invitation links, confirmed-email acceptance, pending-invitation history, revocation, project member role editing, and project access removal are implemented in code. Links are copied/shared manually; transactional email is not configured. Broader institution administration, member profile lookup, ownership transfer, and project collaboration audit history remain future work.
- Private dataset upload/download is implemented as explicit authenticated actions in a private 50 MiB bucket with a MIME allow-list and project/dataset-scoped Storage policies. New uploads append immutable dataset file versions and advance a current-file pointer; earlier files remain available in version history. A server route downloads the file through the requester's RLS-scoped access, recomputes SHA-256 from actual bytes, compares the byte count and digest, and records an immutable integrity result. The server route requires SUPABASE_SERVICE_ROLE_KEY as a server-only secret; do not expose it to browser code. The database stores the initial browser-computed digest as the expected value, so server verification is the independent check of the stored object bytes. Permanent deletion, retention expiry, and garbage collection of registered historical files are intentionally not implemented because they could break reproducibility references.
- Versioned experiment-run records now have a run-to-run structural comparison view. Evidence can directly reference an immutable saved run through the existing project-scoped foreign key; backup/restore now retains that link. The comparison highlights changed snapshot fields and numeric deltas, but is not a statistical test or proof of repeatability.
- These new migration and application paths have not been exercised against a verified hosted development project. CI tests the SQL contract and Storage policies against an isolated PostgreSQL mock, not the hosted Supabase Storage service.
- Crossref provides bibliographic metadata, not guaranteed full text or independent source verification.
- AI-generated research gaps remain provisional hypotheses. They are not novelty claims or verified discoveries, and require researcher review.
- Generic non-core 3D scenes remain procedural previews, not experiment-specific state-synchronized twins.
- No physical device adapters or live telemetry are connected.

## Next implementation sequence

1. Keep the dependency audit gates green. Review any remaining advisories individually; CI applies only semver-compatible fixes without forced major upgrades.
2. Identify the exact LabMind development/staging Supabase project in the dashboard. Verify its project name, ref, and environment before creating local CLI config or linking it.
3. Inspect remote migration history and perform a dry-run against that confirmed development project. Reconcile any pre-existing manual schema changes before considering an apply.
4. Exercise sign-in/sign-up, institution creation, backup, restore, tenant isolation, and role boundaries with test accounts in development. Do not use production data for these tests.
5. Configure secure invitation email delivery only after the development project is verified; retain the server-side email binding, expiry, and single-use checks.
6. Add broader institution administration, member profile lookup, ownership transfer, department structure, and collaboration audit history.
7. After verifying the exact development Supabase project and remote migration history, test dataset upload, immutable version replacement, historical download, server checksum verification, run recording, and evidence-to-run links. Decide a deliberate data-retention policy before adding permanent deletion or garbage collection for immutable files.
8. Decide and implement shared research-draft synchronization and conflict handling before claiming automatic or cross-device collaboration.
9. Persist approved experiment runs with immutable experiment, method, parameter, and model versions; preserve evidence provenance and technical-validation status.
10. Expand state-linked 3D/4D coverage only when an experiment has a verified state contract and a corresponding testable model.
11. Add physical device adapters only when the actual hardware, protocol, and test environment are available.

## Deployment guardrails

- Keep the current PR in draft pending final review and explicit approval before merging.
- Do not apply migrations to a hosted project until its development identity and remote migration history are verified.
- Never commit service-role keys, database passwords, access tokens, or real local environment files.
- Do not claim cloud synchronization, dataset binary storage, or physical hardware connectivity until those paths are implemented and tested.
