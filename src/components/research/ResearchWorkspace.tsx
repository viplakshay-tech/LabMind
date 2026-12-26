"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowRight,
  BookOpen,
  ChevronRight,
  CircleDot,
  Clock3,
  Database,
  FileText,
  FlaskConical,
  FolderPlus,
  GitBranch,
  Lightbulb,
  PauseCircle,
  PlayCircle,
  Search,
  ShieldCheck,
  Sparkles,
  Target,
} from "lucide-react";

import {
  advanceResearchProject,
  createResearchProject,
  getResearchProgress,
  isResearchProject,
  normalizeResearchProject,
  RESEARCH_STAGES,
  type ResearchMode,
  type ResearchProject,
  type ResearchProjectStatus,
} from "@/lib/research/researchTypes";

import ResearchAccountPanel from "@/components/research/ResearchAccountPanel";

const STORAGE_KEY = "labmind.research-projects.v1";

const MODE_LABELS: Record<ResearchMode, string> = {
  virtual: "Virtual",
  physical: "Physical",
  hybrid: "Hybrid",
  computational: "Computational",
};

const EMPTY_DRAFT = {
  title: "",
  domain: "Computer Science & Engineering",
  summary: "",
  researchQuestion: "",
  hypothesis: "",
  mode: "computational" as ResearchMode,
};

