export const RESEARCH_STAGES = [
  {
    id: "idea",
    title: "Idea",
    description: "Frame the opportunity, context, and intended contribution.",
    exitCriteria: "A focused idea and problem context are recorded.",
  },
  {
    id: "literature",
    title: "Literature",
    description: "Discover, screen, and critically review relevant sources.",
    exitCriteria: "Relevant sources and their relevance are documented.",
  },
  {
    id: "gap",
    title: "Gap exploration",
    description: "Compare prior work and formulate candidate research gaps.",
    exitCriteria: "A candidate gap is supported by reviewed evidence.",
  },
  {
    id: "question",
    title: "Question",
    description: "Turn the selected gap into a precise research question.",
    exitCriteria: "The research question is specific and answerable.",
  },
  {
    id: "methodology",
    title: "Methodology",
    description: "Select methods, variables, instruments, and analysis strategy.",
    exitCriteria: "The method and its assumptions are documented.",
  },
  {
    id: "design",
    title: "Experiment design",
    description: "Define procedures, controls, parameters, and safety checks.",
    exitCriteria: "The design is reproducible and ready for execution.",
  },
  {
    id: "data",
    title: "Data collection",
    description: "Collect observations or import datasets with provenance.",
    exitCriteria: "Data sources, units, timestamps, and methods are recorded.",
  },
  {
    id: "analysis",
    title: "Analysis",
    description: "Process data and record calculations and analytical steps.",
    exitCriteria: "Analysis outputs can be traced to source data and methods.",
  },
  {
    id: "validation",
    title: "Validation",
    description: "Check methods, uncertainty, controls, and reproducibility.",
    exitCriteria: "Validation evidence and limitations are documented.",
  },
  {
    id: "interpretation",
    title: "Interpretation",
    description: "Explain findings without overstating what the evidence shows.",
    exitCriteria: "Conclusions are linked to evidence and limitations.",
  },
  {
    id: "documentation",
    title: "Documentation",
    description: "Prepare reports, figures, citations, and supporting material.",
    exitCriteria: "A reviewable research record is complete.",
  },
  {
    id: "collaboration",
    title: "Collaboration",
    description: "Coordinate review, contributions, and institutional feedback.",
    exitCriteria: "Contributions and review outcomes are recorded.",
  },
  {
    id: "archive",
    title: "Archive",
    description: "Preserve versions, data provenance, and the final research record.",
    exitCriteria: "The project record is archived for future reference.",
  },
] as const;

export type ResearchStageId = (typeof RESEARCH_STAGES)[number]["id"];
export type ResearchMode = "virtual" | "physical" | "hybrid" | "computational";
export type ResearchProjectStatus = "active" | "on-hold" | "archived";
export type ResearchEvidenceKind =
  | "observed"
  | "simulated"
  | "calculated"
  | "estimated"
  | "predicted"
  | "ai-generated";

export type LiteratureScreeningStatus = "not-screened" | "include" | "exclude";

export interface ResearchCitation {
  id: string;
  title: string;
  authors?: string;
  year?: number;
  doi?: string;
  url?: string;
  abstract?: string;
  methodsSummary?: string;
  keyFindings?: string;
  limitations?: string;
  relevanceNotes?: string;
  screeningStatus: LiteratureScreeningStatus;
  screenedAt?: string;
  verification: "unverified" | "researcher-verified";
}

export interface ResearchDatasetProvenance {
  id: string;
  name: string;
  source: string;
  collectedAt?: string;
  importedAt: string;
  checksum?: string;
  license?: string;
  units?: Record<string, string>;
  notes?: string;
  storageAttached?: boolean;
  storageFileName?: string;
  mediaType?: string;
  sizeBytes?: number;
}

export type ResearchGapStatus =
  | "candidate"
  | "under-review"
  | "reviewed"
  | "rejected";

export interface ResearchGapCandidate {
  id: string;
  title: string;
  description: string;
  evidenceRationale: string;
  sourceCitationIds: string[];
  origin: "researcher-authored" | "ai-suggested";
  status: ResearchGapStatus;
  createdAt: string;
  reviewNotes?: string;
  reviewedAt?: string;
}

export interface ResearchMethodologyRecord {
  id: string;
  title: string;
  approach: string;
  variables: string;
  controls: string;
  procedure: string;
  assumptions: string;
  limitations: string;
  version: string;
  status: "draft" | "reviewed";
  createdAt: string;
  updatedAt: string;
}

export interface ResearchEvidenceRecord {
  id: string;
  label: string;
  kind: ResearchEvidenceKind;
  sourceDescription: string;
  createdAt: string;
  reviewed: boolean;
  reviewNotes?: string;
  reviewedAt?: string;
  validated: boolean;
  validationNotes?: string;
  methodVersion?: string;
  datasetId?: string;
  experimentRunId?: string;
  payload?: Record<string, unknown>;
}

export interface ResearchExperimentLink {
  id: string;
  experimentId: string;
  title: string;
  department: string;
  subject: string;
  engineType: string;
  linkedAt: string;
}

