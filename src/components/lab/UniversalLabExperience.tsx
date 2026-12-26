"use client";

import { useCallback, useEffect, useState } from "react";

import UniversalDigitalTwin from "@/components/smart-lab/UniversalDigitalTwin";
import UniversalLabWorkspace from "@/components/lab/UniversalLabWorkspace";
import type { LabCatalogExperiment } from "@/data/labCatalog";
import type { ExperimentRunSnapshot } from "@/lib/digitalTwinState";

export default function UniversalLabExperience({
  experiment,
}: {
  experiment: LabCatalogExperiment;
}) {
  const [history, setHistory] = useState<ExperimentRunSnapshot[]>([]);
  const [historyHydrated, setHistoryHydrated] = useState(false);
  const [historyWarning, setHistoryWarning] = useState("");
  const storageKey = `labmind.twin-runs.v1:${experiment.id}`;

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(storageKey);
      if (stored) {
        const parsed: unknown = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          const valid = parsed.filter(
            (entry): entry is ExperimentRunSnapshot =>
              Boolean(
                entry &&
                  typeof entry === "object" &&
                  typeof entry.id === "string" &&
                  typeof entry.runNumber === "number" &&
                  typeof entry.recordedAt === "string" &&
                  entry.parameters &&
                  typeof entry.parameters === "object" &&
                  Array.isArray(entry.outputs) &&
                  (entry.classification === "calculated" ||
                    entry.classification === "estimated") &&
                  typeof entry.caveat === "string",
              ),
          );
          setHistory(valid.slice(-24));
        }
      }
    } catch {
      setHistoryWarning("Saved run history could not be loaded from browser storage.");
    } finally {
      setHistoryHydrated(true);
    }
  }, [storageKey]);

  useEffect(() => {
    if (!historyHydrated) return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(history));
    } catch {
      setHistoryWarning("Run history is available in this page, but browser storage could not save it.");
    }
  }, [history, historyHydrated, storageKey]);

  const recordRun = useCallback((snapshot: ExperimentRunSnapshot) => {
    setHistory((current) => {
      const nextRunNumber =
        current.reduce(
          (maximum, entry) => Math.max(maximum, entry.runNumber),
          0,
        ) + 1;
      return [
        ...current,
        { ...snapshot, runNumber: nextRunNumber },
      ].slice(-24);
    });
  }, []);

  return (
    <>
      <section className="rounded-2xl border border-violet-500/10 bg-[#0B1018]/70 p-4 sm:p-6">
        <div className="mb-5 flex items-center justify-between gap-4">
          <div>
            <div className="text-[10px] font-mono uppercase tracking-[0.2em] text-violet-300">
              Experiment engine workspace
            </div>
            <p className="mt-1 text-sm text-slate-400">
              Run the registered workspace calculation and inspect its inputs and outputs.
            </p>
          </div>
          <div className="rounded-full border border-violet-500/20 bg-violet-500/5 px-3 py-2 text-[10px] font-mono uppercase tracking-[0.16em] text-violet-300">
            {experiment.engineType}
          </div>
        </div>

        <UniversalLabWorkspace
          key={experiment.id}
          experiment={experiment}
          onRunComplete={recordRun}
        />
      </section>

      {historyWarning && (
        <p className="rounded-xl border border-amber-400/20 bg-amber-400/5 px-4 py-3 text-xs text-amber-200">
          {historyWarning}
        </p>
      )}
      <UniversalDigitalTwin
        key={experiment.id + "-twin"}
        experiment={experiment}
        simulationHistory={history}
      />
    </>
  );
}