export default function ResearchWorkspace() {
  const [projects, setProjects] = useState<ResearchProject[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [storageWarning, setStorageWarning] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState(EMPTY_DRAFT);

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
        setStorageWarning("Local drafts could not be read in this browser.");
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
        setStorageWarning("Browser storage is unavailable; drafts may not persist after closing this page.");
      }, 0);
    }
  }, [hydrated, projects]);

  const filteredProjects = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return projects;

    return projects.filter((project) =>
      [
        project.title,
        project.domain,
        project.summary,
        project.researchQuestion,
      ]
        .join(" ")
        .toLowerCase()
        .includes(normalized),
    );
  }, [projects, query]);

  const activeCount = projects.filter(
    (project) => project.status === "active",
  ).length;
  const pausedCount = projects.filter(
    (project) => project.status === "on-hold",
  ).length;
  const archivedCount = projects.filter(
    (project) => project.status === "archived",
  ).length;

  function updateStatus(
    projectId: string,
    status: ResearchProjectStatus,
  ) {
    const now = new Date().toISOString();
    setProjects((current) =>
      current.map((project) =>
        project.id === projectId
          ? { ...project, status, updatedAt: now }
          : project,
      ),
    );
  }

  function advanceStage(projectId: string) {
    const now = new Date().toISOString();
    setProjects((current) =>
      current.map((project) =>
        project.id === projectId
          ? advanceResearchProject(project, now)
          : project,
      ),
    );
  }

  function mergeCloudProjects(cloudProjects: ResearchProject[]) {
    setProjects((current) => {
      const merged = new Map(
        current.map((project) => [project.id, project] as const),
      );

      for (const cloudProject of cloudProjects) {
        merged.set(cloudProject.id, normalizeResearchProject(cloudProject));
      }

      return [...merged.values()].sort(
        (a, b) =>
          new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
      );
    });
  }

  function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.title.trim() || !draft.researchQuestion.trim()) return;

    const project = createResearchProject(
      draft,
      window.crypto.randomUUID(),
      new Date().toISOString(),
    );

    setProjects((current) => [project, ...current]);
    setDraft(EMPTY_DRAFT);
    setShowCreate(false);
  }

  return (
    <main className="min-h-[calc(100vh-4rem)] bg-[#070B12] px-4 py-7 text-white sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <section className="relative overflow-hidden rounded-3xl border border-cyan-400/15 bg-gradient-to-br from-[#102331] via-[#0C1520] to-[#0A0E16] p-6 shadow-2xl shadow-black/20 md:p-8">
          <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-cyan-400/10 blur-3xl" />
          <div className="relative flex flex-col justify-between gap-6 xl:flex-row xl:items-end">
            <div className="max-w-3xl">
              <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-[0.24em] text-cyan-300">
                <BookOpen className="h-4 w-4" />
                Research infrastructure
              </div>
              <h1 className="mt-3 text-3xl font-semibold tracking-tight md:text-4xl">
                Research Workspace
              </h1>
              <p className="mt-3 text-sm leading-7 text-slate-300">
                Move from a research idea to reproducible experimentation,
                analysis, validation, and an auditable research record.
              </p>
              <div className="mt-5 flex flex-wrap gap-2">
                <span className="rounded-full border border-cyan-300/20 bg-cyan-300/10 px-3 py-1.5 text-[10px] font-mono uppercase tracking-wider text-cyan-200">
                  End-to-end research lifecycle
                </span>
                <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[10px] font-mono uppercase tracking-wider text-slate-300">
                  Virtual · Physical · Hybrid · Computational
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row xl:flex-col">
              <button
                type="button"
                onClick={() => setShowCreate((value) => !value)}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-cyan-300 px-5 py-3 text-sm font-semibold text-slate-950 transition hover:bg-cyan-200"
              >
                <FolderPlus className="h-4 w-4" />
                New research project
              </button>
              <div className="rounded-xl border border-amber-300/20 bg-amber-300/5 px-4 py-3 text-[10px] leading-5 text-amber-100/80">
                <div className="flex items-center gap-2 font-mono uppercase tracking-wider text-amber-200">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Prototype storage
                </div>
                Saved in this browser only. Institutional sync and collaboration
                are not connected yet.
              </div>
            </div>
          </div>
        </section>

        <ResearchAccountPanel localProjects={projects} onRestoreCloudProjects={mergeCloudProjects} />

        <section className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard label="Projects" value={projects.length} detail="Research records in this browser" icon={BookOpen} />
          <MetricCard label="Active" value={activeCount} detail="Currently being advanced" icon={PlayCircle} />
          <MetricCard label="On hold" value={pausedCount} detail="Paused project drafts" icon={PauseCircle} />
          <MetricCard label="Archived" value={archivedCount} detail="Preserved in local storage" icon={Database} />
        </section>

        {showCreate && (
          <section className="mt-5 rounded-3xl border border-cyan-400/20 bg-[#0B1420] p-5 md:p-7">
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <div className="text-[10px] font-mono uppercase tracking-[0.2em] text-cyan-300">
                  Start a research record
                </div>
                <h2 className="mt-1 text-xl font-semibold">New project</h2>
                <p className="mt-1 text-xs text-slate-500">
                  Create a structured project shell. Literature, datasets, and evidence are added in subsequent modules.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="rounded-lg border border-slate-700 p-2 text-slate-400 hover:text-white"
                aria-label="Close project form"
              >
                <span className="text-lg leading-none">×</span>
              </button>
            </div>

            <form onSubmit={handleCreate} className="grid gap-4 md:grid-cols-2">
              <Field label="Project title">
                <input
                  required
                  value={draft.title}
                  onChange={(event) => setDraft({ ...draft, title: event.target.value })}
                  placeholder="A concise working title"
                  className="field-control"
                />
              </Field>
              <Field label="Research domain">
                <input
                  required
                  value={draft.domain}
                  onChange={(event) => setDraft({ ...draft, domain: event.target.value })}
                  placeholder="e.g. Mechanical Engineering"
                  className="field-control"
                />
              </Field>
              <Field label="Research mode">
                <select
                  value={draft.mode}
                  onChange={(event) => setDraft({ ...draft, mode: event.target.value as ResearchMode })}
                  className="field-control"
                >
                  <option value="computational">Computational</option>
                  <option value="virtual">Virtual</option>
                  <option value="physical">Physical</option>
                  <option value="hybrid">Hybrid</option>
                </select>
              </Field>
              <Field label="Working hypothesis (optional)">
                <input
                  value={draft.hypothesis}
                  onChange={(event) => setDraft({ ...draft, hypothesis: event.target.value })}
                  placeholder="What do you expect to observe?"
                  className="field-control"
                />
              </Field>
              <div className="md:col-span-2">
                <Field label="Research question">
                  <textarea
                    required
                    rows={3}
                    value={draft.researchQuestion}
                    onChange={(event) => setDraft({ ...draft, researchQuestion: event.target.value })}
                    placeholder="What specific question will this research answer?"
                    className="field-control resize-y"
                  />
                </Field>
              </div>
              <div className="md:col-span-2">
                <Field label="Context and objective">
                  <textarea
                    rows={3}
                    value={draft.summary}
                    onChange={(event) => setDraft({ ...draft, summary: event.target.value })}
                    placeholder="Describe the problem, context, and intended contribution."
                    className="field-control resize-y"
                  />
                </Field>
              </div>
              <div className="md:col-span-2 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
                <p className="text-xs text-slate-500">
                  New projects start at the Idea stage. Advancing a stage is a manual researcher action.
                </p>
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 rounded-xl bg-cyan-300 px-5 py-3 text-sm font-semibold text-slate-950 hover:bg-cyan-200"
                >
                  Create project
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </form>
          </section>
        )}

        <section className="mt-7">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <div className="text-[10px] font-mono uppercase tracking-[0.2em] text-cyan-300">
                Project portfolio
              </div>
              <h2 className="mt-1 text-xl font-semibold">Research pipeline</h2>
              <p className="mt-1 text-xs text-slate-500">
                Each project moves through explicit, reviewable research stages.
              </p>
            </div>
            <label className="relative block w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search projects..."
                className="field-control pl-10"
              />
            </label>
          </div>

          {!hydrated ? (
            <div className="mt-5 rounded-2xl border border-slate-800 bg-[#0B111A] p-8 text-center text-sm text-slate-500">
              Loading local research records...
            </div>
          ) : filteredProjects.length === 0 ? (
            <div className="mt-5 rounded-3xl border border-dashed border-slate-700 bg-[#0B111A]/70 px-6 py-16 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-cyan-400/15 bg-cyan-400/5 text-cyan-300">
                <Lightbulb className="h-6 w-6" />
              </div>
              <h3 className="mt-4 text-lg font-semibold">
                {projects.length === 0 ? "Start with a research question" : "No matching projects"}
              </h3>
              <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-slate-500">
                {projects.length === 0
                  ? "Create your first research project. LabMind will provide a structured path from the initial idea through methods, experimentation, analysis, and archiving."
                  : "Try a different search term or clear the current search."}
              </p>
              {projects.length === 0 && (
                <button
                  type="button"
                  onClick={() => setShowCreate(true)}
                  className="mt-5 inline-flex items-center gap-2 rounded-xl border border-cyan-300/20 bg-cyan-300/10 px-4 py-2.5 text-sm text-cyan-200 hover:bg-cyan-300/15"
                >
                  <FolderPlus className="h-4 w-4" />
                  Create first project
                </button>
              )}
            </div>
          ) : (
            <div className="mt-5 grid gap-4 xl:grid-cols-2">
              {filteredProjects.map((project) => {
                const stageIndex = RESEARCH_STAGES.findIndex((stage) => stage.id === project.stage);
                const currentStage = RESEARCH_STAGES[stageIndex];
                const progress = getResearchProgress(project.stage);
                const isPaused = project.status === "on-hold";
                const isArchived = project.status === "archived";
                const isAtEnd = stageIndex === RESEARCH_STAGES.length - 1;

                return (
                  <article key={project.id} className="rounded-3xl border border-slate-800 bg-[#0B111A] p-5 transition hover:border-cyan-400/20">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full border border-cyan-400/15 bg-cyan-400/5 px-2.5 py-1 text-[9px] font-mono uppercase tracking-wider text-cyan-300">
                            {project.domain}
                          </span>
                          <span className="rounded-full border border-slate-700 bg-slate-950/50 px-2.5 py-1 text-[9px] font-mono uppercase tracking-wider text-slate-400">
                            {MODE_LABELS[project.mode]}
                          </span>
                        </div>
                        <h3 className="mt-3 text-lg font-semibold text-white">{project.title}</h3>
                      </div>
                      <span className={"shrink-0 rounded-full border px-2.5 py-1 text-[9px] font-mono uppercase tracking-wider " + (isArchived ? "border-slate-700 text-slate-500" : isPaused ? "border-amber-400/20 text-amber-300" : "border-emerald-400/20 text-emerald-300")}>
                        {project.status}
                      </span>
                    </div>

                    {project.summary && (
                      <p className="mt-3 text-sm leading-6 text-slate-400">{project.summary}</p>
                    )}

                    <div className="mt-4 rounded-2xl border border-slate-800 bg-slate-950/40 p-4">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500">Research question</span>
                        <Target className="h-4 w-4 text-cyan-300" />
                      </div>
                      <p className="mt-2 text-sm leading-6 text-slate-200">{project.researchQuestion}</p>
                    </div>

                    <div className="mt-5">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <div className="text-[9px] font-mono uppercase tracking-[0.16em] text-slate-500">Current stage</div>
                          <div className="mt-1 text-sm font-semibold text-white">{currentStage.title}</div>
                        </div>
                        <span className="text-xs font-mono text-cyan-300">{progress}%</span>
                      </div>
                      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-800">
                        <div className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-violet-400" style={{ width: progress + "%" }} />
                      </div>
                      <div className="mt-3 flex items-start gap-2 text-xs leading-5 text-slate-500">
                        <CircleDot className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-400" />
                        <span>{currentStage.description}</span>
                      </div>
                    </div>

                    <div className="mt-5 grid grid-cols-3 gap-2 border-t border-slate-800 pt-4">
                      <MiniStat icon={BookOpen} label="Sources" value={project.citations.length} />
                      <MiniStat icon={Database} label="Datasets" value={project.datasets.length} />
                      <MiniStat icon={FileText} label="Evidence" value={project.evidence.length} />
                    </div>

                    <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2 text-[10px] text-slate-600">
                        <Clock3 className="h-3.5 w-3.5" />
                        Updated {new Date(project.updatedAt).toLocaleDateString()}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Link href={"/research/" + encodeURIComponent(project.id)} className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/20 px-3 py-2 text-xs text-cyan-200 hover:bg-cyan-400/5">
                          Open record
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                        {isArchived ? (
                          <button type="button" onClick={() => updateStatus(project.id, "active")} className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300 hover:border-cyan-400/30">
                            Reopen
                          </button>
                        ) : (
                          <>
                            <button type="button" onClick={() => updateStatus(project.id, isPaused ? "active" : "on-hold")} className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300 hover:border-amber-400/30">
                              {isPaused ? "Resume" : "Pause"}
                            </button>
                            <button type="button" onClick={() => updateStatus(project.id, "archived")} className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300 hover:border-slate-500">
                              Archive
                            </button>
                          </>
                        )}
                        {!isPaused && !isArchived && !isAtEnd && (
                          <button type="button" onClick={() => advanceStage(project.id)} className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-300 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-200">
                            Advance stage
                            <ChevronRight className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <section className="mt-6 grid gap-4 lg:grid-cols-3">
          <GuidanceCard icon={GitBranch} title="Traceable research" text="Record source, method, units, timestamps, and provenance for every dataset and result." />
          <GuidanceCard icon={FlaskConical} title="Experiment-ready" text="Connect a project to virtual, physical, hybrid, or computational experiment workflows." />
          <GuidanceCard icon={Sparkles} title="AI with guardrails" text="AI can suggest search directions and hypotheses, but researchers must verify sources and approve conclusions." />
        </section>

        {storageWarning && (
          <p className="mt-5 rounded-xl border border-amber-400/20 bg-amber-400/5 px-4 py-3 text-xs text-amber-200">
            {storageWarning}
          </p>
        )}
      </div>
    </main>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-2 block text-[9px] font-mono uppercase tracking-[0.18em] text-slate-500">
        {label}
      </span>
      {children}
    </label>
  );
}

function MetricCard({
  label,
  value,
  detail,
  icon: Icon,
}: {
  label: string;
  value: number;
  detail: string;
  icon: typeof BookOpen;
}) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-[#0B111A] p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="text-[9px] font-mono uppercase tracking-[0.18em] text-slate-500">{label}</div>
        <Icon className="h-4 w-4 text-cyan-300" />
      </div>
      <div className="mt-2 text-2xl font-semibold tabular-nums text-white">{value}</div>
      <p className="mt-1 text-[10px] leading-5 text-slate-500">{detail}</p>
    </div>
  );
}

function MiniStat({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof BookOpen;
  label: string;
  value: number;
}) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-slate-800/80 bg-slate-950/30 px-3 py-2">
      <Icon className="h-4 w-4 text-slate-500" />
      <div className="min-w-0">
        <div className="text-[9px] uppercase tracking-wider text-slate-600">{label}</div>
        <div className="text-sm font-semibold text-slate-300">{value}</div>
      </div>
    </div>
  );
}

function GuidanceCard({
  icon: Icon,
  title,
  text,
}: {
  icon: typeof BookOpen;
  title: string;
  text: string;
}) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-[#0B111A] p-5">
      <Icon className="h-5 w-5 text-violet-300" />
      <h3 className="mt-3 text-sm font-semibold text-white">{title}</h3>
      <p className="mt-2 text-xs leading-6 text-slate-500">{text}</p>
    </div>
  );
}
