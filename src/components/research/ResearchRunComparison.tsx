"use client";

import { useState } from "react";
import type { ResearchExperimentRunRecord } from "@/lib/research/supabaseExperimentRuns";

type FlattenBudget = { remaining: number };

function flattenSnapshot(
  value: unknown,
  prefix = "",
  depth = 0,
  budget: FlattenBudget = { remaining: 500 },
): Record<string, unknown> {
  if (budget.remaining <= 0) {
    return prefix ? { [prefix]: "[comparison limit]" } : {};
  }
  if (depth > 6 || value === null || typeof value !== "object" || Array.isArray(value)) {
    budget.remaining -= 1;
    return { [prefix || "value"]: depth > 6 ? "[depth limit]" : value };
  }

  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) {
    budget.remaining -= 1;
    return { [prefix || "value"]: "{}" };
  }

  const flattened = Object.create(null) as Record<string, unknown>;
  for (const [key, nested] of entries) {
    if (budget.remaining <= 0) {
      flattened[(prefix ? prefix + "." : "") + "…"] = "[remaining fields omitted]";
      break;
    }
    const path = prefix ? prefix + "." + key : key;
    const child = flattenSnapshot(nested, path, depth + 1, budget);
    for (const childKey of Object.keys(child)) {
      flattened[childKey] = child[childKey];
    }
  }
  return flattened;
}

function displayValue(value: unknown): string {
  if (typeof value === "string") return value;
  const serialized = JSON.stringify(value);
  return (serialized ?? String(value)).slice(0, 180);
}

export default function ResearchRunComparison({ records }: { records: ResearchExperimentRunRecord[] }) {
  const [leftId, setLeftId] = useState(records[0]?.id ?? "");
  const [rightId, setRightId] = useState(records[1]?.id ?? records[0]?.id ?? "");

  if (records.length < 2) {
    return <p className="mt-3 rounded-lg border border-slate-800 bg-black/20 px-3 py-2 text-[10px] text-slate-500">Save at least two run revisions to compare reproducibility and output changes.</p>;
  }

  const left = records.find((record) => record.id === leftId) ?? records[0];
  const right = records.find((record) => record.id === rightId) ?? records[1];
  const leftValues = flattenSnapshot(left.snapshot);
  const rightValues = flattenSnapshot(right.snapshot);
  const keys = [...new Set([...Object.keys(leftValues), ...Object.keys(rightValues)])].sort();
  const differences = keys.filter((key) => JSON.stringify(leftValues[key]) !== JSON.stringify(rightValues[key])).slice(0, 80);

  return (
    <div className="mt-4 rounded-xl border border-violet-400/15 bg-violet-400/[0.025] p-3">
      <div className="text-[9px] font-mono uppercase tracking-wider text-violet-200">Run-to-run reproducibility comparison</div>
      <div className="mt-3 grid gap-2 md:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-[9px] text-slate-500">Baseline</span>
          <select value={left.id} onChange={(event) => setLeftId(event.target.value)} className="field-control">
            {records.map((record) => <option key={record.id} value={record.id}>Run {record.runNumber} · rev {record.revisionNumber} · {record.sourceWorkspace}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-[9px] text-slate-500">Comparison</span>
          <select value={right.id} onChange={(event) => setRightId(event.target.value)} className="field-control">
            {records.map((record) => <option key={record.id} value={record.id}>Run {record.runNumber} · rev {record.revisionNumber} · {record.sourceWorkspace}</option>)}
          </select>
        </label>
      </div>
      <div className="mt-3 grid gap-2 text-[9px] text-slate-500 sm:grid-cols-2">
        <span>Method: {left.methodVersion} · Engine: {left.engineVersion}</span>
        <span>Method: {right.methodVersion} · Engine: {right.engineVersion}</span>
        <span>Provenance: {left.provenanceKind} · {new Date(left.recordedAt).toLocaleString()}</span>
        <span>Provenance: {right.provenanceKind} · {new Date(right.recordedAt).toLocaleString()}</span>
      </div>
      {left.id === right.id ? (
        <p className="mt-3 text-[10px] text-amber-200/80">Choose two different saved records to view changes.</p>
      ) : differences.length === 0 ? (
        <p className="mt-3 rounded-lg border border-emerald-400/15 bg-emerald-400/5 px-3 py-2 text-[10px] text-emerald-200">Snapshot content is identical. The run records may still differ in method, engine, timestamp, or provenance metadata.</p>
      ) : (
        <div className="mt-3 space-y-2">
          <div className="text-[10px] text-slate-400">{differences.length >= 80 ? "Up to 80 changed fields" : differences.length + " changed field(s)"}</div>
          {differences.map((key) => {
            const before = leftValues[key];
            const after = rightValues[key];
            const numericDelta = typeof before === "number" && typeof after === "number" ? after - before : null;
            return (
              <div key={key} className="grid gap-1 rounded-lg border border-slate-800 bg-black/20 p-2 md:grid-cols-[minmax(130px,0.8fr)_1fr_1fr]">
                <span className="break-all text-[10px] font-mono text-cyan-200">{key}</span>
                <span className="break-all text-[10px] text-slate-400"><span className="text-[8px] uppercase text-slate-600">Before · </span>{key in leftValues ? displayValue(before) : "—"}</span>
                <span className="break-all text-[10px] text-slate-300"><span className="text-[8px] uppercase text-slate-600">After · </span>{key in rightValues ? displayValue(after) : "—"}{numericDelta !== null && <span className="ml-2 text-violet-200">Δ {numericDelta.toLocaleString()}</span>}</span>
              </div>
            );
          })}
        </div>
      )}
      <p className="mt-3 text-[9px] leading-4 text-slate-600">This is a structural snapshot comparison, not a statistical test or proof of repeatability. Check the retained source data, method, engine, and provenance before interpreting differences.</p>
    </div>
  );
}
