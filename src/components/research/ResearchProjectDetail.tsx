"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  CircleDot,
  Clock3,
  CloudDownload,
  CloudUpload,
  Database,
  Download,
  FileCheck2,
  FileJson2,
  FileText,
  FlaskConical,
  Link2,
  LoaderCircle,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Target,
} from "lucide-react";

import { isExperimentRunSnapshot, type ExperimentRunSnapshot } from "@/lib/digitalTwinState";
import { supabase } from "@/lib/supabase";
import {
  downloadResearchDatasetAsset,
  uploadResearchDatasetAsset,
} from "@/lib/research/supabaseResearchAssets";
import ResearchDatasetVersionHistory from "@/components/research/ResearchDatasetVersionHistory";
import ResearchRunComparison from "@/components/research/ResearchRunComparison";
import {
  loadResearchExperimentRuns,
  saveResearchExperimentRunSnapshots,
  type ResearchExperimentRunInput,
  type ResearchExperimentRunRecord,
} from "@/lib/research/supabaseExperimentRuns";
import ResearchCollaborationManager from "@/components/research/ResearchCollaborationManager";
import { isCircuitWorkspaceSnapshot } from "@/lib/circuitHistory";
import type { CircuitWorkspaceSnapshot } from "@/types/circuitWorkspace";

import {
  advanceResearchProject,
  getEvidenceTrustLabel,
  getResearchProgress,
  isResearchProject,
  normalizeResearchProject,
  RESEARCH_STAGES,
  type ResearchCitation,
  type ResearchDatasetProvenance,
  type ResearchEvidenceKind,
  type ResearchEvidenceRecord,
  type ResearchGapStatus,
  type ResearchMethodologyRecord,
  type ResearchProject,
  type ResearchExperimentLink,
} from "@/lib/research/researchTypes";

const STORAGE_KEY = "labmind.research-projects.v1";

type LiteratureDiscoveryResult = {
  doi?: string;
  title: string;
  authors: string[];
  year?: number;
  journal?: string;
  publisher?: string;
  type?: string;
  sourceUrl?: string;
  abstract?: string;
};

type GapSuggestion = {
  id: string;
  title: string;
  description: string;
  evidenceRationale: string;
  sourceCitationIds: string[];
};

type TabId = "overview" | "literature" | "gaps" | "methodology" | "experiments" | "datasets" | "evidence";

const EVIDENCE_KINDS: ResearchEvidenceKind[] = [
  "observed",
  "simulated",
  "calculated",
  "estimated",
  "predicted",
  "ai-generated",
];

