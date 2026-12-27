"use client";

import { useState } from "react";
import {
  downloadResearchDatasetVersion,
  loadResearchDatasetVersions,
  loadResearchDatasetIntegrityChecks,
  verifyResearchDatasetVersionIntegrity,
  type ResearchDatasetIntegrityCheckRecord,
  type ResearchDatasetVersionRecord,
} from "@/lib/research/supabaseResearchAssets";

export default function ResearchDatasetVersionHistory({
  projectId,
  datasetId,
}: {
  projectId: string;
  datasetId: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const [versions, setVersions] = useState<ResearchDatasetVersionRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyVersionId, setBusyVersionId] = useState("");
  const [error, setError] = useState("");
  const [checks, setChecks] = useState<Record<string, ResearchDatasetIntegrityCheckRecord>>({});

  async function refresh() {
    setLoading(true);
    setError("");
    try {
      const [rows, integrityRows] = await Promise.all([
        loadResearchDatasetVersions(projectId, datasetId),
        loadResearchDatasetIntegrityChecks(projectId, datasetId),
      ]);
      setVersions(rows);
      const latestChecks: Record<string, ResearchDatasetIntegrityCheckRecord> = {};
      for (const row of integrityRows) {
        if (!latestChecks[row.versionId]) latestChecks[row.versionId] = row;
      }
      setChecks(latestChecks);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load dataset versions.");
    } finally {
      setLoading(false);
    }
  }

  async function toggle() {
    const next = !expanded;
    setExpanded(next);
    if (next && versions.length === 0) await refresh();
  }

  async function download(version: ResearchDatasetVersionRecord) {
    setBusyVersionId(version.id);
    setError("");
    try {
      await downloadResearchDatasetVersion(projectId, version.id);
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : "Unable to download this version.");
    } finally {
      setBusyVersionId("");
    }
  }

  async function verify(version: ResearchDatasetVersionRecord) {
    setBusyVersionId(version.id);
    setError("");
    try {
      const result = await verifyResearchDatasetVersionIntegrity(version.id);
      setChecks((current) => ({ ...current, [version.id]: { ...result, versionId: version.id } }));
    } catch (verifyError) {
      setError(verifyError instanceof Error ? verifyError.message : "Unable to verify this dataset version.");
    } finally {
      setBusyVersionId("");
    }
  }

  return (
    <div className="mt-3 border-t border-slate-800 pt-3">
      <button type="button" onClick={() => void toggle()} className="text-[10px] font-mono uppercase tracking-wider text-cyan-200 hover:text-cyan-100">
        {expanded ? "Hide version history" : "View immutable version history"}
      </button>
      {expanded && (
        <div className="mt-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[9px] text-slate-500">{versions.length} retained file version(s)</span>
            <button type="button" disabled={loading} onClick={() => void refresh()} className="rounded-md border border-slate-700 px-2 py-1 text-[9px] text-slate-400 disabled:opacity-40">
              {loading ? "Refreshing…" : "Refresh"}
            </button>
          </div>
          {loading && versions.length === 0 && <p className="text-[10px] text-slate-500">Loading version records…</p>}
          {!loading && versions.length === 0 && !error && (
            <p className="rounded-lg border border-slate-800 bg-black/20 p-2 text-[10px] text-slate-500">
              No version-ledger record was found. A legacy attachment with incomplete metadata may still be accessible through the current-file control.
            </p>
          )}
          {versions.map((version) => {
            const check = checks[version.id];
            const busy = busyVersionId === version.id;
            return (
              <div key={version.id} className="rounded-lg border border-slate-800 bg-black/20 p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-[10px] font-semibold text-slate-200">
                      <span>Version {version.versionNumber} · {version.storageFileName}</span>
                      <span className={version.id === versions[0]?.id ? "rounded-full border border-emerald-400/20 px-1.5 py-0.5 text-[8px] uppercase tracking-wider text-emerald-300" : "rounded-full border border-slate-700 px-1.5 py-0.5 text-[8px] uppercase tracking-wider text-slate-500"}>
                        {version.id === versions[0]?.id ? "Current" : "Previous"}
                      </span>
                    </div>
                    <div className="mt-1 text-[9px] text-slate-600">{(version.sizeBytes / (1024 * 1024)).toFixed(2)} MiB · {new Date(version.createdAt).toLocaleString()}</div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button type="button" disabled={busy} onClick={() => void download(version)} className="rounded-md border border-cyan-400/20 px-2 py-1 text-[9px] text-cyan-200 disabled:opacity-40">Download</button>
                    <button type="button" disabled={busy} onClick={() => void verify(version)} className="rounded-md border border-violet-400/20 px-2 py-1 text-[9px] text-violet-200 disabled:opacity-40">{busy ? "Checking…" : "Verify bytes"}</button>
                  </div>
                </div>
                <p className="mt-2 break-all text-[9px] text-slate-600">SHA-256 · {version.checksumSha256}</p>
                {check && (
                  <p className={"mt-2 rounded-md px-2 py-1.5 text-[9px] " + (check.status === "verified" ? "bg-emerald-400/5 text-emerald-200" : "bg-rose-400/5 text-rose-200")}>
                    {check.status === "verified" ? "Server verification passed" : "Integrity mismatch detected"} · {check.byteSize.toLocaleString()} bytes · {new Date(check.verifiedAt).toLocaleString()}
                  </p>
                )}
                {check?.status === "mismatch" && (
                  <details className="mt-2 rounded-md border border-rose-400/15 bg-rose-400/[0.025] p-2">
                    <summary className="cursor-pointer text-[9px] text-rose-200">Compare expected and downloaded fingerprints</summary>
                    <div className="mt-2 space-y-1 break-all text-[9px] text-slate-500">
                      <p>Expected: {check.expectedChecksum}</p>
                      <p>Computed: {check.computedChecksum}</p>
                    </div>
                  </details>
                )}
              </div>
            );
          })}
          {error && <p role="status" className="rounded-lg border border-rose-400/20 bg-rose-400/5 p-2 text-[10px] text-rose-200">{error}</p>}
          <p className="text-[9px] leading-4 text-slate-600">
            New uploads create a new immutable version; previous files remain available. Integrity verification downloads the object on the server and records a SHA-256 result.
          </p>
        </div>
      )}
    </div>
  );
}
