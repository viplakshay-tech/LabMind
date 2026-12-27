import { supabase } from "@/lib/supabase";

export type ResearchRunWorkspace = "workspace" | "circuit";
export type ResearchRunProvenance = "calculated" | "estimated" | "simulated";

export type ResearchExperimentRunInput = {
  sourceWorkspace: ResearchRunWorkspace;
  sourceSnapshotId?: string;
  runNumber: number;
  provenanceKind: ResearchRunProvenance;
  methodVersion: string;
  engineVersion: string;
  recordedAt: string;
  snapshot: Record<string, unknown>;
};

export type ResearchExperimentRunRecord = {
  id: string;
  projectId: string;
  experimentId: string;
  sourceWorkspace: ResearchRunWorkspace;
  sourceSnapshotId: string;
  runNumber: number;
  revisionNumber: number;
  provenanceKind: ResearchRunProvenance;
  methodVersion: string;
  engineVersion: string;
  recordedAt: string;
  snapshotSha256: string;
  snapshot: Record<string, unknown>;
  createdAt: string;
};

function requireUuid(value: string, label: string): void {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new Error(label + " is not a valid UUID.");
  }
}

function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";

  if (Array.isArray(value)) {
    return "[" + value.map((item) => stableJson(item)).join(",") + "]";
  }

  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return "{" + keys.map((key) => JSON.stringify(key) + ":" + stableJson(record[key])).join(",") + "}";
}

async function sha256Hex(value: string): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error("Saving versioned run snapshots requires a secure browser context (HTTPS or localhost).");
  }
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function textValue(row: Record<string, unknown>, key: string): string {
  return typeof row[key] === "string" ? row[key] as string : "";
}

export async function saveResearchExperimentRunSnapshots(
  projectId: string,
  experimentId: string,
  snapshots: ResearchExperimentRunInput[],
): Promise<{ created: number; alreadySaved: number; records: ResearchExperimentRunRecord[] }> {
  requireUuid(projectId, "Research project ID");
  if (!experimentId.trim() || experimentId.length > 160) {
    throw new Error("Experiment ID is missing or too long.");
  }
  if (snapshots.length === 0) return { created: 0, alreadySaved: 0, records: [] };
  if (snapshots.length > 120) {
    throw new Error("Save at most 120 recent run snapshots in one operation.");
  }

  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError) throw new Error("Unable to verify the signed-in account: " + authError.message);
  if (!authData.user) throw new Error("Sign in to the verified development Supabase project before saving experiment runs.");

  const prepared = await Promise.all(snapshots.map(async (input) => {
    if (!Number.isInteger(input.runNumber) || input.runNumber < 0 || input.runNumber > 1000000) {
      throw new Error("A run number is outside the supported range.");
    }
    if (!Number.isFinite(Date.parse(input.recordedAt))) {
      throw new Error("An experiment snapshot contains an invalid recorded timestamp.");
    }
    if (!input.snapshot || typeof input.snapshot !== "object" || Array.isArray(input.snapshot)) {
      throw new Error("An experiment snapshot must be a JSON object.");
    }

    const serialized = stableJson(input.snapshot);
    if (new TextEncoder().encode(serialized).byteLength > 1024 * 1024) {
      throw new Error("A single experiment snapshot exceeds the 1 MiB limit.");
    }

    const checksum = await sha256Hex(serialized);
    const sourceSnapshotId = input.sourceSnapshotId || "sha256:" + checksum;
    if (sourceSnapshotId.length > 160) {
      throw new Error("An experiment source snapshot ID exceeds 160 characters.");
    }

    return {
      input,
      serialized,
      checksum,
      sourceSnapshotId,
    };
  }));

  let created = 0;
  let alreadySaved = 0;
  const records: ResearchExperimentRunRecord[] = [];

  // Small batches preserve the database's advisory-lock revision ordering
  // without launching an unbounded number of concurrent RPC requests.
  for (let start = 0; start < prepared.length; start += 10) {
    const batch = prepared.slice(start, start + 10);
    const results = await Promise.all(batch.map(async ({ input, serialized, checksum, sourceSnapshotId }) => {
      const { data, error } = await supabase.rpc("record_research_experiment_run", {
        p_project_id: projectId,
        p_experiment_id: experimentId,
        p_source_workspace: input.sourceWorkspace,
        p_source_snapshot_id: sourceSnapshotId,
        p_run_number: input.runNumber,
        p_provenance_kind: input.provenanceKind,
        p_method_version: input.methodVersion.slice(0, 128),
        p_engine_version: input.engineVersion.slice(0, 128),
        p_recorded_at: new Date(input.recordedAt).toISOString(),
        p_snapshot: JSON.parse(serialized),
        p_snapshot_sha256: checksum,
      });

      if (error) throw new Error("Unable to save an experiment run: " + error.message);

      const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null;
      if (!row || typeof row.run_record_id !== "string" || typeof row.revision_number !== "number") {
        throw new Error("The experiment-run recording service returned an invalid response.");
      }

      return {
        id: row.run_record_id,
        revisionNumber: row.revision_number,
        created: row.created === true,
        input,
        sourceSnapshotId,
        checksum,
        serialized,
      };
    }));

    for (const result of results) {
      if (result.created) created += 1;
      else alreadySaved += 1;
      records.push({
        id: result.id,
        projectId,
        experimentId,
        sourceWorkspace: result.input.sourceWorkspace,
        sourceSnapshotId: result.sourceSnapshotId,
        runNumber: result.input.runNumber,
        revisionNumber: result.revisionNumber,
        provenanceKind: result.input.provenanceKind,
        methodVersion: result.input.methodVersion,
        engineVersion: result.input.engineVersion,
        recordedAt: result.input.recordedAt,
        snapshotSha256: result.checksum,
        snapshot: result.input.snapshot,
        createdAt: new Date().toISOString(),
      });
    }
  }

  return { created, alreadySaved, records };
}