export interface ResearchProject {
  id: string;
  title: string;
  domain: string;
  summary: string;
  researchQuestion: string;
  hypothesis: string;
  mode: ResearchMode;
  stage: ResearchStageId;
  status: ResearchProjectStatus;
  createdAt: string;
  updatedAt: string;
  citations: ResearchCitation[];
  datasets: ResearchDatasetProvenance[];
  evidence: ResearchEvidenceRecord[];
  gapCandidates: ResearchGapCandidate[];
  methodologies: ResearchMethodologyRecord[];
  linkedExperiments: ResearchExperimentLink[];
  tags: string[];
}

export interface CreateResearchProjectInput {
  title: string;
  domain: string;
  summary: string;
  researchQuestion: string;
  hypothesis?: string;
  mode: ResearchMode;
  tags?: string[];
}

export function createResearchProject(
  input: CreateResearchProjectInput,
  id: string,
  now: string,
): ResearchProject {
  return {
    id,
    title: input.title.trim(),
    domain: input.domain.trim(),
    summary: input.summary.trim(),
    researchQuestion: input.researchQuestion.trim(),
    hypothesis: (input.hypothesis ?? "").trim(),
    mode: input.mode,
    stage: "idea",
    status: "active",
    createdAt: now,
    updatedAt: now,
    citations: [],
    datasets: [],
    evidence: [],
    gapCandidates: [],
    methodologies: [],
    linkedExperiments: [],
    tags: (input.tags ?? []).map((tag) => tag.trim()).filter(Boolean),
  };
}

export function advanceResearchProject(
  project: ResearchProject,
  now: string,
): ResearchProject {
  const currentIndex = RESEARCH_STAGES.findIndex(
    (stage) => stage.id === project.stage,
  );
  const nextStage = RESEARCH_STAGES[
    Math.min(currentIndex + 1, RESEARCH_STAGES.length - 1)
  ];

  return {
    ...project,
    stage: nextStage.id,
    updatedAt: now,
  };
}

export function getResearchProgress(stageId: ResearchStageId): number {
  const stageIndex = RESEARCH_STAGES.findIndex(
    (stage) => stage.id === stageId,
  );

  if (stageIndex < 0) return 0;
  return Math.round((stageIndex / (RESEARCH_STAGES.length - 1)) * 100);
}

export function isResearchProject(value: unknown): value is ResearchProject {
  if (!value || typeof value !== "object") return false;

  const candidate = value as Partial<ResearchProject>;
  const validModes: ResearchMode[] = [
    "virtual",
    "physical",
    "hybrid",
    "computational",
  ];
  const validStatuses: ResearchProjectStatus[] = [
    "active",
    "on-hold",
    "archived",
  ];

  return (
    typeof candidate.id === "string" &&
    typeof candidate.title === "string" &&
    typeof candidate.domain === "string" &&
    typeof candidate.researchQuestion === "string" &&
    typeof candidate.createdAt === "string" &&
    typeof candidate.updatedAt === "string" &&
    validModes.includes(candidate.mode as ResearchMode) &&
    validStatuses.includes(candidate.status as ResearchProjectStatus) &&
    RESEARCH_STAGES.some((stage) => stage.id === candidate.stage) &&
    Array.isArray(candidate.citations) &&
    Array.isArray(candidate.datasets) &&
    Array.isArray(candidate.evidence) &&
    Array.isArray(candidate.tags)
  );
}


export function normalizeResearchProject(
  project: ResearchProject,
): ResearchProject {
  const legacy = project as ResearchProject & {
    gapCandidates?: ResearchGapCandidate[];
    methodologies?: ResearchMethodologyRecord[];
  };

  return {
    ...legacy,
    citations: Array.isArray(legacy.citations)
      ? legacy.citations.map((citation) => ({
          ...citation,
          screeningStatus:
            citation.screeningStatus ?? "not-screened",
        }))
      : [],
    evidence: Array.isArray(legacy.evidence)
      ? legacy.evidence.map((record) => {
          const oldRecord = record as ResearchEvidenceRecord & {
            reviewed?: boolean;
            reviewNotes?: string;
            reviewedAt?: string;
          };
          if (typeof oldRecord.reviewed === "boolean") {
            return oldRecord;
          }
          const wasPreviouslyReviewed = Boolean(oldRecord.validated);
          return {
            ...oldRecord,
            reviewed: wasPreviouslyReviewed,
            reviewNotes: wasPreviouslyReviewed
              ? oldRecord.validationNotes
              : undefined,
            reviewedAt: wasPreviouslyReviewed
              ? oldRecord.createdAt
              : undefined,
            validated: false,
            validationNotes: undefined,
          };
        })
      : [],
    gapCandidates: Array.isArray(legacy.gapCandidates)
      ? legacy.gapCandidates
      : [],
    methodologies: Array.isArray(legacy.methodologies)
      ? legacy.methodologies
      : [],
    linkedExperiments: Array.isArray(legacy.linkedExperiments)
      ? legacy.linkedExperiments
      : [],
  };
}

export function getEvidenceTrustLabel(kind: ResearchEvidenceKind): string {
  switch (kind) {
    case "observed":
      return "Observed data";
    case "simulated":
      return "Simulated output";
    case "calculated":
      return "Calculated result";
    case "estimated":
      return "Estimated workspace output";
    case "predicted":
      return "Prediction";
    case "ai-generated":
      return "AI-generated content";
  }
}
