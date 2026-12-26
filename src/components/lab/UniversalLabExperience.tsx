"use client";

import { useCallback, useState } from "react";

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

  const recordRun = useCallback((snapshot: ExperimentRunSnapshot) => {
    setHistory((current) => [...current, snapshot].slice(-24));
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

      <UniversalDigitalTwin
        key={experiment.id + "-twin"}
        experiment={experiment}
        simulationHistory={history}
      />
    </>
  );
}