export default function ResearchProjectDetail({ projectId }: { projectId: string }) {
  const [projects, setProjects] = useState<ResearchProject[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [storageWarning, setStorageWarning] = useState("");
  const [tab, setTab] = useState<TabId>("overview");
  const [citationDraft, setCitationDraft] = useState({
    title: "",
    authors: "",
    year: "",
    doi: "",
    url: "",
    abstract: "",
    methodsSummary: "",
    keyFindings: "",
    limitations: "",
    relevanceNotes: "",
  });
  const [citationScreeningNotes, setCitationScreeningNotes] = useState<Record<string, string>>({});
  const [literatureQuery, setLiteratureQuery] = useState("");
  const [literatureResults, setLiteratureResults] = useState<LiteratureDiscoveryResult[]>([]);
  const [literatureSearchStatus, setLiteratureSearchStatus] = useState<"idle" | "loading" | "error">("idle");
  const [literatureSearchError, setLiteratureSearchError] = useState("");
  const [literatureActionMessage, setLiteratureActionMessage] = useState("");
  const [datasetDraft, setDatasetDraft] = useState({
    name: "",
    source: "",
    collectedAt: "",
    license: "",
    units: "",
    notes: "",
  });
  const [evidenceDraft, setEvidenceDraft] = useState({
    label: "",
    kind: "observed" as ResearchEvidenceKind,
    sourceDescription: "",
    methodVersion: "",
    experimentRunId: "",
  });
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [gapDraft, setGapDraft] = useState({
    title: "",
    description: "",
    evidenceRationale: "",
    sourceCitationIds: [] as string[],
  });
  const [gapReviewNotes, setGapReviewNotes] = useState<Record<string, string>>({});
  const [gapSuggestions, setGapSuggestions] = useState<GapSuggestion[]>([]);
  const [gapSuggestionsLoading, setGapSuggestionsLoading] = useState(false);
  const [gapSuggestionError, setGapSuggestionError] = useState("");
  const [gapSuggestionNote, setGapSuggestionNote] = useState("");
  const [experimentImportMessage, setExperimentImportMessage] = useState("");
  const [datasetAssetBusyId, setDatasetAssetBusyId] = useState("");
  const [datasetAssetMessage, setDatasetAssetMessage] = useState("");
  const [savedRunRecords, setSavedRunRecords] = useState<Record<string, ResearchExperimentRunRecord[]>>({});
  const [savedRunBusyId, setSavedRunBusyId] = useState("");
  const [savedRunMessage, setSavedRunMessage] = useState("");
  const [methodDraft, setMethodDraft] = useState({
    title: "",
    approach: "",
    variables: "",
    controls: "",
    procedure: "",
    assumptions: "",
    limitations: "",
    version: "v1",
  });

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const saved = window.localStorage.getItem(STORAGE_KEY);
        if (saved) {
          const parsed: unknown = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            setProjects(parsed.filter(isResearchProject).map(normalizeResearchProject));
          }
        }
      } catch {
        setStorageWarning("Research drafts could not be loaded from browser storage.");
      } finally {
        setHydrated(true);
      }
    }, 0);

    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(projects));
    } catch {
      window.setTimeout(() => {
        setStorageWarning("Browser storage is unavailable; changes may not persist after closing this page.");
      }, 0);
    }
  }, [hydrated, projects]);

  const project = projects.find((item) => item.id === projectId) ?? null;
  const eligibleCitationCount =
    project?.citations.filter(
      (citation) =>
        citation.verification === "researcher-verified" &&
        citation.screeningStatus === "include",
    ).length ?? 0;

  function updateCurrent(
    transform: (current: ResearchProject) => ResearchProject,
  ) {
    const now = new Date().toISOString();
    setProjects((current) =>
      current.map((item) =>
        item.id === projectId
          ? { ...transform(item), updatedAt: now }
          : item,
      ),
    );
  }

  function addCitation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!citationDraft.title.trim()) return;

    const citation: ResearchCitation = {
      id: window.crypto.randomUUID(),
      title: citationDraft.title.trim(),
      authors: citationDraft.authors.trim() || undefined,
      year: citationDraft.year ? Number(citationDraft.year) : undefined,
      doi: citationDraft.doi.trim() || undefined,
      url: citationDraft.url.trim() || undefined,
      abstract: citationDraft.abstract.trim() || undefined,
      methodsSummary: citationDraft.methodsSummary.trim() || undefined,
      keyFindings: citationDraft.keyFindings.trim() || undefined,
      limitations: citationDraft.limitations.trim() || undefined,
      relevanceNotes: citationDraft.relevanceNotes.trim() || undefined,
      screeningStatus: "not-screened",
      verification: "unverified",
    };

    updateCurrent((current) => ({
      ...current,
      citations: [...current.citations, citation],
    }));
    setCitationDraft({
      title: "",
      authors: "",
      year: "",
      doi: "",
      url: "",
      abstract: "",
      methodsSummary: "",
      keyFindings: "",
      limitations: "",
      relevanceNotes: "",
    });
  }

  async function searchLiterature(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = literatureQuery.trim();
    if (query.length < 3) {
      setLiteratureSearchError("Enter at least three characters.");
      setLiteratureSearchStatus("error");
      return;
    }

    setLiteratureSearchStatus("loading");
    setLiteratureSearchError("");
    setLiteratureActionMessage("");

    try {
      const response = await fetch(
        `/api/research/literature?q=${encodeURIComponent(query)}`,
      );
      const payload = (await response.json()) as {
        error?: string;
        items?: LiteratureDiscoveryResult[];
      };

      if (!response.ok) {
        throw new Error(payload.error || "Literature search failed.");
      }

      setLiteratureResults(Array.isArray(payload.items) ? payload.items : []);
      setLiteratureSearchStatus("idle");
    } catch (error) {
      setLiteratureSearchError(
        error instanceof Error
          ? error.message
          : "Literature discovery is temporarily unavailable.",
      );
      setLiteratureSearchStatus("error");
    }
  }

  function addDiscoveredCitation(result: LiteratureDiscoveryResult) {
    const duplicate = project?.citations.some(
      (citation) =>
        (result.doi && citation.doi?.toLowerCase() === result.doi.toLowerCase()) ||
        citation.title.trim().toLowerCase() === result.title.trim().toLowerCase(),
    );

    if (duplicate) {
      setLiteratureActionMessage("This publication is already in the project literature register.");
      return;
    }

    const citation: ResearchCitation = {
      id: window.crypto.randomUUID(),
      title: result.title,
      authors: result.authors.join(", ") || undefined,
      year: result.year,
      doi: result.doi,
      url: result.sourceUrl,
      abstract: result.abstract,
      screeningStatus: "not-screened",
      verification: "unverified",
    };

    updateCurrent((current) => ({
      ...current,
      citations: [...current.citations, citation],
    }));
    setLiteratureActionMessage("Added as an unverified reference. Check the DOI or publisher source before marking it verified.");
  }

  function verifyCitation(citationId: string) {
    updateCurrent((current) => ({
      ...current,
      citations: current.citations.map((citation) =>
        citation.id === citationId
          ? { ...citation, verification: "researcher-verified" }
          : citation,
      ),
    }));
  }

  function screenCitation(
    citationId: string,
    screeningStatus: "include" | "exclude",
  ) {
    const notes = (citationScreeningNotes[citationId] ?? "").trim();
    if (!notes) return;

    const screenedAt = new Date().toISOString();
    updateCurrent((current) => ({
      ...current,
      citations: current.citations.map((citation) =>
        citation.id === citationId
          ? {
              ...citation,
              screeningStatus,
              relevanceNotes: notes,
              screenedAt,
            }
          : citation,
      ),
    }));
    setCitationScreeningNotes((current) => ({ ...current, [citationId]: "" }));
  }

  function addDataset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!datasetDraft.name.trim() || !datasetDraft.source.trim()) return;

    const units: Record<string, string> = {};
    datasetDraft.units
      .split(";")
      .map((entry) => entry.trim())
      .filter(Boolean)
      .forEach((entry) => {
        const separator = entry.indexOf(":");
        const key = (separator < 0 ? entry : entry.slice(0, separator)).trim();
        const unit = separator < 0 ? "unspecified" : entry.slice(separator + 1).trim();
        if (key) units[key] = unit || "unspecified";
      });

    const dataset: ResearchDatasetProvenance = {
      id: window.crypto.randomUUID(),
      name: datasetDraft.name.trim(),
      source: datasetDraft.source.trim(),
      collectedAt: datasetDraft.collectedAt || undefined,
      importedAt: new Date().toISOString(),
      license: datasetDraft.license.trim() || undefined,
      units,
      notes: datasetDraft.notes.trim() || undefined,
    };

    updateCurrent((current) => ({
      ...current,
      datasets: [...current.datasets, dataset],
    }));
    setDatasetDraft({
      name: "",
      source: "",
      collectedAt: "",
      license: "",
      units: "",
      notes: "",
    });
  }

  async function uploadDatasetAsset(dataset: ResearchDatasetProvenance, file: File) {
    if (!project) return;
    setDatasetAssetBusyId(dataset.id);
    setDatasetAssetMessage("");

    try {
      const uploaded = await uploadResearchDatasetAsset(project.id, dataset, file);
      updateCurrent((current) => ({
        ...current,
        datasets: current.datasets.map((item) =>
          item.id === dataset.id ? { ...item, ...uploaded } : item,
        ),
      }));
      setDatasetAssetMessage(
        "Version " + uploaded.versionNumber + " (" + uploaded.storageFileName +
        ") was saved to private project storage. Browser SHA-256 fingerprint: " +
        uploaded.checksum + ". Run server verification from the version history.",
      );
    } catch (uploadError) {
      setDatasetAssetMessage(
        uploadError instanceof Error
          ? uploadError.message
          : "The dataset file could not be uploaded.",
      );
    } finally {
      setDatasetAssetBusyId("");
    }
  }

  async function downloadDatasetAsset(dataset: ResearchDatasetProvenance) {
    if (!project) return;
    setDatasetAssetBusyId(dataset.id);
    setDatasetAssetMessage("");

    try {
      await downloadResearchDatasetAsset(project.id, dataset.id);
      setDatasetAssetMessage("Private dataset download started: " + (dataset.storageFileName ?? dataset.name));
    } catch (downloadError) {
      setDatasetAssetMessage(
        downloadError instanceof Error
          ? downloadError.message
          : "The private dataset could not be downloaded.",
      );
    } finally {
      setDatasetAssetBusyId("");
    }
  }

  function addEvidence(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!evidenceDraft.label.trim() || !evidenceDraft.sourceDescription.trim()) return;

    const evidence: ResearchEvidenceRecord = {
      id: window.crypto.randomUUID(),
      label: evidenceDraft.label.trim(),
      kind: evidenceDraft.kind,
      sourceDescription: evidenceDraft.sourceDescription.trim(),
      createdAt: new Date().toISOString(),
      reviewed: false,
      validated: false,
      methodVersion: evidenceDraft.methodVersion.trim() || undefined,
      experimentRunId: evidenceDraft.experimentRunId || undefined,
    };

    updateCurrent((current) => ({
      ...current,
      evidence: [...current.evidence, evidence],
    }));
    setEvidenceDraft({
      label: "",
      kind: "observed",
      sourceDescription: "",
      methodVersion: "",
      experimentRunId: "",
    });
  }

  function recordEvidenceReview(evidenceId: string) {
    const note = (reviewNotes[evidenceId] ?? "").trim();
    if (!note) return;

    updateCurrent((current) => ({
      ...current,
      evidence: current.evidence.map((record) =>
        record.id === evidenceId
          ? {
              ...record,
              reviewed: true,
              reviewNotes: note,
              reviewedAt: new Date().toISOString(),
            }
          : record,
      ),
    }));
    setReviewNotes((current) => ({ ...current, [evidenceId]: "" }));
  }

  async function generateGapSuggestions() {
    const eligibleCitations = (project?.citations ?? [])
      .filter(
        (citation) =>
          citation.verification === "researcher-verified" &&
          citation.screeningStatus === "include",
      )
      .sort((left, right) =>
        (right.screenedAt ?? "").localeCompare(left.screenedAt ?? ""),
      )
      .slice(0, 8);

    if (eligibleCitations.length < 2) {
      setGapSuggestionError(
        "Include and researcher-verify at least two literature references before asking AI to compare them.",
      );
      return;
    }

    setGapSuggestionsLoading(true);
    setGapSuggestionError("");
    setGapSuggestionNote("");
    setGapSuggestions([]);

    try {
      const { data: sessionData, error: sessionError } =
        await supabase.auth.getSession();

      if (sessionError) throw sessionError;
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) {
        throw new Error("Sign in to the verified development Supabase project before requesting AI gap suggestions.");
      }

      const response = await fetch("/api/research/gap-suggestions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + accessToken,
        },
        body: JSON.stringify({
          project: {
            title: project?.title,
            domain: project?.domain,
            summary: project?.summary,
            researchQuestion: project?.researchQuestion,
            hypothesis: project?.hypothesis,
          },
          citations: eligibleCitations.map((citation) => ({
            id: citation.id,
            title: citation.title,
            authors: citation.authors,
            year: citation.year,
            abstract: citation.abstract?.slice(0, 1000),
            methodsSummary: citation.methodsSummary?.slice(0, 800),
            keyFindings: citation.keyFindings?.slice(0, 800),
            limitations: citation.limitations?.slice(0, 600),
            relevanceNotes: citation.relevanceNotes?.slice(0, 600),
            verification: citation.verification,
            screeningStatus: citation.screeningStatus,
          })),
        }),
      });

      const result = (await response.json()) as {
        error?: string;
        note?: string;
        suggestions?: Array<{
          title: string;
          description: string;
          evidenceRationale: string;
          sourceCitationIds: string[];
        }>;
      };

      if (!response.ok) {
        throw new Error(result.error || "AI research-gap analysis failed.");
      }

      const allowedIds = new Set(eligibleCitations.map((citation) => citation.id));
      const safeSuggestions = (result.suggestions ?? [])
        .filter(
          (suggestion) =>
            typeof suggestion.title === "string" &&
            typeof suggestion.description === "string" &&
            typeof suggestion.evidenceRationale === "string" &&
            Array.isArray(suggestion.sourceCitationIds),
        )
        .map((suggestion) => ({
          ...suggestion,
          id: window.crypto.randomUUID(),
          sourceCitationIds: [...new Set(
            suggestion.sourceCitationIds.filter((id) => allowedIds.has(id)),
          )],
        }))
        .filter((suggestion) => suggestion.sourceCitationIds.length >= 2);

      setGapSuggestions(safeSuggestions);
      setGapSuggestionNote(
        safeSuggestions.length > 0
          ? result.note || "AI outputs are provisional candidates and require researcher review."
          : "No supported candidate was returned from the supplied literature. This is not proof that no research gap exists.",
      );
    } catch (suggestionError) {
      setGapSuggestionError(
        suggestionError instanceof Error
          ? suggestionError.message
          : "AI research-gap analysis is unavailable.",
      );
    } finally {
      setGapSuggestionsLoading(false);
    }
  }

  function addAiGapCandidate(suggestion: GapSuggestion) {
    updateCurrent((current) => ({
      ...current,
      gapCandidates: [
        ...current.gapCandidates,
        {
          id: window.crypto.randomUUID(),
          title: suggestion.title,
          description: suggestion.description,
          evidenceRationale: suggestion.evidenceRationale,
          sourceCitationIds: suggestion.sourceCitationIds,
          origin: "ai-suggested",
          status: "candidate",
          createdAt: new Date().toISOString(),
        },
      ],
    }));

    setGapSuggestions((current) =>
      current.filter((item) => item.id !== suggestion.id),
    );
    setGapSuggestionNote(
      "Saved as an AI-suggested candidate. It remains provisional and unreviewed.",
    );
  }

  function addGapCandidate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!gapDraft.title.trim() || !gapDraft.description.trim()) return;

    const candidate = {
      id: window.crypto.randomUUID(),
      title: gapDraft.title.trim(),
      description: gapDraft.description.trim(),
      evidenceRationale: gapDraft.evidenceRationale.trim(),
      sourceCitationIds: gapDraft.sourceCitationIds,
      origin: "researcher-authored" as const,
      status: "candidate" as const,
      createdAt: new Date().toISOString(),
    };

    updateCurrent((current) => ({
      ...current,
      gapCandidates: [...current.gapCandidates, candidate],
    }));
    setGapDraft({
      title: "",
      description: "",
      evidenceRationale: "",
      sourceCitationIds: [],
    });
  }

  function reviewGapCandidate(
    candidateId: string,
    status: ResearchGapStatus,
  ) {
    const note = (gapReviewNotes[candidateId] ?? "").trim();
    if ((status === "reviewed" || status === "rejected") && !note) return;

    const now = new Date().toISOString();
    updateCurrent((current) => ({
      ...current,
      gapCandidates: current.gapCandidates.map((candidate) =>
        candidate.id === candidateId
          ? {
              ...candidate,
              status,
              reviewNotes: note || candidate.reviewNotes,
              reviewedAt: status === "under-review" ? candidate.reviewedAt : now,
            }
          : candidate,
      ),
    }));
    setGapReviewNotes((current) => ({ ...current, [candidateId]: "" }));
  }

  function addMethodology(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!methodDraft.title.trim() || !methodDraft.approach.trim()) return;

    const now = new Date().toISOString();
    const methodology: ResearchMethodologyRecord = {
      id: window.crypto.randomUUID(),
      title: methodDraft.title.trim(),
      approach: methodDraft.approach.trim(),
      variables: methodDraft.variables.trim(),
      controls: methodDraft.controls.trim(),
      procedure: methodDraft.procedure.trim(),
      assumptions: methodDraft.assumptions.trim(),
      limitations: methodDraft.limitations.trim(),
      version: methodDraft.version.trim() || "v1",
      status: "draft",
      createdAt: now,
      updatedAt: now,
    };

    updateCurrent((current) => ({
      ...current,
      methodologies: [...current.methodologies, methodology],
    }));
    setMethodDraft({
      title: "",
      approach: "",
      variables: "",
      controls: "",
      procedure: "",
      assumptions: "",
      limitations: "",
      version: "v1",
    });
  }

  function markMethodologyReviewed(methodologyId: string) {
    const now = new Date().toISOString();
    updateCurrent((current) => ({
      ...current,
      methodologies: current.methodologies.map((methodology) =>
        methodology.id === methodologyId
          ? { ...methodology, status: "reviewed", updatedAt: now }
          : methodology,
      ),
    }));
  }

  function importExperimentRunHistory(link: ResearchExperimentLink) {
    try {
      const existingProject = projects.find((item) => item.id === projectId);
      const existingIds = new Set(
        (existingProject?.evidence ?? [])
          .map((record) => record.payload?.snapshotId)
          .filter((value): value is string => typeof value === "string"),
      );

      const workspaceStored = window.localStorage.getItem(
        `labmind.twin-runs.v1:${link.experimentId}`,
      );
      const workspaceParsed: unknown = workspaceStored
        ? JSON.parse(workspaceStored)
        : [];
      const workspaceSnapshots: ExperimentRunSnapshot[] =
        Array.isArray(workspaceParsed)
          ? workspaceParsed.filter(isExperimentRunSnapshot)
          : [];

      const circuitStored = window.localStorage.getItem(
        `labmind.circuit-history.v1:${link.experimentId}`,
      );
      const circuitParsed: unknown = circuitStored
        ? JSON.parse(circuitStored)
        : [];
      const circuitSnapshots: CircuitWorkspaceSnapshot[] =
        Array.isArray(circuitParsed)
          ? circuitParsed.filter(isCircuitWorkspaceSnapshot)
          : [];

      const workspaceEvidence: ResearchEvidenceRecord[] = workspaceSnapshots
        .filter((snapshot) => !existingIds.has(snapshot.id))
        .map((snapshot) => ({
          id: window.crypto.randomUUID(),
          label: `${link.title} · Run ${snapshot.runNumber}`,
          kind: snapshot.classification === "calculated" ? "calculated" : "estimated",
          sourceDescription:
            `Imported from the LabMind workspace for ${link.title}. ${snapshot.caveat}`,
          createdAt: snapshot.recordedAt,
          reviewed: false,
          validated: false,
          methodVersion: "workspace-calculation-template",
          payload: {
            snapshotId: snapshot.id,
            experimentId: link.experimentId,
            runNumber: snapshot.runNumber,
            parameters: snapshot.parameters,
            outputs: snapshot.outputs,
            classification: snapshot.classification,
          },
        }));

      const circuitEvidence: ResearchEvidenceRecord[] = circuitSnapshots
        .map((snapshot) => ({
          snapshot,
          snapshotId:
            snapshot.id ??
            [
              snapshot.experimentId,
              snapshot.timestamp,
              JSON.stringify(snapshot.inputs),
              JSON.stringify(snapshot.observedOutputs),
              JSON.stringify(snapshot.faults),
            ].join(":"),
        }))
        .filter(({ snapshotId }) => !existingIds.has(snapshotId))
        .map(({ snapshot, snapshotId }, index) => ({
          id: window.crypto.randomUUID(),
          label: `${link.title} · Circuit state ${index + 1}`,
          kind: "simulated" as const,
          sourceDescription: [
            "Imported from the deterministic LabMind digital-circuit simulation.",
            snapshot.eventLabel ?? "Circuit state transition.",
            "Outputs were computed by the software logic model; this is not a physical measurement.",
          ].join(" "),
          createdAt: snapshot.timestamp,
          reviewed: false,
          validated: false,
          methodVersion: "deterministic-circuit-simulation",
          payload: {
            snapshotId,
            experimentId: snapshot.experimentId,
            eventLabel: snapshot.eventLabel,
            inputs: snapshot.inputs,
            expectedOutputs: snapshot.expectedOutputs,
            observedOutputs: snapshot.observedOutputs,
            faults: snapshot.faults,
          },
        }));

      const additions = [...workspaceEvidence, ...circuitEvidence];
      if (additions.length === 0) {
        setExperimentImportMessage(
          workspaceSnapshots.length === 0 && circuitSnapshots.length === 0
            ? "No saved run or circuit-state history exists for this experiment in this browser."
            : "All saved experiment states from this experiment are already in the evidence register.",
        );
        return;
      }

      updateCurrent((current) => ({
        ...current,
        evidence: [...current.evidence, ...additions],
      }));
      setExperimentImportMessage(
        `Imported ${additions.length} evidence record${additions.length === 1 ? "" : "s"}. They remain unreviewed and unvalidated.`,
      );
    } catch {
      setExperimentImportMessage("The saved experiment history could not be imported.");
    }
  }

  function readLocalRunSnapshots(link: ResearchExperimentLink): ResearchExperimentRunInput[] {
    const workspaceStored = window.localStorage.getItem(
      "labmind.twin-runs.v1:" + link.experimentId,
    );
    const workspaceParsed: unknown = workspaceStored ? JSON.parse(workspaceStored) : [];
    const workspaceSnapshots: ExperimentRunSnapshot[] = Array.isArray(workspaceParsed)
      ? workspaceParsed.filter(isExperimentRunSnapshot)
      : [];

    const circuitStored = window.localStorage.getItem(
      "labmind.circuit-history.v1:" + link.experimentId,
    );
    const circuitParsed: unknown = circuitStored ? JSON.parse(circuitStored) : [];
    const circuitSnapshots: CircuitWorkspaceSnapshot[] = Array.isArray(circuitParsed)
      ? circuitParsed.filter(
          (snapshot): snapshot is CircuitWorkspaceSnapshot =>
            isCircuitWorkspaceSnapshot(snapshot) && snapshot.experimentId === link.experimentId,
        )
      : [];

    const workspaceRuns: ResearchExperimentRunInput[] = workspaceSnapshots.map((snapshot) => ({
      sourceWorkspace: "workspace",
      sourceSnapshotId: snapshot.id,
      runNumber: snapshot.runNumber,
      provenanceKind: snapshot.classification,
      methodVersion: "workspace-calculation-template",
      engineVersion: "labmind-workspace-template-v1",
      recordedAt: snapshot.recordedAt,
      snapshot: snapshot as unknown as Record<string, unknown>,
    }));

    const circuitRuns: ResearchExperimentRunInput[] = circuitSnapshots.map((snapshot, index) => ({
      sourceWorkspace: "circuit",
      sourceSnapshotId: snapshot.id,
      runNumber: index + 1,
      provenanceKind: "simulated",
      methodVersion: "deterministic-circuit-simulation",
      engineVersion: "labmind-circuit-logic-v1",
      recordedAt: snapshot.timestamp,
      snapshot: snapshot as unknown as Record<string, unknown>,
    }));

    return [...workspaceRuns, ...circuitRuns].slice(-120);
  }

  async function saveCloudRunHistory(link: ResearchExperimentLink) {
    if (!project) return;
    setSavedRunBusyId(link.id);
    setSavedRunMessage("");

    try {
      const snapshots = readLocalRunSnapshots(link);
      if (snapshots.length === 0) {
        setSavedRunMessage("No valid saved local run or circuit-state snapshots were found for " + link.title + ".");
        return;
      }

      const saved = await saveResearchExperimentRunSnapshots(project.id, link.experimentId, snapshots);
      const records = await loadResearchExperimentRuns(project.id, link.experimentId);
      setSavedRunRecords((current) => ({ ...current, [link.experimentId]: records }));
      setSavedRunMessage(
        link.title + ": " + saved.created + " new immutable record(s) saved; " +
        saved.alreadySaved + " already saved. Revisions are retained separately.",
      );
    } catch (saveError) {
      setSavedRunMessage(
        (saveError instanceof Error ? saveError.message : "Unable to save experiment run history.") +
        " A partial save may have occurred; retry is safe because source snapshot IDs are idempotent.",
      );
    } finally {
      setSavedRunBusyId("");
    }
  }

  async function refreshCloudRunHistory(link: ResearchExperimentLink) {
    if (!project) return;
    setSavedRunBusyId(link.id);
    setSavedRunMessage("");

    try {
      const records = await loadResearchExperimentRuns(project.id, link.experimentId);
      setSavedRunRecords((current) => ({ ...current, [link.experimentId]: records }));
      setSavedRunMessage(
        records.length + " immutable cloud run record(s) loaded for " + link.title + ".",
      );
    } catch (loadError) {
      setSavedRunMessage(
        loadError instanceof Error ? loadError.message : "Unable to load saved experiment runs.",
      );
    } finally {
      setSavedRunBusyId("");
    }
  }

  function getEvidenceRunLabel(runId: string): string {
    const savedRun = Object.values(savedRunRecords)
      .flat()
      .find((run) => run.id === runId);
    return savedRun
      ? savedRun.experimentId + " · Run " + savedRun.runNumber + " · Revision " + savedRun.revisionNumber
      : "Saved run " + runId.slice(0, 8);
  }

  function advanceStage() {
    updateCurrent((current) => advanceResearchProject(current, new Date().toISOString()));
  }

  if (!hydrated) {
    return (
      <main className="min-h-[calc(100vh-4rem)] bg-[#070B12] px-4 py-10 text-white">
        <div className="mx-auto max-w-5xl rounded-2xl border border-slate-800 bg-[#0B111A] p-8 text-center text-sm text-slate-500">
          Loading research record...
        </div>
      </main>
    );
  }

  if (!project) {
    return (
      <main className="min-h-[calc(100vh-4rem)] bg-[#070B12] px-4 py-10 text-white">
        <div className="mx-auto max-w-2xl rounded-3xl border border-slate-800 bg-[#0B111A] p-8 text-center">
          <ShieldAlert className="mx-auto h-8 w-8 text-amber-300" />
          <h1 className="mt-4 text-xl font-semibold">Research record not found</h1>
          <p className="mt-2 text-sm leading-6 text-slate-500">
            This project may have been created in another browser or its local draft may have been cleared.
          </p>
          <Link href="/research" className="mt-5 inline-flex items-center gap-2 rounded-xl border border-cyan-400/20 px-4 py-2.5 text-sm text-cyan-200">
            <ArrowLeft className="h-4 w-4" />
            Back to Research Workspace
          </Link>
        </div>
      </main>
    );
  }

  const currentStageIndex = RESEARCH_STAGES.findIndex((item) => item.id === project.stage);
  const currentStage = RESEARCH_STAGES[currentStageIndex];
  const progress = getResearchProgress(project.stage);
  const isArchived = project.status === "archived";
  const isPaused = project.status === "on-hold";

  function exportResearchRecord(format: "markdown" | "json") {
    if (!project) return;

    const exportedAt = new Date().toISOString();
    const safeName =
      project.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") ||
      "research-project";

    let content: string;
    let mimeType: string;
    let extension: string;

    if (format === "json") {
      content = JSON.stringify(
        {
          format: "LabMind Research Record",
          formatVersion: 1,
          exportedAt,
          storageScope: "browser-local-prototype",
          project,
        },
        null,
        2,
      );
      mimeType = "application/json";
      extension = "json";
    } else {
      const clean = (value: string | undefined) =>
        (value ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ").trim();
      const lines: string[] = [
        `# ${project.title}`,
        "",
        `- Domain: ${project.domain}`,
        `- Mode: ${project.mode}`,
        `- Status: ${project.status}`,
        `- Current stage: ${currentStage.title}`,
        `- Created: ${project.createdAt}`,
        `- Updated: ${project.updatedAt}`,
        `- Exported: ${exportedAt}`,
        "",
        "> Exported from LabMind's browser-local research prototype. This report preserves recorded classifications and review states; it does not certify findings or technical validation.",
        "",
        "## Research objective",
        "",
        project.summary || "No project summary recorded.",
        "",
        "## Research question",
        "",
        project.researchQuestion,
        "",
        "## Working hypothesis",
        "",
        project.hypothesis || "No hypothesis recorded.",
        "",
        "## Literature register",
        "",
      ];

      if (project.citations.length === 0) {
        lines.push("No references recorded.", "");
      } else {
        for (const citation of project.citations) {
          lines.push(
            `### ${citation.title}`,
            "",
            `- Authors: ${citation.authors || "Not recorded"}`,
            `- Year: ${citation.year ?? "Not recorded"}`,
            `- DOI: ${citation.doi || "Not recorded"}`,
            `- Source: ${citation.url || "Not recorded"}`,
            `- Source verification: ${citation.verification}`,
            `- Screening decision: ${citation.screeningStatus}`,
            `- Screening date: ${citation.screenedAt || "Not recorded"}`,
            `- Scope / abstract notes: ${clean(citation.abstract) || "Not recorded"}`,
            `- Methods: ${clean(citation.methodsSummary) || "Not recorded"}`,
            `- Key findings: ${clean(citation.keyFindings) || "Not recorded"}`,
            `- Limitations: ${clean(citation.limitations) || "Not recorded"}`,
            `- Relevance / screening rationale: ${clean(citation.relevanceNotes) || "Not recorded"}`,
            "",
          );
        }
      }

      lines.push("## Candidate research gaps", "");
      if (project.gapCandidates.length === 0) {
        lines.push("No gap candidates recorded.", "");
      } else {
        for (const gap of project.gapCandidates) {
          const linkedTitles = project.citations
            .filter((citation) => gap.sourceCitationIds.includes(citation.id))
            .map((citation) => citation.title);
          lines.push(
            `### ${gap.title}`,
            "",
            `- Origin: ${gap.origin}`,
            `- Status: ${gap.status}`,
            `- Created: ${gap.createdAt}`,
            `- Reviewed: ${gap.reviewedAt || "Not reviewed"}`,
            "",
            gap.description,
            "",
            `Evidence rationale: ${gap.evidenceRationale || "Not recorded"}`,
            `Linked sources: ${linkedTitles.join("; ") || "None"}`,
            `Review notes: ${gap.reviewNotes || "Not recorded"}`,
            "",
          );
        }
      }

      lines.push("## Methodology and experiment design", "");
      if (project.methodologies.length === 0) {
        lines.push("No methodology records.", "");
      } else {
        for (const method of project.methodologies) {
          lines.push(
            `### ${method.title} (${method.version})`,
            "",
            `- Status: ${method.status}`,
            `- Updated: ${method.updatedAt}`,
            "",
            method.approach,
            "",
            `- Variables: ${method.variables || "Not recorded"}`,
            `- Controls: ${method.controls || "Not recorded"}`,
            `- Procedure: ${method.procedure || "Not recorded"}`,
            `- Assumptions: ${method.assumptions || "Not recorded"}`,
            `- Limitations: ${method.limitations || "Not recorded"}`,
            "",
          );
        }
      }

      lines.push("## Linked experiments", "");
      for (const experiment of project.linkedExperiments) {
        lines.push(
          `- **${experiment.title}** — ${experiment.department} / ${experiment.subject}; engine: ${experiment.engineType}; ID: ${experiment.experimentId}; linked: ${experiment.linkedAt}`,
        );
      }
      if (project.linkedExperiments.length === 0) lines.push("No experiments linked.");
      lines.push("");

      lines.push("## Dataset provenance", "");
      if (project.datasets.length === 0) {
        lines.push("No datasets registered.", "");
      } else {
        for (const dataset of project.datasets) {
          lines.push(
            `### ${dataset.name}`,
            "",
            `- Source / collection: ${dataset.source}`,
            `- Collected: ${dataset.collectedAt || "Not recorded"}`,
            `- Imported: ${dataset.importedAt}`,
            `- Checksum: ${dataset.checksum || "Not captured"}`,
            `- License: ${dataset.license || "Not recorded"}`,
            `- Units: ${JSON.stringify(dataset.units ?? {})}`,
            `- Notes: ${dataset.notes || "Not recorded"}`,
            "",
          );
        }
      }

      lines.push("## Evidence and results provenance", "");
      if (project.evidence.length === 0) {
        lines.push("No evidence records.", "");
      } else {
        for (const record of project.evidence) {
          lines.push(
            `### ${record.label}`,
            "",
            `- Origin: ${record.kind}`,
            `- Recorded: ${record.createdAt}`,
            `- Researcher reviewed: ${record.reviewed ? "Yes" : "No"}`,
            `- Review date: ${record.reviewedAt || "Not recorded"}`,
            `- Technical validation: ${record.validated ? "Recorded" : "Not recorded"}`,
            `- Method / model version: ${record.methodVersion || "Not recorded"}`,
            "",
            record.sourceDescription,
            "",
            `Review notes: ${record.reviewNotes || "Not recorded"}`,
            `Validation notes: ${record.validationNotes || "Not recorded"}`,
            `Captured payload: ${record.payload ? JSON.stringify(record.payload) : "None"}`,
            "",
          );
        }
      }

      lines.push(
        "## Research lifecycle",
        "",
        ...RESEARCH_STAGES.map(
          (stage, index) =>
            `- [${index <= currentStageIndex ? "x" : " "}] ${stage.title}`,
        ),
        "",
        "## Interpretation note",
        "",
        "Observed, simulated, calculated, estimated, predicted, and AI-generated records retain distinct origins. Researcher review is not equivalent to technical validation. Candidate gaps are not verified discoveries.",
        "",
      );

      content = lines.join("\n");
      mimeType = "text/markdown;charset=utf-8";
      extension = "md";
    }

    const blob = new Blob([content], { type: mimeType });
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = `${safeName}-research-record.${extension}`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }

  const tabs: Array<{ id: TabId; label: string; count?: number; icon: typeof BookOpen }> = [
    { id: "overview", label: "Overview", icon: Target },
    { id: "literature", label: "Literature", count: project.citations.length, icon: BookOpen },
    { id: "gaps", label: "Gap candidates", count: project.gapCandidates.length, icon: Target },
    { id: "methodology", label: "Methodology", count: project.methodologies.length, icon: FlaskConical },
    { id: "experiments", label: "Experiments", count: project.linkedExperiments.length, icon: CircleDot },
    { id: "datasets", label: "Datasets", count: project.datasets.length, icon: Database },
    { id: "evidence", label: "Evidence", count: project.evidence.length, icon: FileCheck2 },
  ];

  return (
    <main className="min-h-[calc(100vh-4rem)] bg-[#070B12] px-4 py-7 text-white sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <Link href="/research" className="inline-flex items-center gap-2 text-xs text-slate-500 transition hover:text-cyan-200">
          <ArrowLeft className="h-4 w-4" />
          Research Workspace
        </Link>

        <header className="mt-4 rounded-3xl border border-cyan-400/15 bg-gradient-to-br from-[#102331] via-[#0C1520] to-[#0A0E16] p-6 md:p-8">
          <div className="flex flex-col justify-between gap-5 xl:flex-row xl:items-start">
            <div className="max-w-4xl">
              <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono uppercase tracking-[0.2em] text-cyan-300">
                <BookOpen className="h-4 w-4" />
                Research project record
                <span className="rounded-full border border-slate-700 px-2 py-1 text-slate-400">{project.status}</span>
              </div>
              <h1 className="mt-3 text-2xl font-semibold tracking-tight md:text-3xl">{project.title}</h1>
              <p className="mt-2 text-sm text-slate-400">{project.domain} · {project.mode}</p>
              {project.summary && <p className="mt-4 max-w-3xl text-sm leading-7 text-slate-300">{project.summary}</p>}
              <div className="mt-5 flex flex-wrap gap-2">
                <button type="button" onClick={() => exportResearchRecord("markdown")} className="inline-flex items-center gap-2 rounded-xl border border-cyan-300/20 bg-cyan-300/5 px-3 py-2.5 text-xs text-cyan-100 transition hover:bg-cyan-300/10">
                  <Download className="h-4 w-4" />
                  Export report
                </button>
                <button type="button" onClick={() => exportResearchRecord("json")} className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-black/20 px-3 py-2.5 text-xs text-slate-300 transition hover:border-slate-500 hover:text-white">
                  <FileJson2 className="h-4 w-4" />
                  Export JSON
                </button>
              </div>
            </div>

            <div className="min-w-[220px] rounded-2xl border border-white/10 bg-black/20 p-4">
              <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-slate-500">
                <span>Lifecycle progress</span>
                <span className="text-cyan-300">{progress}%</span>
              </div>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-800">
                <div className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-violet-400" style={{ width: progress + "%" }} />
              </div>
              <div className="mt-3 text-sm font-semibold text-white">{currentStage.title}</div>
              <div className="mt-1 text-xs leading-5 text-slate-500">{currentStage.exitCriteria}</div>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-2">
            {RESEARCH_STAGES.map((stage, index) => {
              const complete = index < currentStageIndex;
              const active = index === currentStageIndex;
              return (
                <div key={stage.id} className={"flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[9px] font-mono uppercase tracking-wider " + (active ? "border-cyan-300/30 bg-cyan-300/10 text-cyan-200" : complete ? "border-emerald-400/20 bg-emerald-400/5 text-emerald-300" : "border-slate-800 text-slate-600")}>
                  {complete ? <CheckCircle2 className="h-3 w-3" /> : <CircleDot className="h-3 w-3" />}
                  {stage.title}
                </div>
              );
            })}
          </div>
        </header>

        <ResearchCollaborationManager projectId={projectId} />

        <nav className="mt-5 flex flex-wrap gap-2" aria-label="Research record sections">
          {tabs.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={"inline-flex items-center gap-2 rounded-xl border px-4 py-3 text-xs transition " + (active ? "border-cyan-300/25 bg-cyan-300/10 text-cyan-200" : "border-slate-800 bg-[#0B111A] text-slate-400 hover:border-slate-700 hover:text-white")}
              >
                <Icon className="h-4 w-4" />
                {item.label}
                {item.count !== undefined && <span className="rounded-full bg-black/30 px-2 py-0.5 text-[10px]">{item.count}</span>}
              </button>
            );
          })}
        </nav>

        {tab === "overview" && (
          <section className="mt-5 grid gap-4 xl:grid-cols-[1fr_360px]">
            <div className="space-y-4">
              <Panel title="Research question" icon={Target}>
                <p className="text-sm leading-7 text-slate-200">{project.researchQuestion}</p>
              </Panel>
              <Panel title="Working hypothesis" icon={FlaskConical}>
                <p className="text-sm leading-7 text-slate-300">
                  {project.hypothesis || "No hypothesis recorded yet. A hypothesis should remain a testable proposition, not an asserted result."}
                </p>
              </Panel>
              <Panel title="Research record integrity" icon={ShieldCheck}>
                <div className="grid gap-3 sm:grid-cols-3">
                  <IntegrityStat label="Citations" value={project.citations.length} detail="Verification tracked separately" />
                  <IntegrityStat label="Datasets" value={project.datasets.length} detail="Source and units recorded" />
                  <IntegrityStat label="Evidence" value={project.evidence.length} detail="Origin and review status retained" />
                </div>
                <p className="mt-4 text-xs leading-6 text-slate-500">
                  Predicted and AI-generated content remains separately classified. Adding a record does not make it a verified finding.
                </p>
              </Panel>
            </div>

            <aside className="rounded-3xl border border-slate-800 bg-[#0B111A] p-5">
              <div className="text-[10px] font-mono uppercase tracking-[0.18em] text-cyan-300">Current stage</div>
              <h2 className="mt-2 text-xl font-semibold">{currentStage.title}</h2>
              <p className="mt-2 text-sm leading-6 text-slate-400">{currentStage.description}</p>
              <div className="mt-5 rounded-2xl border border-slate-800 bg-slate-950/40 p-4">
                <div className="text-[9px] font-mono uppercase tracking-wider text-slate-500">Stage exit criteria</div>
                <p className="mt-2 text-sm leading-6 text-slate-200">{currentStage.exitCriteria}</p>
              </div>
              <button
                type="button"
                disabled={isArchived || currentStageIndex >= RESEARCH_STAGES.length - 1}
                onClick={advanceStage}
                className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-cyan-300 px-4 py-3 text-sm font-semibold text-slate-950 transition hover:bg-cyan-200 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Advance to next stage
                <ArrowRight className="h-4 w-4" />
              </button>
              <p className="mt-3 text-[10px] leading-5 text-slate-600">
                Advancing is a manual researcher action. LabMind does not certify that exit criteria have been satisfied.
              </p>
              <div className="mt-5 flex items-center gap-2 border-t border-slate-800 pt-4 text-[10px] text-slate-600">
                <Clock3 className="h-3.5 w-3.5" />
                Last updated {new Date(project.updatedAt).toLocaleString()}
              </div>
              {isPaused && <p className="mt-2 text-xs text-amber-300">This project is currently on hold.</p>}
            </aside>
          </section>
        )}

        {tab === "literature" && (
          <>
            <section className="mt-5 rounded-3xl border border-cyan-400/15 bg-[#0B111A] p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold text-white">Discover literature</h2>
                  <p className="mt-1 text-xs leading-5 text-slate-500">
                    Search Crossref publication metadata by title, author, DOI, or topic.
                  </p>
                </div>
                <span className="rounded-full border border-cyan-400/15 bg-cyan-400/5 px-3 py-1.5 text-[9px] font-mono uppercase tracking-wider text-cyan-200">
                  Crossref metadata
                </span>
              </div>

              <form onSubmit={searchLiterature} className="mt-4 flex flex-col gap-2 sm:flex-row">
                <input
                  value={literatureQuery}
                  onChange={(event) => setLiteratureQuery(event.target.value)}
                  className="field-control min-w-0 flex-1"
                  placeholder="e.g. digital twin predictive maintenance engineering"
                  aria-label="Search literature"
                  minLength={3}
                  maxLength={200}
                />
                <button
                  type="submit"
                  disabled={literatureSearchStatus === "loading"}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-cyan-300 px-5 py-3 text-xs font-semibold text-slate-950 transition hover:bg-cyan-200 disabled:cursor-wait disabled:opacity-50"
                >
                  {literatureSearchStatus === "loading" ? (
                    <LoaderCircle className="h-4 w-4 animate-spin" />
                  ) : (
                    <Search className="h-4 w-4" />
                  )}
                  Search literature
                </button>
              </form>

              {literatureSearchError && (
                <p role="alert" className="mt-3 rounded-xl border border-rose-400/20 bg-rose-400/5 px-3 py-2 text-xs text-rose-200">
                  {literatureSearchError}
                </p>
              )}
              {literatureActionMessage && (
                <p role="status" className="mt-3 rounded-xl border border-cyan-400/15 bg-cyan-400/5 px-3 py-2 text-xs text-cyan-100/80">
                  {literatureActionMessage}
                </p>
              )}

              {literatureResults.length > 0 && (
                <div className="mt-5 grid gap-3 lg:grid-cols-2">
                  {literatureResults.map((result, index) => {
                    const alreadyAdded = project.citations.some(
                      (citation) =>
                        (result.doi && citation.doi?.toLowerCase() === result.doi.toLowerCase()) ||
                        citation.title.trim().toLowerCase() === result.title.trim().toLowerCase(),
                    );
                    return (
                      <article key={result.doi || result.title + "-" + index} className="rounded-2xl border border-slate-800 bg-slate-950/35 p-4">
                        <div className="flex items-start justify-between gap-3">
                          <h3 className="text-sm font-semibold leading-6 text-white">{result.title}</h3>
                          {result.year && (
                            <span className="shrink-0 text-[10px] font-mono text-slate-500">{result.year}</span>
                          )}
                        </div>
                        <p className="mt-2 text-xs leading-5 text-slate-400">
                          {result.authors.slice(0, 5).join(", ") || "Author metadata unavailable"}
                          {result.authors.length > 5 ? " et al." : ""}
                        </p>
                        <p className="mt-1 text-[10px] text-slate-500">
                          {[result.journal, result.publisher, result.type].filter(Boolean).join(" · ")}
                        </p>
                        {result.doi && (
                          <p className="mt-2 break-all text-[10px] text-cyan-300">DOI: {result.doi}</p>
                        )}
                        <div className="mt-4 flex flex-wrap items-center gap-2">
                          {result.sourceUrl && (
                            <a href={result.sourceUrl} target="_blank" rel="noreferrer" className="rounded-lg border border-slate-700 px-3 py-2 text-[10px] text-slate-300 hover:border-cyan-400/30 hover:text-cyan-200">
                              View publisher record
                            </a>
                          )}
                          <button
                            type="button"
                            disabled={alreadyAdded}
                            onClick={() => addDiscoveredCitation(result)}
                            className="rounded-lg bg-cyan-300 px-3 py-2 text-[10px] font-semibold text-slate-950 hover:bg-cyan-200 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            {alreadyAdded ? "Already added" : "Add to project"}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
              {literatureSearchStatus === "idle" && literatureResults.length === 0 && (
                <p className="mt-4 text-xs text-slate-600">
                  Search results are bibliographic metadata, not full text or source verification. Added publications remain unverified until checked.
                </p>
              )}
            </section>

            <section className="mt-5 grid gap-4 xl:grid-cols-[minmax(0,1fr)_390px]">
            <div className="rounded-3xl border border-slate-800 bg-[#0B111A] p-5">
              <SectionHeading title="Literature register" subtitle="Capture references and verify them against the original publication or trusted publisher record." />
              {project.citations.length === 0 ? (
                <EmptyState icon={BookOpen} title="No literature added" text="Add a paper, book, standard, or other source to start the literature register." />
              ) : (
                <div className="mt-5 space-y-3">
                  {project.citations.map((citation) => (
                    <article key={citation.id} className="rounded-2xl border border-slate-800 bg-slate-950/35 p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="text-sm font-semibold text-white">{citation.title}</h3>
                          <p className="mt-1 text-xs text-slate-500">
                            {[citation.authors, citation.year].filter(Boolean).join(" · ") || "Author and year not entered"}
                          </p>
                          {citation.doi && <p className="mt-2 break-all text-xs text-cyan-300">DOI: {citation.doi}</p>}
                          {citation.url && <a href={citation.url} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs text-cyan-300 hover:text-cyan-100"><Link2 className="h-3 w-3" />Open source</a>}
                        </div>
                        <span className={"rounded-full border px-2.5 py-1 text-[9px] font-mono uppercase tracking-wider " + (citation.verification === "researcher-verified" ? "border-emerald-400/20 text-emerald-300" : "border-amber-400/20 text-amber-300")}>
                          {citation.verification}
                        </span>
                      </div>
                      {citation.abstract && <p className="mt-3 text-xs leading-5 text-slate-400">{citation.abstract}</p>}
                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        {[
                          ["Methods", citation.methodsSummary],
                          ["Key findings", citation.keyFindings],
                          ["Limitations", citation.limitations],
                          ["Relevance", citation.relevanceNotes],
                        ].filter(([, value]) => value).map(([label, value]) => (
                          <div key={label} className="rounded-xl border border-slate-800 bg-black/20 p-3">
                            <div className="text-[9px] font-mono uppercase tracking-wider text-slate-500">{label}</div>
                            <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-slate-400">{value}</p>
                          </div>
                        ))}
                      </div>
                      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-800 pt-3">
                        <span className="text-[9px] font-mono uppercase tracking-wider text-slate-500">Screening</span>
                        <span className={"rounded-full border px-2.5 py-1 text-[9px] font-mono uppercase tracking-wider " + (citation.screeningStatus === "include" ? "border-emerald-400/20 text-emerald-300" : citation.screeningStatus === "exclude" ? "border-rose-400/20 text-rose-300" : "border-amber-400/20 text-amber-300")}>
                          {citation.screeningStatus}
                        </span>
                      </div>
                      {citation.verification !== "researcher-verified" && (
                        <button type="button" onClick={() => verifyCitation(citation.id)} className="mt-3 rounded-lg border border-emerald-400/20 px-3 py-2 text-xs text-emerald-300 hover:bg-emerald-400/5">
                          Mark as verified after source check
                        </button>
                      )}
                      <div className="mt-4 rounded-xl border border-slate-800 bg-black/20 p-3">
                        <label className="block">
                          <span className="mb-2 block text-[9px] font-mono uppercase tracking-wider text-slate-500">Screening rationale</span>
                          <textarea rows={2} value={citationScreeningNotes[citation.id] ?? ""} onChange={(event) => setCitationScreeningNotes((current) => ({ ...current, [citation.id]: event.target.value }))} className="field-control resize-y" placeholder="Explain relevance, inclusion or exclusion criteria, and reasons..." />
                        </label>
                        <div className="mt-2 flex flex-wrap gap-2">
                          <button type="button" disabled={!(citationScreeningNotes[citation.id] ?? "").trim()} onClick={() => screenCitation(citation.id, "include")} className="rounded-lg border border-emerald-400/20 px-3 py-2 text-xs text-emerald-300 disabled:opacity-40">Include in review set</button>
                          <button type="button" disabled={!(citationScreeningNotes[citation.id] ?? "").trim()} onClick={() => screenCitation(citation.id, "exclude")} className="rounded-lg border border-rose-400/20 px-3 py-2 text-xs text-rose-300 disabled:opacity-40">Exclude from review set</button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-3xl border border-slate-800 bg-[#0B111A] p-5">
              <SectionHeading title="Add a reference" subtitle="References are unverified until a researcher checks the source." />
              <form onSubmit={addCitation} className="mt-4 space-y-3">
                <Field label="Publication title">
                  <input required value={citationDraft.title} onChange={(event) => setCitationDraft({ ...citationDraft, title: event.target.value })} className="field-control" placeholder="Exact title as published" />
                </Field>
                <Field label="Authors">
                  <input value={citationDraft.authors} onChange={(event) => setCitationDraft({ ...citationDraft, authors: event.target.value })} className="field-control" placeholder="Author list" />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Year">
                    <input type="number" min="1400" max="2200" value={citationDraft.year} onChange={(event) => setCitationDraft({ ...citationDraft, year: event.target.value })} className="field-control" placeholder="2026" />
                  </Field>
                  <Field label="DOI">
                    <input value={citationDraft.doi} onChange={(event) => setCitationDraft({ ...citationDraft, doi: event.target.value })} className="field-control" placeholder="10.xxxx/..." />
                  </Field>
                </div>
                <Field label="Publisher / source URL">
                  <input type="url" value={citationDraft.url} onChange={(event) => setCitationDraft({ ...citationDraft, url: event.target.value })} className="field-control" placeholder="https://..." />
                </Field>
                <details className="rounded-xl border border-slate-800 bg-slate-950/30 p-3">
                  <summary className="cursor-pointer text-xs font-medium text-slate-300">Add literature review notes</summary>
                  <div className="mt-3 space-y-3">
                    <Field label="Abstract / scope">
                      <textarea rows={3} value={citationDraft.abstract} onChange={(event) => setCitationDraft({ ...citationDraft, abstract: event.target.value })} className="field-control resize-y" placeholder="Summarise the source's scope without copying long passages..." />
                    </Field>
                    <Field label="Methods used">
                      <textarea rows={2} value={citationDraft.methodsSummary} onChange={(event) => setCitationDraft({ ...citationDraft, methodsSummary: event.target.value })} className="field-control resize-y" />
                    </Field>
                    <Field label="Key findings">
                      <textarea rows={2} value={citationDraft.keyFindings} onChange={(event) => setCitationDraft({ ...citationDraft, keyFindings: event.target.value })} className="field-control resize-y" />
                    </Field>
                    <Field label="Limitations">
                      <textarea rows={2} value={citationDraft.limitations} onChange={(event) => setCitationDraft({ ...citationDraft, limitations: event.target.value })} className="field-control resize-y" />
                    </Field>
                    <Field label="Relevance to this project">
                      <textarea rows={2} value={citationDraft.relevanceNotes} onChange={(event) => setCitationDraft({ ...citationDraft, relevanceNotes: event.target.value })} className="field-control resize-y" />
                    </Field>
                  </div>
                </details>
                <button type="submit" className="w-full rounded-xl bg-cyan-300 px-4 py-3 text-sm font-semibold text-slate-950 hover:bg-cyan-200">Add unverified reference</button>
              </form>
            </div>
            </section>
          </>
        )}

        {tab === "gaps" && (
          <section className="mt-5 grid gap-4 xl:grid-cols-[minmax(0,1fr)_390px]">
            <div className="rounded-3xl border border-slate-800 bg-[#0B111A] p-5">
              <SectionHeading title="Research-gap candidates" subtitle="Candidate statements are hypotheses about the literature, not verified discoveries. Retain the sources and rationale used to formulate each one." />
              <div className="mt-4 rounded-2xl border border-violet-400/15 bg-violet-400/[0.03] p-4">
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <div>
                    <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-wider text-violet-200">
                      <Sparkles className="h-4 w-4" />
                      AI-assisted gap exploration
                    </div>
                    <p className="mt-1 text-xs leading-5 text-slate-500">
                      Compares only references that are both researcher-verified and included in this project&apos;s literature review.
                      Eligible sources: {eligibleCitationCount}. The analysis uses up to eight most recently screened eligible sources.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={generateGapSuggestions}
                    disabled={gapSuggestionsLoading || eligibleCitationCount < 2}
                    className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-violet-300/20 bg-violet-300/10 px-4 py-2.5 text-xs text-violet-100 transition hover:bg-violet-300/15 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {gapSuggestionsLoading ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                    {gapSuggestionsLoading ? "Analyzing supplied sources" : "Suggest candidates"}
                  </button>
                </div>
                <p className="mt-3 text-[10px] leading-5 text-slate-600">
                  AI suggestions are provisional hypotheses, not verified discoveries. The model cannot add publications or invent source IDs; you must choose which candidates to save and review.
                </p>
                {gapSuggestionError && (
                  <p role="alert" className="mt-3 rounded-xl border border-rose-400/20 bg-rose-400/5 px-3 py-2 text-xs text-rose-200">
                    {gapSuggestionError}
                  </p>
                )}
                {gapSuggestionNote && (
                  <p role="status" className="mt-3 rounded-xl border border-cyan-400/15 bg-cyan-400/5 px-3 py-2 text-xs text-cyan-100/80">
                    {gapSuggestionNote}
                  </p>
                )}
                {gapSuggestions.length > 0 && (
                  <div className="mt-4 space-y-3">
                    {gapSuggestions.map((suggestion) => {
                      const sourceTitles = project.citations.filter((citation) =>
                        suggestion.sourceCitationIds.includes(citation.id),
                      );
                      return (
                        <article key={suggestion.id} className="rounded-xl border border-violet-400/15 bg-[#080E17] p-4">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="text-[9px] font-mono uppercase tracking-wider text-violet-300">AI-suggested · provisional</div>
                              <h3 className="mt-2 text-sm font-semibold text-white">{suggestion.title}</h3>
                            </div>
                            <button
                              type="button"
                              onClick={() => addAiGapCandidate(suggestion)}
                              className="rounded-lg bg-violet-300 px-3 py-2 text-[10px] font-semibold text-slate-950 transition hover:bg-violet-200"
                            >
                              Save as candidate
                            </button>
                          </div>
                          <p className="mt-2 text-xs leading-6 text-slate-300">{suggestion.description}</p>
                          <div className="mt-3 rounded-lg border border-slate-800 bg-black/20 p-3">
                            <div className="text-[9px] font-mono uppercase tracking-wider text-slate-500">Evidence rationale</div>
                            <p className="mt-1 text-xs leading-5 text-slate-400">{suggestion.evidenceRationale}</p>
                          </div>
                          <div className="mt-3 text-[9px] font-mono uppercase tracking-wider text-slate-500">Supplied sources used · {sourceTitles.length}</div>
                          <ul className="mt-2 space-y-1">
                            {sourceTitles.map((citation) => (
                              <li key={citation.id} className="flex flex-wrap items-center gap-2 text-[10px] text-slate-400">
                                <BookOpen className="h-3 w-3 text-cyan-300" />
                                {citation.title}
                                <span className="text-emerald-300">verified · included</span>
                              </li>
                            ))}
                          </ul>
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
              {project.gapCandidates.length === 0 ? (
                <EmptyState icon={Target} title="No gap candidates yet" text="Review the literature first, then record a specific and testable candidate gap with supporting rationale." />
              ) : (
                <div className="mt-5 space-y-3">
                  {project.gapCandidates.map((candidate) => {
                    const linkedSources = project.citations.filter((citation) =>
                      candidate.sourceCitationIds.includes(citation.id),
                    );
                    return (
                      <article key={candidate.id} className="rounded-2xl border border-slate-800 bg-slate-950/35 p-4">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0">
                            <h3 className="text-sm font-semibold text-white">{candidate.title}</h3>
                            <p className="mt-2 text-sm leading-6 text-slate-300">{candidate.description}</p>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded-full border border-violet-400/15 px-2 py-1 text-[8px] font-mono uppercase tracking-wider text-violet-200">
                              {candidate.origin === "ai-suggested" ? "AI-suggested" : "Researcher-authored"}
                            </span>
                            <span className={"rounded-full border px-2.5 py-1 text-[9px] font-mono uppercase tracking-wider " + (candidate.status === "reviewed" ? "border-emerald-400/20 text-emerald-300" : candidate.status === "rejected" ? "border-rose-400/20 text-rose-300" : "border-amber-400/20 text-amber-300")}>
                              {candidate.status}
                            </span>
                          </div>
                        </div>
                        {candidate.evidenceRationale && (
                          <div className="mt-3 rounded-xl border border-slate-800 bg-black/20 p-3">
                            <div className="text-[9px] font-mono uppercase tracking-wider text-slate-500">Evidence rationale</div>
                            <p className="mt-1 text-xs leading-5 text-slate-400">{candidate.evidenceRationale}</p>
                          </div>
                        )}
                        <div className="mt-3">
                          <div className="text-[9px] font-mono uppercase tracking-wider text-slate-500">Linked literature · {linkedSources.length}</div>
                          {linkedSources.length > 0 ? (
                            <ul className="mt-2 space-y-1">
                              {linkedSources.map((citation) => (
                                <li key={citation.id} className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                                  <BookOpen className="h-3 w-3 text-cyan-300" />
                                  {citation.title}
                                  <span className={citation.verification === "researcher-verified" ? "text-emerald-300" : "text-amber-300"}>
                                    {citation.verification}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="mt-1 text-xs text-amber-300">No citations linked to this candidate.</p>
                          )}
                        </div>
                        {candidate.reviewNotes && <p className="mt-3 text-xs leading-5 text-emerald-200/70">Review note: {candidate.reviewNotes}</p>}
                        {candidate.status !== "reviewed" && candidate.status !== "rejected" && (
                          <div className="mt-4 border-t border-slate-800 pt-3">
                            <label className="block">
                              <span className="mb-2 block text-[9px] font-mono uppercase tracking-wider text-slate-500">Researcher review notes</span>
                              <textarea rows={2} value={gapReviewNotes[candidate.id] ?? ""} onChange={(event) => setGapReviewNotes((current) => ({ ...current, [candidate.id]: event.target.value }))} className="field-control resize-y" placeholder="Compare sources, note contradictions, scope, and limitations..." />
                            </label>
                            <div className="mt-2 flex flex-wrap gap-2">
                              {candidate.status === "candidate" && (
                                <button type="button" onClick={() => reviewGapCandidate(candidate.id, "under-review")} className="rounded-lg border border-cyan-400/20 px-3 py-2 text-xs text-cyan-200">Start review</button>
                              )}
                              <button type="button" disabled={!(gapReviewNotes[candidate.id] ?? "").trim()} onClick={() => reviewGapCandidate(candidate.id, "reviewed")} className="rounded-lg border border-emerald-400/20 px-3 py-2 text-xs text-emerald-300 disabled:opacity-40">Record review</button>
                              <button type="button" disabled={!(gapReviewNotes[candidate.id] ?? "").trim()} onClick={() => reviewGapCandidate(candidate.id, "rejected")} className="rounded-lg border border-rose-400/20 px-3 py-2 text-xs text-rose-300 disabled:opacity-40">Reject candidate</button>
                            </div>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="rounded-3xl border border-slate-800 bg-[#0B111A] p-5">
              <SectionHeading title="Record a gap candidate" subtitle="Write the gap in your own words. Link the references that informed it." />
              <form onSubmit={addGapCandidate} className="mt-4 space-y-3">
                <Field label="Candidate title">
                  <input required value={gapDraft.title} onChange={(event) => setGapDraft({ ...gapDraft, title: event.target.value })} className="field-control" placeholder="A concise gap statement" />
                </Field>
                <Field label="Proposed research gap">
                  <textarea required rows={4} value={gapDraft.description} onChange={(event) => setGapDraft({ ...gapDraft, description: event.target.value })} className="field-control resize-y" placeholder="What appears underexplored, unresolved, or insufficiently tested?" />
                </Field>
                <Field label="Evidence rationale">
                  <textarea rows={3} value={gapDraft.evidenceRationale} onChange={(event) => setGapDraft({ ...gapDraft, evidenceRationale: event.target.value })} className="field-control resize-y" placeholder="What did the reviewed sources show? Note disagreements and limitations." />
                </Field>
                <div>
                  <div className="mb-2 text-[9px] font-mono uppercase tracking-wider text-slate-500">Related sources</div>
                  {project.citations.length === 0 ? (
                    <p className="rounded-xl border border-amber-400/15 bg-amber-400/5 p-3 text-xs text-amber-200/80">Add references in Literature before linking evidence to a gap candidate.</p>
                  ) : (
                    <div className="max-h-56 space-y-2 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950/40 p-3">
                      {project.citations.map((citation) => (
                        <label key={citation.id} className="flex cursor-pointer items-start gap-2 text-xs text-slate-300">
                          <input
                            type="checkbox"
                            checked={gapDraft.sourceCitationIds.includes(citation.id)}
                            onChange={(event) => setGapDraft((current) => ({
                              ...current,
                              sourceCitationIds: event.target.checked
                                ? [...current.sourceCitationIds, citation.id]
                                : current.sourceCitationIds.filter((id) => id !== citation.id),
                            }))}
                            className="mt-0.5 accent-cyan-300"
                          />
                          <span>{citation.title}<span className="mt-0.5 block text-[9px] text-slate-500">{citation.verification}</span></span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
                <button type="submit" className="w-full rounded-xl bg-cyan-300 px-4 py-3 text-sm font-semibold text-slate-950 hover:bg-cyan-200">Save candidate gap</button>
              </form>
              <p className="mt-3 text-[10px] leading-5 text-slate-600">A candidate is not an established research gap until the researcher evaluates adequate literature coverage and competing explanations.</p>
            </div>
          </section>
        )}

        {tab === "methodology" && (
          <section className="mt-5 grid gap-4 xl:grid-cols-[minmax(0,1fr)_390px]">
            <div className="rounded-3xl border border-slate-800 bg-[#0B111A] p-5">
              <SectionHeading title="Methodology and experiment design" subtitle="Keep the approach, variables, controls, procedure, assumptions, and limitations in a versioned project record." />
              {project.methodologies.length === 0 ? (
                <EmptyState icon={FlaskConical} title="No methodology records" text="Document the research approach and experiment design once the research question is defined." />
              ) : (
                <div className="mt-5 space-y-3">
                  {project.methodologies.map((methodology) => (
                    <article key={methodology.id} className="rounded-2xl border border-slate-800 bg-slate-950/35 p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <h3 className="text-sm font-semibold text-white">{methodology.title}</h3>
                          <p className="mt-1 text-[10px] font-mono text-slate-500">{methodology.version} · {new Date(methodology.updatedAt).toLocaleString()}</p>
                        </div>
                        <span className={"rounded-full border px-2.5 py-1 text-[9px] font-mono uppercase tracking-wider " + (methodology.status === "reviewed" ? "border-emerald-400/20 text-emerald-300" : "border-amber-400/20 text-amber-300")}>{methodology.status}</span>
                      </div>
                      <p className="mt-3 text-sm leading-6 text-slate-300">{methodology.approach}</p>
                      <div className="mt-4 grid gap-3 sm:grid-cols-2">
                        {[
                          ["Variables", methodology.variables],
                          ["Controls", methodology.controls],
                          ["Procedure", methodology.procedure],
                          ["Assumptions", methodology.assumptions],
                          ["Limitations", methodology.limitations],
                        ].filter(([, value]) => value).map(([label, value]) => (
                          <div key={label} className="rounded-xl border border-slate-800 bg-black/20 p-3">
                            <div className="text-[9px] font-mono uppercase tracking-wider text-slate-500">{label}</div>
                            <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-slate-400">{value}</p>
                          </div>
                        ))}
                      </div>
                      {methodology.status === "draft" && (
                        <button type="button" onClick={() => markMethodologyReviewed(methodology.id)} className="mt-4 rounded-lg border border-emerald-400/20 px-3 py-2 text-xs text-emerald-300">Mark methodology reviewed</button>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-3xl border border-slate-800 bg-[#0B111A] p-5">
              <SectionHeading title="Add methodology version" subtitle="Record the planned method and its reproducibility constraints." />
              <form onSubmit={addMethodology} className="mt-4 space-y-3">
                <Field label="Methodology title">
                  <input required value={methodDraft.title} onChange={(event) => setMethodDraft({ ...methodDraft, title: event.target.value })} className="field-control" placeholder="e.g. Controlled comparative study" />
                </Field>
                <Field label="Approach">
                  <textarea required rows={3} value={methodDraft.approach} onChange={(event) => setMethodDraft({ ...methodDraft, approach: event.target.value })} className="field-control resize-y" placeholder="Describe the research design and why it fits the question." />
                </Field>
                <Field label="Variables">
                  <textarea rows={2} value={methodDraft.variables} onChange={(event) => setMethodDraft({ ...methodDraft, variables: event.target.value })} className="field-control resize-y" placeholder="Independent, dependent, and measured variables..." />
                </Field>
                <Field label="Controls">
                  <textarea rows={2} value={methodDraft.controls} onChange={(event) => setMethodDraft({ ...methodDraft, controls: event.target.value })} className="field-control resize-y" placeholder="Control groups, calibration, confounders..." />
                </Field>
                <Field label="Procedure">
                  <textarea rows={3} value={methodDraft.procedure} onChange={(event) => setMethodDraft({ ...methodDraft, procedure: event.target.value })} className="field-control resize-y" placeholder="Step-by-step reproducible procedure..." />
                </Field>
                <Field label="Assumptions">
                  <textarea rows={2} value={methodDraft.assumptions} onChange={(event) => setMethodDraft({ ...methodDraft, assumptions: event.target.value })} className="field-control resize-y" />
                </Field>
                <Field label="Limitations">
                  <textarea rows={2} value={methodDraft.limitations} onChange={(event) => setMethodDraft({ ...methodDraft, limitations: event.target.value })} className="field-control resize-y" />
                </Field>
                <Field label="Version">
                  <input value={methodDraft.version} onChange={(event) => setMethodDraft({ ...methodDraft, version: event.target.value })} className="field-control" placeholder="v1" />
                </Field>
                <button type="submit" className="w-full rounded-xl bg-cyan-300 px-4 py-3 text-sm font-semibold text-slate-950 hover:bg-cyan-200">Save methodology draft</button>
              </form>
            </div>
          </section>
        )}

        {tab === "experiments" && (
          <section className="mt-5 rounded-3xl border border-slate-800 bg-[#0B111A] p-5">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
              <SectionHeading title="Linked laboratory experiments" subtitle="Connect research questions and methodology to the actual experiment workspaces used by the project." />
              <span className="rounded-full border border-cyan-400/15 bg-cyan-400/5 px-3 py-2 text-[9px] font-mono uppercase tracking-wider text-cyan-200">
                {project.linkedExperiments.length} linked
              </span>
            </div>
            {project.linkedExperiments.length === 0 ? (
              <EmptyState icon={FlaskConical} title="No experiments linked" text="Open an experiment from the Smart Lab and use its Research connection panel to attach it to this project." />
            ) : (
              <div className="mt-5 grid gap-3 lg:grid-cols-2">
                {project.linkedExperiments.map((experiment) => (
                  <article key={experiment.id} className="rounded-2xl border border-slate-800 bg-slate-950/35 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-semibold text-white">{experiment.title}</h3>
                        <p className="mt-1 text-xs text-slate-500">{experiment.department} · {experiment.subject}</p>
                      </div>
                      <span className="rounded-full border border-violet-400/20 px-2.5 py-1 text-[9px] font-mono uppercase tracking-wider text-violet-200">
                        {experiment.engineType}
                      </span>
                    </div>
                    <p className="mt-3 text-[10px] text-slate-600">Linked {new Date(experiment.linkedAt).toLocaleString()}</p>
                    <div className="mt-4 flex flex-wrap gap-2">
                      <Link href={"/smart-lab/" + encodeURIComponent(experiment.experimentId)} className="inline-flex items-center gap-2 rounded-lg bg-cyan-300 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-200">
                        Open experiment
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                      <button type="button" onClick={() => importExperimentRunHistory(experiment)} className="rounded-lg border border-violet-400/20 px-3 py-2 text-xs text-violet-200 hover:bg-violet-400/5">
                        Import to evidence
                      </button>
                      <button
                        type="button"
                        disabled={savedRunBusyId === experiment.id}
                        onClick={() => void saveCloudRunHistory(experiment)}
                        className="inline-flex items-center gap-2 rounded-lg border border-cyan-400/20 px-3 py-2 text-xs text-cyan-200 hover:bg-cyan-400/5 disabled:opacity-40"
                      >
                        {savedRunBusyId === experiment.id ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <CloudUpload className="h-3.5 w-3.5" />}
                        Save versioned runs
                      </button>
                      <button
                        type="button"
                        disabled={savedRunBusyId === experiment.id}
                        onClick={() => void refreshCloudRunHistory(experiment)}
                        className="inline-flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300 hover:border-slate-500 disabled:opacity-40"
                      >
                        <CloudDownload className="h-3.5 w-3.5" />
                        View saved runs
                      </button>
                      <button type="button" onClick={() => updateCurrent((current) => ({
                        ...current,
                        linkedExperiments: current.linkedExperiments.filter((item) => item.id !== experiment.id),
                      }))} className="rounded-lg border border-rose-400/20 px-3 py-2 text-xs text-rose-300 hover:bg-rose-400/5">
                        Unlink
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
            {experimentImportMessage && (
              <p role="status" className="mt-4 rounded-xl border border-cyan-400/15 bg-cyan-400/5 px-3 py-2 text-xs text-cyan-100/80">
                {experimentImportMessage}
              </p>
            )}
            {savedRunMessage && (
              <p role="status" className="mt-3 rounded-xl border border-cyan-400/15 bg-cyan-400/5 px-3 py-2 text-xs text-cyan-100/80">
                {savedRunMessage}
              </p>
            )}
            {project.linkedExperiments.some((experiment) => savedRunRecords[experiment.experimentId]?.length) && (
              <div className="mt-4 space-y-3 border-t border-slate-800 pt-4">
                <div className="text-[9px] font-mono uppercase tracking-wider text-slate-500">Immutable project run ledger</div>
                {project.linkedExperiments.map((experiment) => {
                  const records = savedRunRecords[experiment.experimentId] ?? [];
                  if (records.length === 0) return null;
                  return (
                    <div key={experiment.id} className="rounded-xl border border-slate-800 bg-slate-950/35 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-medium text-white">{experiment.title}</span>
                        <span className="text-[9px] font-mono text-emerald-300">{records.length} saved record(s)</span>
                      </div>
                      <div className="mt-3 space-y-2">
                        {records.map((record) => (
                          <details key={record.id} className="rounded-lg border border-slate-800 bg-black/20 p-3">
                            <summary className="cursor-pointer text-[10px] text-slate-300">
                              Run {record.runNumber} · revision {record.revisionNumber} · {record.sourceWorkspace} · {record.provenanceKind} · {new Date(record.recordedAt).toLocaleString()}
                            </summary>
                            <div className="mt-2 break-all text-[9px] text-slate-600">SHA-256: {record.snapshotSha256}</div>
                            <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap break-words text-[10px] leading-5 text-slate-400">
                              {JSON.stringify(record.snapshot, null, 2)}
                            </pre>
                          </details>
                        ))}
                      </div>
                      <ResearchRunComparison records={records} />
                    </div>
                  );
                })}
              </div>
            )}
            <p className="mt-5 border-t border-slate-800 pt-4 text-[10px] leading-5 text-slate-600">
              Import copies saved inputs and outputs into the project evidence register. Imported runs are not measurements, remain unreviewed, and retain their calculated or estimated classification.
            </p>
          </section>
        )}

        {tab === "datasets" && (
          <section className="mt-5 grid gap-4 xl:grid-cols-[minmax(0,1fr)_390px]">
            <div className="rounded-3xl border border-slate-800 bg-[#0B111A] p-5">
              <SectionHeading title="Dataset register" subtitle="Track where data came from, when it was collected, and which units or license apply." />
              <div className="mt-3 flex items-start gap-2 rounded-xl border border-cyan-400/15 bg-cyan-400/5 p-3 text-xs leading-5 text-cyan-100/80">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                Binary files can be uploaded explicitly to a private project bucket. Only authenticated project collaborators can download attached files; uploads require project edit access.
              </div>
              {project.datasets.length === 0 ? (
                <EmptyState icon={Database} title="No datasets registered" text="Add the provenance details for a dataset used by this research project." />
              ) : (
                <div className="mt-5 space-y-3">
                  {project.datasets.map((dataset) => (
                    <article key={dataset.id} className="rounded-2xl border border-slate-800 bg-slate-950/35 p-4">
                      <h3 className="text-sm font-semibold text-white">{dataset.name}</h3>
                      <p className="mt-2 text-xs leading-5 text-slate-400">{dataset.source}</p>
                      <div className="mt-3 grid gap-2 text-[10px] text-slate-500 sm:grid-cols-2">
                        <span>Collected: {dataset.collectedAt || "Not recorded"}</span>
                        <span>Imported: {new Date(dataset.importedAt).toLocaleString()}</span>
                        <span>License: {dataset.license || "Not recorded"}</span>
                        <span>Checksum: {dataset.checksum || "Not captured"}</span>
                      </div>
                      {dataset.units && Object.keys(dataset.units).length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          {Object.entries(dataset.units).map(([key, value]) => <span key={key} className="rounded-full border border-slate-700 px-2 py-1 text-[9px] text-slate-400">{key}: {value}</span>)}
                        </div>
                      )}
                      {dataset.notes && <p className="mt-3 text-xs leading-5 text-slate-500">{dataset.notes}</p>}
                      <div className="mt-4 flex flex-col gap-2 border-t border-slate-800 pt-3 sm:flex-row sm:items-center sm:justify-between">
                        {dataset.storageAttached ? (
                          <>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-wider text-emerald-300">
                                <ShieldCheck className="h-3.5 w-3.5" />
                                Private file attached
                              </div>
                              <p className="mt-1 break-all text-[10px] text-slate-400">
                                {dataset.storageFileName || "Stored dataset"} · {dataset.sizeBytes ? (dataset.sizeBytes / (1024 * 1024)).toFixed(2) + " MiB" : "Size not recorded"}
                              </p>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                disabled={datasetAssetBusyId === dataset.id}
                                onClick={() => void downloadDatasetAsset(dataset)}
                                className="inline-flex items-center justify-center gap-2 rounded-lg border border-cyan-400/20 px-3 py-2 text-xs text-cyan-200 hover:bg-cyan-400/5 disabled:opacity-40"
                              >
                                {datasetAssetBusyId === dataset.id ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <CloudDownload className="h-3.5 w-3.5" />}
                                Download current file
                              </button>
                              <label className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-violet-400/20 px-3 py-2 text-xs text-violet-200 hover:bg-violet-400/5">
                                {datasetAssetBusyId === dataset.id ? "Saving…" : "Upload new version"}
                                <input
                                  type="file"
                                  accept=".csv,.tsv,.json,.txt,.pdf,.png,.jpg,.jpeg,.webp,.xls,.xlsx,.zip,.mat,.parquet"
                                  className="sr-only"
                                  disabled={datasetAssetBusyId === dataset.id}
                                  onChange={(event) => {
                                    const file = event.currentTarget.files?.[0];
                                    event.currentTarget.value = "";
                                    if (file) void uploadDatasetAsset(dataset, file);
                                  }}
                                />
                              </label>
                            </div>
                          </>
                        ) : (
                          <label className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-cyan-400/20 px-3 py-2 text-xs text-cyan-200 hover:bg-cyan-400/5">
                            {datasetAssetBusyId === dataset.id ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <CloudUpload className="h-3.5 w-3.5" />}
                            {datasetAssetBusyId === dataset.id ? "Uploading…" : "Attach private file"}
                            <input
                              type="file"
                              accept=".csv,.tsv,.json,.txt,.pdf,.png,.jpg,.jpeg,.webp,.xls,.xlsx,.zip,.mat,.parquet"
                              className="sr-only"
                              disabled={datasetAssetBusyId === dataset.id}
                              onChange={(event) => {
                                const file = event.currentTarget.files?.[0];
                                event.currentTarget.value = "";
                                if (file) void uploadDatasetAsset(dataset, file);
                              }}
                            />
                          </label>
                        )}
                      </div>
                      {dataset.storageAttached && (
                        <ResearchDatasetVersionHistory projectId={project.id} datasetId={dataset.id} />
                      )}
                    </article>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-3xl border border-slate-800 bg-[#0B111A] p-5">
              <SectionHeading title="Register dataset" subtitle="Add the source record before using the data in analysis." />
              <form onSubmit={addDataset} className="mt-4 space-y-3">
                <Field label="Dataset name">
                  <input required value={datasetDraft.name} onChange={(event) => setDatasetDraft({ ...datasetDraft, name: event.target.value })} className="field-control" placeholder="Dataset / measurement set name" />
                </Field>
                <Field label="Source and collection method">
                  <textarea required rows={3} value={datasetDraft.source} onChange={(event) => setDatasetDraft({ ...datasetDraft, source: event.target.value })} className="field-control resize-y" placeholder="Who or what produced it? How was it obtained?" />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Collected on">
                    <input type="date" value={datasetDraft.collectedAt} onChange={(event) => setDatasetDraft({ ...datasetDraft, collectedAt: event.target.value })} className="field-control" />
                  </Field>
                  <Field label="License">
                    <input value={datasetDraft.license} onChange={(event) => setDatasetDraft({ ...datasetDraft, license: event.target.value })} className="field-control" placeholder="e.g. CC BY 4.0" />
                  </Field>
                </div>
                <Field label="Units (key: unit; separated by semicolons)">
                  <input value={datasetDraft.units} onChange={(event) => setDatasetDraft({ ...datasetDraft, units: event.target.value })} className="field-control" placeholder="temperature: °C; voltage: V" />
                </Field>
                <Field label="Provenance notes">
                  <textarea rows={2} value={datasetDraft.notes} onChange={(event) => setDatasetDraft({ ...datasetDraft, notes: event.target.value })} className="field-control resize-y" placeholder="Sampling details, limitations, preprocessing..." />
                </Field>
                <button type="submit" className="w-full rounded-xl bg-cyan-300 px-4 py-3 text-sm font-semibold text-slate-950 hover:bg-cyan-200">Save dataset metadata</button>
              </form>
            </div>
            {datasetAssetMessage && (
              <p role="status" className="xl:col-span-2 rounded-xl border border-cyan-400/15 bg-cyan-400/5 px-3 py-2 text-xs text-cyan-100/80">
                {datasetAssetMessage}
              </p>
            )}
          </section>
        )}

        {tab === "evidence" && (
          <section className="mt-5 grid gap-4 xl:grid-cols-[minmax(0,1fr)_390px]">
            <div className="rounded-3xl border border-slate-800 bg-[#0B111A] p-5">
              <SectionHeading title="Evidence register" subtitle="Keep measured observations separate from simulations, calculations, predictions, and AI output." />
              {project.evidence.length === 0 ? (
                <EmptyState icon={FileText} title="No evidence recorded" text="Add an evidence item with its origin and source description." />
              ) : (
                <div className="mt-5 space-y-3">
                  {project.evidence.map((record) => (
                    <article key={record.id} className="rounded-2xl border border-slate-800 bg-slate-950/35 p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <h3 className="text-sm font-semibold text-white">{record.label}</h3>
                          <p className="mt-1 text-xs leading-5 text-slate-400">{record.sourceDescription}</p>
                        </div>
                        <div className="flex flex-col items-end gap-1">
                          <span className="rounded-full border border-violet-400/20 bg-violet-400/5 px-2.5 py-1 text-[9px] font-mono uppercase tracking-wider text-violet-200">{getEvidenceTrustLabel(record.kind)}</span>
                          <span className={"text-[9px] font-mono uppercase tracking-wider " + (record.reviewed ? "text-emerald-300" : "text-amber-300")}>{record.reviewed ? "Researcher reviewed" : "Not reviewed"}</span>
                          <span className="text-[9px] font-mono uppercase tracking-wider text-slate-500">{record.validated ? "Validation recorded" : "Not technically validated"}</span>
                        </div>
                      </div>
                      <div className="mt-3 flex flex-wrap gap-3 text-[10px] text-slate-600">
                        <span>Recorded {new Date(record.createdAt).toLocaleString()}</span>
                        {record.methodVersion && <span>Method: {record.methodVersion}</span>}
                        {record.experimentRunId && <span>Linked run: {getEvidenceRunLabel(record.experimentRunId)}</span>}
                      </div>
                      {typeof record.payload?.snapshotId === "string" && (
                        <details className="mt-3 rounded-xl border border-slate-800 bg-black/20 p-3">
                          <summary className="cursor-pointer text-[10px] font-mono uppercase tracking-wider text-cyan-300">
                            View captured run inputs and outputs
                          </summary>
                          <pre className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap break-words text-[10px] leading-5 text-slate-400">
                            {JSON.stringify({
                              runNumber: record.payload.runNumber,
                              experimentId: record.payload.experimentId,
                              parameters: record.payload.parameters,
                              outputs: record.payload.outputs,
                            }, null, 2)}
                          </pre>
                        </details>
                      )}
                      {record.reviewNotes && <p className="mt-3 text-xs leading-5 text-emerald-200/70">Researcher review note: {record.reviewNotes}</p>}
                      {record.reviewedAt && <p className="mt-1 text-[10px] text-slate-600">Reviewed {new Date(record.reviewedAt).toLocaleString()}</p>}
                      {!record.reviewed && (
                        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                          <input value={reviewNotes[record.id] ?? ""} onChange={(event) => setReviewNotes((current) => ({ ...current, [record.id]: event.target.value }))} className="field-control" placeholder="Describe the review performed" />
                          <button type="button" disabled={!(reviewNotes[record.id] ?? "").trim()} onClick={() => recordEvidenceReview(record.id)} className="shrink-0 rounded-lg border border-emerald-400/20 px-3 py-2 text-xs text-emerald-300 disabled:opacity-40">Record review</button>
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-3xl border border-slate-800 bg-[#0B111A] p-5">
              <SectionHeading title="Add evidence item" subtitle="The origin category is retained permanently in this record." />
              <form onSubmit={addEvidence} className="mt-4 space-y-3">
                <Field label="Evidence label">
                  <input required value={evidenceDraft.label} onChange={(event) => setEvidenceDraft({ ...evidenceDraft, label: event.target.value })} className="field-control" placeholder="Name this observation or output" />
                </Field>
                <Field label="Evidence origin">
                  <select value={evidenceDraft.kind} onChange={(event) => setEvidenceDraft({ ...evidenceDraft, kind: event.target.value as ResearchEvidenceKind })} className="field-control">
                    {EVIDENCE_KINDS.map((kind) => <option key={kind} value={kind}>{getEvidenceTrustLabel(kind)}</option>)}
                  </select>
                </Field>
                <Field label="Source / method / context">
                  <textarea required rows={4} value={evidenceDraft.sourceDescription} onChange={(event) => setEvidenceDraft({ ...evidenceDraft, sourceDescription: event.target.value })} className="field-control resize-y" placeholder="Where did this come from? Include instrument, dataset, model, assumptions, or AI tool." />
                </Field>
                <Field label="Method / model version (optional)">
                  <input value={evidenceDraft.methodVersion} onChange={(event) => setEvidenceDraft({ ...evidenceDraft, methodVersion: event.target.value })} className="field-control" placeholder="e.g. solver v1.2, protocol rev. 3" />
                </Field>
                <Field label="Link an immutable saved run (optional)">
                  <select
                    value={evidenceDraft.experimentRunId}
                    onChange={(event) => setEvidenceDraft({ ...evidenceDraft, experimentRunId: event.target.value })}
                    className="field-control"
                  >
                    <option value="">No saved run link</option>
                    {Object.values(savedRunRecords).flat().map((run) => (
                      <option key={run.id} value={run.id}>
                        {run.experimentId} · run {run.runNumber} · rev {run.revisionNumber} · {run.provenanceKind}
                      </option>
                    ))}
                  </select>
                </Field>
                <p className="text-[9px] leading-4 text-slate-600">
                  Load saved runs in the Experiments tab first. A selected run is linked by a project-scoped database foreign key when the project is backed up.
                </p>
                <button type="submit" className="w-full rounded-xl bg-cyan-300 px-4 py-3 text-sm font-semibold text-slate-950 hover:bg-cyan-200">Add unreviewed evidence</button>
              </form>
              <div className="mt-4 rounded-xl border border-amber-400/15 bg-amber-400/5 p-3 text-xs leading-5 text-amber-100/80">
                AI-generated and predicted items remain labelled as such. Recording or reviewing them does not convert them into measured observations.
              </div>
            </div>
          </section>
        )}

        {storageWarning && <p className="mt-5 rounded-xl border border-amber-400/20 bg-amber-400/5 px-4 py-3 text-xs text-amber-200">{storageWarning}</p>}
        <div className="mt-6 flex items-center justify-between border-t border-slate-800 pt-4 text-[10px] text-slate-600">
          <span>Local research prototype · this browser only</span>
          <span>Project ID: {project.id.slice(0, 8)}</span>
        </div>
      </div>
    </main>
  );
}


function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-2 block text-[9px] font-mono uppercase tracking-[0.18em] text-slate-500">{label}</span>
      {children}
    </label>
  );
}

function Panel({
  title,
  icon: Icon,
  children,
}: {
  title: string;
  icon: typeof Target;
  children: ReactNode;
}) {
  return (
    <section className="rounded-3xl border border-slate-800 bg-[#0B111A] p-5">
      <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-[0.18em] text-cyan-300">
        <Icon className="h-4 w-4" />
        {title}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function IntegrityStat({ label, value, detail }: { label: string; value: number; detail: string }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/35 p-3">
      <div className="text-[9px] font-mono uppercase tracking-wider text-slate-500">{label}</div>
      <div className="mt-1 text-xl font-semibold text-white">{value}</div>
      <div className="mt-1 text-[10px] leading-4 text-slate-600">{detail}</div>
    </div>
  );
}

function SectionHeading({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div>
      <h2 className="text-lg font-semibold text-white">{title}</h2>
      <p className="mt-1 text-xs leading-5 text-slate-500">{subtitle}</p>
    </div>
  );
}

function EmptyState({
  icon: Icon,
  title,
  text,
}: {
  icon: typeof BookOpen;
  title: string;
  text: string;
}) {
  return (
    <div className="mt-5 rounded-2xl border border-dashed border-slate-700 p-8 text-center">
      <Icon className="mx-auto h-7 w-7 text-slate-600" />
      <h3 className="mt-3 text-sm font-semibold text-slate-300">{title}</h3>
      <p className="mx-auto mt-1 max-w-sm text-xs leading-5 text-slate-500">{text}</p>
    </div>
  );
}

