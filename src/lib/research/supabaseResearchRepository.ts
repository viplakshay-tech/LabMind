import type { ResearchProject } from "@/lib/research/researchTypes";
import type {
  ResearchCitation,
  ResearchDatasetProvenance,
  ResearchEvidenceRecord,
  ResearchGapCandidate,
  ResearchMethodologyRecord,
  ResearchExperimentLink,
  ResearchMode,
  ResearchStageId,
  ResearchProjectStatus,
  ResearchEvidenceKind,
  LiteratureScreeningStatus,
} from "@/lib/research/researchTypes";

import { supabase } from "@/lib/supabase";

type DatabaseRow = Record<string, unknown>;

export interface ResearchBackupResult {
  saved: number;
  failures: Array<{ projectId: string; title: string; reason: string }>;
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function requireUuid(value: string, label: string) {
  if (!isUuid(value)) {
    throw new Error(label + " is not a valid UUID. Recreate this record in the current Research Workspace before backing it up.");
  }
}

function textValue(row: DatabaseRow, key: string): string {
  const value = row[key];
  return typeof value === "string" ? value : "";
}

function optionalText(row: DatabaseRow, key: string): string | undefined {
  const value = row[key];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function booleanValue(row: DatabaseRow, key: string): boolean {
  return row[key] === true;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function objectValue(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

function assertNoError(error: { message: string } | null, action: string) {
  if (error) throw new Error(action + ": " + error.message);
}

type ResearchChildTable =
  | "research_citations"
  | "research_datasets"
  | "research_evidence"
  | "research_gap_candidates"
  | "research_methodologies"
  | "research_project_experiments";

async function getExistingAuthorMap(
  table: ResearchChildTable,
  projectId: string,
  authorColumn: "created_by" | "linked_by",
): Promise<Map<string, string>> {
  const result = await supabase
    .from(table)
    .select("id, " + authorColumn)
    .eq("project_id", projectId);

  assertNoError(result.error, "Unable to preserve existing research record authorship");

  type AuthorRow = {
    id: string;
    created_by?: string | null;
    linked_by?: string | null;
  };
  const rows = (result.data ?? []) as unknown as AuthorRow[];

  return new Map(
    rows.map(
      (row): [string, string] => [
        row.id,
        String(row[authorColumn] ?? ""),
      ],
    ),
  );
}

/**
 * PostgreSQL RLS checks INSERT policy predicates for proposed rows in
 * INSERT ... ON CONFLICT DO UPDATE. Split writes so an existing author's
 * immutable identity is never re-submitted as a new INSERT.
 */
async function saveRowsPreservingAuthor(
  table: ResearchChildTable,
  rows: Array<Record<string, unknown>>,
  existingAuthors: Map<string, string>,
  authorColumn: "created_by" | "linked_by",
  projectId: string,
  actionLabel: string,
): Promise<void> {
  const newRows = rows.filter((row) => !existingAuthors.has(String(row.id)));
  const existingRows = rows.filter((row) => existingAuthors.has(String(row.id)));

  if (newRows.length > 0) {
    const inserted = await supabase.from(table).insert(newRows);
    assertNoError(inserted.error, "Unable to create " + actionLabel);
  }

  for (const row of existingRows) {
    const values = { ...row };
    const id = String(values.id);
    delete values.id;
    delete values.project_id;
    delete values[authorColumn];

    const updated = await supabase
      .from(table)
      .update(values)
      .eq("id", id)
      .eq("project_id", projectId)
      .select("id")
      .maybeSingle();

    assertNoError(updated.error, "Unable to update " + actionLabel);
    if (!updated.data) {
      throw new Error(
        "The signed-in user cannot update " + actionLabel + " record " + id +
        " in the selected research project.",
      );
    }
  }
}

type ExistingDatasetStorage = {
  storage_bucket: string | null;
  storage_path: string | null;
  media_type: string | null;
  size_bytes: number | null;
  storage_file_name: string | null;
  checksum_sha256: string | null;
};

async function getExistingDatasetStorageMap(
  projectId: string,
): Promise<Map<string, ExistingDatasetStorage>> {
  const result = await supabase
    .from("research_datasets")
    .select("id, storage_bucket, storage_path, media_type, size_bytes, storage_file_name, checksum_sha256")
    .eq("project_id", projectId);

  assertNoError(result.error, "Unable to preserve existing dataset storage metadata");

  return new Map(
    (result.data ?? []).map((row) => [
      row.id,
      {
        storage_bucket: row.storage_bucket,
        storage_path: row.storage_path,
        media_type: row.media_type,
        size_bytes: row.size_bytes,
        storage_file_name: row.storage_file_name,
        checksum_sha256: row.checksum_sha256,
      },
    ]),
  );
}

async function getExistingEvidenceRunMap(
  projectId: string,
): Promise<Map<string, string>> {
  const result = await supabase
    .from("research_evidence")
    .select("id, experiment_run_id")
    .eq("project_id", projectId);

  assertNoError(result.error, "Unable to preserve existing evidence-to-run links");

  return new Map(
    (result.data ?? [])
      .filter((row) => typeof row.experiment_run_id === "string")
      .map((row) => [row.id, row.experiment_run_id as string]),
  );
}

async function requireCurrentUser() {
  const { data, error } = await supabase.auth.getUser();
  assertNoError(error, "Unable to verify the signed-in account");
  if (!data.user) {
    throw new Error("Sign in to the verified development Supabase project before backing up research records.");
  }
  return data.user;
}

export async function saveResearchProjectToInstitution(
  project: ResearchProject,
  institutionId: string,
): Promise<void> {
  const user = await requireCurrentUser();
  requireUuid(institutionId, "Institution ID");
  requireUuid(project.id, "Research project ID");

  const membership = await supabase
    .from("institution_memberships")
    .select("id")
    .eq("institution_id", institutionId)
    .eq("user_id", user.id)
    .eq("status", "active")
    .maybeSingle();

  assertNoError(membership.error, "Unable to verify active institution membership");
  if (!membership.data) {
    throw new Error("Your account does not have an active membership in the selected institution.");
  }

  const existingProject = await supabase
    .from("research_projects")
    .select("id, institution_id, created_by")
    .eq("id", project.id)
    .maybeSingle();

  assertNoError(existingProject.error, "Unable to inspect the existing research project");

  const projectFields = {
    title: project.title,
    domain: project.domain,
    summary: project.summary,
    research_question: project.researchQuestion,
    hypothesis: project.hypothesis,
    mode: project.mode,
    stage: project.stage,
    status: project.status,
    tags: project.tags,
    updated_at: new Date().toISOString(),
  };

  if (existingProject.data) {
    if (existingProject.data.institution_id !== institutionId) {
      throw new Error("A research project cannot be moved to a different institution during backup.");
    }

    const projectWrite = await supabase
      .from("research_projects")
      .update(projectFields)
      .eq("id", project.id)
      .select("id")
      .maybeSingle();
    assertNoError(projectWrite.error, "Unable to update research project");
    if (!projectWrite.data) {
      throw new Error("The signed-in user cannot edit this research project.");
    }
  } else {
    const projectWrite = await supabase.from("research_projects").insert({
      ...projectFields,
      id: project.id,
      institution_id: institutionId,
      created_by: user.id,
      created_at: project.createdAt,
    });
    assertNoError(projectWrite.error, "Unable to create research project");
  }

  const [
    citationCreators,
    datasetCreators,
    evidenceCreators,
    gapCreators,
    methodologyCreators,
    datasetStorage,
  ] = await Promise.all([
    getExistingAuthorMap("research_citations", project.id, "created_by"),
    getExistingAuthorMap("research_datasets", project.id, "created_by"),
    getExistingAuthorMap("research_evidence", project.id, "created_by"),
    getExistingAuthorMap("research_gap_candidates", project.id, "created_by"),
    getExistingAuthorMap("research_methodologies", project.id, "created_by"),
    getExistingDatasetStorageMap(project.id),
  ]);

  const citationRows = project.citations.map((citation) => {
    requireUuid(citation.id, "Citation ID");
    return {
      id: citation.id,
      project_id: project.id,
      title: citation.title,
      authors: citation.authors ?? null,
      publication_year: citation.year ?? null,
      doi: citation.doi ?? null,
      source_url: citation.url ?? null,
      verification_status: citation.verification,
      abstract: citation.abstract ?? "",
      methods_summary: citation.methodsSummary ?? "",
      key_findings: citation.keyFindings ?? "",
      limitations: citation.limitations ?? "",
      relevance_notes: citation.relevanceNotes ?? "",
      screening_status: citation.screeningStatus ?? "not-screened",
      screened_by: citation.screenedAt ? user.id : null,
      screened_at: citation.screenedAt ?? null,
      created_by: citationCreators.get(citation.id) ?? user.id,
    };
  });

  await saveRowsPreservingAuthor(
    "research_citations",
    citationRows,
    citationCreators,
    "created_by",
    project.id,
    "literature references",
  );

  const datasetRows = project.datasets.map((dataset) => {
    requireUuid(dataset.id, "Dataset ID");
    return {
      id: dataset.id,
      project_id: project.id,
      name: dataset.name,
      source_description: dataset.source,
      storage_bucket: datasetStorage.get(dataset.id)?.storage_bucket ?? null,
      storage_path: datasetStorage.get(dataset.id)?.storage_path ?? null,
      media_type: datasetStorage.get(dataset.id)?.media_type ?? null,
      size_bytes: datasetStorage.get(dataset.id)?.size_bytes ?? null,
      storage_file_name: datasetStorage.get(dataset.id)?.storage_file_name ?? null,
      checksum_sha256: dataset.checksum ?? datasetStorage.get(dataset.id)?.checksum_sha256 ?? null,
      license: dataset.license ?? null,
      collected_at: dataset.collectedAt ?? null,
      imported_at: dataset.importedAt,
      units: dataset.units ?? {},
      provenance_notes: dataset.notes ?? "",
      created_by: datasetCreators.get(dataset.id) ?? user.id,
    };
  });

  await saveRowsPreservingAuthor(
    "research_datasets",
    datasetRows,
    datasetCreators,
    "created_by",
    project.id,
    "dataset provenance",
  );

  const datasetIds = new Set(project.datasets.map((dataset) => dataset.id));
  const existingEvidenceRunMap = await getExistingEvidenceRunMap(project.id);
  const evidenceRows = project.evidence.map((evidence) => {
    requireUuid(evidence.id, "Evidence ID");
    if (evidence.datasetId && !datasetIds.has(evidence.datasetId)) {
      throw new Error("Evidence item " + evidence.label + " references a dataset that is not part of this project.");
    }
    if (evidence.datasetId) requireUuid(evidence.datasetId, "Evidence dataset ID");
    if (evidence.experimentRunId) requireUuid(evidence.experimentRunId, "Evidence experiment-run ID");

    return {
      id: evidence.id,
      project_id: project.id,
      label: evidence.label,
      evidence_kind: evidence.kind,
      source_description: evidence.sourceDescription,
      payload: evidence.payload ?? {},
      method_version: evidence.methodVersion ?? null,
      dataset_id: evidence.datasetId ?? null,
      // Older browser-local drafts may predate run links. Preserve a saved
      // cloud reference unless the current draft explicitly supplies one.
      experiment_run_id:
        evidence.experimentRunId ?? existingEvidenceRunMap.get(evidence.id) ?? null,
      reviewed: evidence.reviewed,
      review_notes: evidence.reviewNotes ?? "",
      reviewed_by: evidence.reviewed ? user.id : null,
      reviewed_at: evidence.reviewedAt ?? null,
      validated: evidence.validated,
      validation_notes: evidence.validationNotes ?? "",
      created_by: evidenceCreators.get(evidence.id) ?? user.id,
      created_at: evidence.createdAt,
    };
  });

  await saveRowsPreservingAuthor(
    "research_evidence",
    evidenceRows,
    evidenceCreators,
    "created_by",
    project.id,
    "research evidence",
  );

  const gapRows = project.gapCandidates.map((gap) => {
    requireUuid(gap.id, "Research-gap candidate ID");
    gap.sourceCitationIds.forEach((id) => requireUuid(id, "Linked citation ID"));
    return {
      id: gap.id,
      project_id: project.id,
      title: gap.title,
      description: gap.description,
      evidence_rationale: gap.evidenceRationale,
      origin: gap.origin,
      status: gap.status,
      review_notes: gap.reviewNotes ?? "",
      reviewed_by: gap.reviewedAt ? user.id : null,
      reviewed_at: gap.reviewedAt ?? null,
      created_by: gapCreators.get(gap.id) ?? user.id,
      created_at: gap.createdAt,
    };
  });

  await saveRowsPreservingAuthor(
    "research_gap_candidates",
    gapRows,
    gapCreators,
    "created_by",
    project.id,
    "research-gap candidates",
  );

  const desiredLinks = project.gapCandidates.flatMap((gap) =>
    gap.sourceCitationIds
      .filter((citationId) => project.citations.some((citation) => citation.id === citationId))
      .map((citationId) => ({
        project_id: project.id,
        gap_candidate_id: gap.id,
        citation_id: citationId,
      })),
  );

  if (desiredLinks.length > 0) {
    const existingLinks = await supabase
      .from("research_gap_candidate_citations")
      .select("gap_candidate_id, citation_id")
      .eq("project_id", project.id);
    assertNoError(existingLinks.error, "Unable to read existing research-gap source links");

    const existingKeys = new Set(
      (existingLinks.data ?? []).map(
        (row) => row.gap_candidate_id + ":" + row.citation_id,
      ),
    );
    const newLinks = desiredLinks.filter(
      (link) => !existingKeys.has(link.gap_candidate_id + ":" + link.citation_id),
    );

    if (newLinks.length > 0) {
      const result = await supabase
        .from("research_gap_candidate_citations")
        .insert(newLinks);
      assertNoError(result.error, "Unable to back up research-gap source links");
    }
  }

  const methodologyRows = project.methodologies.map((methodology) => {
    requireUuid(methodology.id, "Methodology ID");
    return {
      id: methodology.id,
      project_id: project.id,
      title: methodology.title,
      approach: methodology.approach,
      variables: methodology.variables,
      controls: methodology.controls,
      procedure: methodology.procedure,
      assumptions: methodology.assumptions,
      limitations: methodology.limitations,
      method_version: methodology.version,
      status: methodology.status,
      created_by: methodologyCreators.get(methodology.id) ?? user.id,
      updated_by: user.id,
      created_at: methodology.createdAt,
      updated_at: methodology.updatedAt,
    };
  });

  await saveRowsPreservingAuthor(
    "research_methodologies",
    methodologyRows,
    methodologyCreators,
    "created_by",
    project.id,
    "methodology records",
  );

  const experimentLinkers = await getExistingAuthorMap(
    "research_project_experiments",
    project.id,
    "linked_by",
  );

  const experimentRows = project.linkedExperiments.map((experiment) => {
    requireUuid(experiment.id, "Research experiment-link ID");
    return {
      id: experiment.id,
      project_id: project.id,
      experiment_id: experiment.experimentId,
      title: experiment.title,
      department: experiment.department,
      subject: experiment.subject,
      engine_type: experiment.engineType,
      linked_by: experimentLinkers.get(experiment.id) ?? user.id,
      linked_at: experiment.linkedAt,
    };
  });

  await saveRowsPreservingAuthor(
    "research_project_experiments",
    experimentRows,
    experimentLinkers,
    "linked_by",
    project.id,
    "experiment links",
  );
}

export async function backUpResearchProjectsToInstitution(
  projects: ResearchProject[],
  institutionId: string,
): Promise<ResearchBackupResult> {
  const result: ResearchBackupResult = {
    saved: 0,
    failures: [],
  };

  for (const project of projects) {
    try {
      await saveResearchProjectToInstitution(project, institutionId);
      result.saved += 1;
    } catch (error) {
      result.failures.push({
        projectId: project.id,
        title: project.title,
        reason: error instanceof Error ? error.message : "Unknown backup error.",
      });
    }
  }

  return result;
}

export async function loadResearchProjectsFromInstitution(
  institutionId: string,
): Promise<ResearchProject[]> {
  const user = await requireCurrentUser();
  requireUuid(institutionId, "Institution ID");

  const membership = await supabase
    .from("institution_memberships")
    .select("id")
    .eq("institution_id", institutionId)
    .eq("user_id", user.id)
    .eq("status", "active")
    .maybeSingle();

  assertNoError(membership.error, "Unable to verify active institution membership");
  if (!membership.data) {
    throw new Error("Your account does not have an active membership in the selected institution.");
  }

  const projectResult = await supabase
    .from("research_projects")
    .select("*")
    .eq("institution_id", institutionId)
    .order("updated_at", { ascending: false });
  assertNoError(projectResult.error, "Unable to load institution research projects");

  const projectRows = (projectResult.data ?? []) as DatabaseRow[];
  if (projectRows.length === 0) return [];

  const projectIds = projectRows.map((row) => textValue(row, "id"));
  const [
    citationsResult,
    datasetsResult,
    evidenceResult,
    gapsResult,
    gapLinksResult,
    methodsResult,
    experimentsResult,
  ] = await Promise.all([
    supabase.from("research_citations").select("*").in("project_id", projectIds),
    supabase.from("research_datasets").select("*").in("project_id", projectIds),
    supabase.from("research_evidence").select("*").in("project_id", projectIds),
    supabase.from("research_gap_candidates").select("*").in("project_id", projectIds),
    supabase.from("research_gap_candidate_citations").select("*").in("project_id", projectIds),
    supabase.from("research_methodologies").select("*").in("project_id", projectIds),
    supabase.from("research_project_experiments").select("*").in("project_id", projectIds),
  ]);

  assertNoError(citationsResult.error, "Unable to load research citations");
  assertNoError(datasetsResult.error, "Unable to load dataset provenance");
  assertNoError(evidenceResult.error, "Unable to load research evidence");
  assertNoError(gapsResult.error, "Unable to load research-gap candidates");
  assertNoError(gapLinksResult.error, "Unable to load research-gap source links");
  assertNoError(methodsResult.error, "Unable to load methodology records");
  assertNoError(experimentsResult.error, "Unable to load research experiment links");

  const groupByProject = (rows: DatabaseRow[]) => {
    const grouped = new Map<string, DatabaseRow[]>();
    for (const row of rows) {
      const projectId = textValue(row, "project_id");
      const bucket = grouped.get(projectId) ?? [];
      bucket.push(row);
      grouped.set(projectId, bucket);
    }
    return grouped;
  };

  const citations = groupByProject((citationsResult.data ?? []) as DatabaseRow[]);
  const datasets = groupByProject((datasetsResult.data ?? []) as DatabaseRow[]);
  const evidence = groupByProject((evidenceResult.data ?? []) as DatabaseRow[]);
  const gaps = groupByProject((gapsResult.data ?? []) as DatabaseRow[]);
  const methods = groupByProject((methodsResult.data ?? []) as DatabaseRow[]);
  const experiments = groupByProject((experimentsResult.data ?? []) as DatabaseRow[]);
  const sourceLinks = (gapLinksResult.data ?? []) as DatabaseRow[];

  return projectRows.map((row) => {
    const projectId = textValue(row, "id");
    const projectCitations = (citations.get(projectId) ?? []).map((citation): ResearchCitation => ({
      id: textValue(citation, "id"),
      title: textValue(citation, "title"),
      authors: optionalText(citation, "authors"),
      year: typeof citation.publication_year === "number" ? citation.publication_year : undefined,
      doi: optionalText(citation, "doi"),
      url: optionalText(citation, "source_url"),
      abstract: optionalText(citation, "abstract"),
      methodsSummary: optionalText(citation, "methods_summary"),
      keyFindings: optionalText(citation, "key_findings"),
      limitations: optionalText(citation, "limitations"),
      relevanceNotes: optionalText(citation, "relevance_notes"),
      screeningStatus: textValue(citation, "screening_status") as LiteratureScreeningStatus,
      screenedAt: optionalText(citation, "screened_at"),
      verification: textValue(citation, "verification_status") as ResearchCitation["verification"],
    }));

    const projectGaps = (gaps.get(projectId) ?? []).map((gap): ResearchGapCandidate => ({
      id: textValue(gap, "id"),
      title: textValue(gap, "title"),
      description: textValue(gap, "description"),
      evidenceRationale: textValue(gap, "evidence_rationale"),
      sourceCitationIds: sourceLinks
        .filter((link) => link.gap_candidate_id === gap.id)
        .map((link) => textValue(link, "citation_id")),
      origin: textValue(gap, "origin") as ResearchGapCandidate["origin"],
      status: textValue(gap, "status") as ResearchGapCandidate["status"],
      createdAt: textValue(gap, "created_at"),
      reviewNotes: optionalText(gap, "review_notes"),
      reviewedAt: optionalText(gap, "reviewed_at"),
    }));

    const projectDatasets = (datasets.get(projectId) ?? []).map((dataset): ResearchDatasetProvenance => ({
      id: textValue(dataset, "id"),
      name: textValue(dataset, "name"),
      source: textValue(dataset, "source_description"),
      collectedAt: optionalText(dataset, "collected_at"),
      importedAt: textValue(dataset, "imported_at"),
      checksum: optionalText(dataset, "checksum_sha256"),
      license: optionalText(dataset, "license"),
      storageAttached: Boolean(optionalText(dataset, "storage_path")),
      storageFileName: optionalText(dataset, "storage_file_name"),
      mediaType: optionalText(dataset, "media_type"),
      sizeBytes: typeof dataset.size_bytes === "number" ? dataset.size_bytes : undefined,
      units: objectValue(dataset.units) as Record<string, string> | undefined,
      notes: optionalText(dataset, "provenance_notes"),
    }));

    const projectEvidence = (evidence.get(projectId) ?? []).map((record): ResearchEvidenceRecord => ({
      id: textValue(record, "id"),
      label: textValue(record, "label"),
      kind: textValue(record, "evidence_kind") as ResearchEvidenceKind,
      sourceDescription: textValue(record, "source_description"),
      createdAt: textValue(record, "created_at"),
      reviewed: booleanValue(record, "reviewed"),
      reviewNotes: optionalText(record, "review_notes"),
      reviewedAt: optionalText(record, "reviewed_at"),
      validated: booleanValue(record, "validated"),
      validationNotes: optionalText(record, "validation_notes"),
      methodVersion: optionalText(record, "method_version"),
      datasetId: optionalText(record, "dataset_id"),
      experimentRunId: optionalText(record, "experiment_run_id"),
      payload: objectValue(record.payload),
    }));

    const projectMethods = (methods.get(projectId) ?? []).map((method): ResearchMethodologyRecord => ({
      id: textValue(method, "id"),
      title: textValue(method, "title"),
      approach: textValue(method, "approach"),
      variables: textValue(method, "variables"),
      controls: textValue(method, "controls"),
      procedure: textValue(method, "procedure"),
      assumptions: textValue(method, "assumptions"),
      limitations: textValue(method, "limitations"),
      version: textValue(method, "method_version"),
      status: textValue(method, "status") as ResearchMethodologyRecord["status"],
      createdAt: textValue(method, "created_at"),
      updatedAt: textValue(method, "updated_at"),
    }));

    const projectExperiments = (experiments.get(projectId) ?? []).map((experiment): ResearchExperimentLink => ({
      id: textValue(experiment, "id"),
      experimentId: textValue(experiment, "experiment_id"),
      title: textValue(experiment, "title"),
      department: textValue(experiment, "department"),
      subject: textValue(experiment, "subject"),
      engineType: textValue(experiment, "engine_type"),
      linkedAt: textValue(experiment, "linked_at"),
    }));

    const projectRecord: ResearchProject = {
      id: projectId,
      title: textValue(row, "title"),
      domain: textValue(row, "domain"),
      summary: textValue(row, "summary"),
      researchQuestion: textValue(row, "research_question"),
      hypothesis: textValue(row, "hypothesis"),
      mode: textValue(row, "mode") as ResearchMode,
      stage: textValue(row, "stage") as ResearchStageId,
      status: textValue(row, "status") as ResearchProjectStatus,
      createdAt: textValue(row, "created_at"),
      updatedAt: textValue(row, "updated_at"),
      citations: projectCitations,
      datasets: projectDatasets,
      evidence: projectEvidence,
      gapCandidates: projectGaps,
      methodologies: projectMethods,
      linkedExperiments: projectExperiments,
      tags: stringArray(row.tags),
    };

    return projectRecord;
  });
}