export async function loadResearchExperimentRuns(
  projectId: string,
  experimentId: string,
): Promise<ResearchExperimentRunRecord[]> {
  requireUuid(projectId, "Research project ID");
  if (!experimentId.trim() || experimentId.length > 160) {
    throw new Error("Experiment ID is missing or too long.");
  }

  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError) throw new Error("Unable to verify the signed-in account: " + authError.message);
  if (!authData.user) throw new Error("Sign in to view project experiment-run records.");

  const result = await supabase
    .from("research_experiment_runs")
    .select("id, project_id, experiment_id, source_workspace, source_snapshot_id, run_number, revision_number, provenance_kind, method_version, engine_version, recorded_at, snapshot_sha256, snapshot, created_at")
    .eq("project_id", projectId)
    .eq("experiment_id", experimentId)
    .order("recorded_at", { ascending: false })
    .order("revision_number", { ascending: false });

  if (result.error) throw new Error("Unable to load saved experiment runs: " + result.error.message);

  return ((result.data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    id: textValue(row, "id"),
    projectId: textValue(row, "project_id"),
    experimentId: textValue(row, "experiment_id"),
    sourceWorkspace: textValue(row, "source_workspace") as ResearchRunWorkspace,
    sourceSnapshotId: textValue(row, "source_snapshot_id"),
    runNumber: typeof row.run_number === "number" ? row.run_number : 0,
    revisionNumber: typeof row.revision_number === "number" ? row.revision_number : 1,
    provenanceKind: textValue(row, "provenance_kind") as ResearchRunProvenance,
    methodVersion: textValue(row, "method_version"),
    engineVersion: textValue(row, "engine_version"),
    recordedAt: textValue(row, "recorded_at"),
    snapshotSha256: textValue(row, "snapshot_sha256"),
    snapshot: row.snapshot && typeof row.snapshot === "object" && !Array.isArray(row.snapshot)
      ? row.snapshot as Record<string, unknown>
      : {},
    createdAt: textValue(row, "created_at"),
  }));
}
