# Research + Digital Twin Foundation — implementation status

Branch: labmind/research-twin-foundation

This status separates committed code from deployed infrastructure. A migration file or UI screen does not mean a feature is cloud-connected or production-ready.

## Implemented in this branch

### Research infrastructure

- Research project creation and a 13-stage, researcher-controlled lifecycle.
- Crossref bibliographic metadata discovery and project import.
- Manual citation records, source-verification state, method/findings/limitations notes, and inclusion/exclusion screening with rationale.
- Source-linked candidate research gaps and researcher review notes.
- Methodology and experiment-design records with version, approach, variables, controls, procedure, assumptions, and limitations.
- Dataset provenance register.
- Evidence provenance types: observed, simulated, calculated, estimated, predicted, and AI-generated.
- Separate researcher review and technical validation fields.
- Links from experiment workspaces to research projects.
- Import of saved experiment runs and core circuit-state snapshots into project evidence with origin and captured payload retained.
- Markdown report and JSON export.
- Supabase Auth sign-in/sign-up, active institution selection, and first-institution creation with an explicit project-ref confirmation guard.
- One-time, repeatable manual backup and restore of local research projects to/from a selected institution; creator/linker provenance is preserved on repeated backups.
- Source-grounded AI research-gap suggestions. The endpoint requires an authenticated Supabase session, accepts only references marked researcher-verified and included, whitelists source IDs, and creates provisional ai-suggested candidates only when the researcher chooses to save them.

### Digital Twin foundation

- Capability coverage is explicit; 3D previews and temporal workflow previews are not represented as universally available digital twins.
- The eight original digital circuit workspaces record distinct input/output/fault states.
- The same software logic state drives the 3D circuit scene, telemetry, and 4D replay.
- Historical circuit frames are read-only; return to Live before making changes.
- Generic workspace outputs are preserved as local run history and conservatively classified as estimates.

### Supabase schema foundation

- Seven migration files cover institutions, active memberships, project collaboration, citations, literature screening, datasets, evidence provenance, research-gap candidates, methodology records, experiment links, review-state separation, and project/dataset tenant integrity.
- Row-level policies restrict institution and project access and protect elevated membership roles.
- .env.example gives safe placeholder names; real values belong only in local .env.local.

## Not yet deployed or connected

- No Supabase project has been linked or identified from the repository; actual Auth and backup/restore behavior has not been verified against a LabMind development project.
- No migrations have been applied to a Supabase project.
- Manual authenticated research backup/restore is implemented, but automatic/background sync, conflict resolution, deletion propagation, and offline sync are not implemented.
- Browser-local projects and experiment histories do not sync between users or devices.
- Institution sign-up/selection/creation is implemented; invitations, administration UI, and persistent project collaboration management are not implemented.
- Dataset binary upload, private Storage, checksum verification, and retention controls are not implemented.
- Crossref gives metadata, not full text or source verification.
- AI gap suggestions are integrated as a provisional, source-ID-whitelisted workflow; only researcher-verified included sources are supplied, and saving a suggestion creates an ai-suggested candidate requiring human review.
- Generic non-core 3D scenes remain procedural previews, not experiment-specific state-synchronized twins.
- No physical hardware adapters or live telemetry are connected.
- CI is configured, but a green lint/type-check/build result is not claimed until a completed run confirms it.

## Next implementation sequence

1. Complete lint, TypeScript, and production-build checks.
2. Identify and link a dedicated development Supabase project; review migration history and dry-run all eight migrations before applying them.
3. Test tenant isolation and role escalation in development.
4. Implement an authenticated Supabase persistence adapter and institution onboarding.
5. Add private dataset storage and server-side access checks.
6. Add source-grounded AI gap suggestions; all generated candidates must retain ai-suggested origin and require human review.
7. Persist approved experiment run records with immutable source/method versions.
8. Expand state-linked 3D/4D twin support per experiment only where a verified model/state contract exists.
9. Add physical device adapters only when real hardware and its telemetry protocol are available for testing.