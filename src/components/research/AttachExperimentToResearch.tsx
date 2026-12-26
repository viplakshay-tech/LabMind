"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BookOpen, CheckCircle2, Link2, Plus } from "lucide-react";

import {
  isResearchProject,
  normalizeResearchProject,
  type ResearchExperimentLink,
  type ResearchProject,
} from "@/lib/research/researchTypes";

const STORAGE_KEY = "labmind.research-projects.v1";

type Props = {
  experimentId: string;
  title: string;
  department: string;
  subject: string;
  engineType: string;
};

export default function AttachExperimentToResearch({
  experimentId,
  title,
  department,
  subject,
  engineType,
}: Props) {
  const [projects, setProjects] = useState<ResearchProject[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [hydrated, setHydrated] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const saved = window.localStorage.getItem(STORAGE_KEY);
        if (saved) {
          const parsed: unknown = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            const loaded = parsed
              .filter(isResearchProject)
              .map(normalizeResearchProject);
            setProjects(loaded);
            setSelectedProjectId(loaded[0]?.id ?? "");
          }
        }
      } catch {
        setMessage("Research projects could not be read from browser storage.");
      } finally {
        setHydrated(true);
      }
    }, 0);

    return () => window.clearTimeout(timer);
  }, []);

  const alreadyLinkedProjects = projects.filter((project) =>
    project.linkedExperiments.some(
      (experiment) => experiment.experimentId === experimentId,
    ),
  );

  function attach() {
    if (!selectedProjectId) return;

    const selectedProject = projects.find(
      (project) => project.id === selectedProjectId,
    );
    if (!selectedProject) return;

    if (
      selectedProject.linkedExperiments.some(
        (experiment) => experiment.experimentId === experimentId,
      )
    ) {
      setMessage("This experiment is already linked to the selected project.");
      return;
    }

    const link: ResearchExperimentLink = {
      id: window.crypto.randomUUID(),
      experimentId,
      title,
      department,
      subject,
      engineType,
      linkedAt: new Date().toISOString(),
    };

    const next = projects.map((project) =>
      project.id === selectedProjectId
        ? {
            ...project,
            linkedExperiments: [...project.linkedExperiments, link],
            updatedAt: new Date().toISOString(),
          }
        : project,
    );

    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setProjects(next);
      setMessage("Experiment linked to the research project.");
    } catch {
      setMessage("The link could not be saved. Browser storage may be full or unavailable.");
    }
  }

  return (
    <section className="rounded-2xl border border-cyan-400/15 bg-[#0B1420] p-4 sm:p-5">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="flex items-start gap-3">
          <div className="rounded-xl border border-cyan-300/15 bg-cyan-300/5 p-2.5 text-cyan-300">
            <Link2 className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">Research connection</h2>
            <p className="mt-1 max-w-2xl text-xs leading-5 text-slate-400">
              Link this lab experiment to a research project so its design and later results can be tracked in the same research record.
            </p>
            {alreadyLinkedProjects.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {alreadyLinkedProjects.map((project) => (
                  <Link key={project.id} href={"/research/" + encodeURIComponent(project.id)} className="inline-flex items-center gap-1.5 text-[10px] text-emerald-300 hover:text-emerald-200">
                    <CheckCircle2 className="h-3 w-3" />
                    {project.title}
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>

        {hydrated && projects.length > 0 && (
          <div className="flex w-full flex-col gap-2 sm:flex-row md:max-w-xl">
            <select
              value={selectedProjectId}
              onChange={(event) => setSelectedProjectId(event.target.value)}
              className="field-control min-w-0 flex-1"
              aria-label="Select research project"
            >
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.title}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={attach}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-cyan-300 px-4 py-3 text-xs font-semibold text-slate-950 hover:bg-cyan-200"
            >
              <Plus className="h-4 w-4" />
              Attach
            </button>
          </div>
        )}

        {hydrated && projects.length === 0 && (
          <Link href="/research" className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-cyan-300/20 px-4 py-3 text-xs text-cyan-200 hover:bg-cyan-300/5">
            <BookOpen className="h-4 w-4" />
            Create research project
          </Link>
        )}
      </div>

      {message && <p role="status" className="mt-3 text-[10px] text-slate-400">{message}</p>}
      {!hydrated && <p className="mt-3 text-[10px] text-slate-500">Loading local research projects…</p>}
      <p className="mt-2 text-[9px] leading-4 text-slate-600">
        Project links are currently stored in this browser. Institutional syncing is not connected yet.
      </p>
    </section>
  );
}
