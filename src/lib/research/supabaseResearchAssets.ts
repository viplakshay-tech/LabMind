import type { ResearchDatasetProvenance } from "@/lib/research/researchTypes";

import { supabase } from "@/lib/supabase";

export const RESEARCH_DATASET_BUCKET = "labmind-research-private";
export const MAX_RESEARCH_DATASET_BYTES = 50 * 1024 * 1024;

const ALLOWED_DATASET_TYPES: Record<string, { mimeType: string }> = {
  csv: { mimeType: "text/csv" },
  tsv: { mimeType: "text/tab-separated-values" },
  json: { mimeType: "application/json" },
  txt: { mimeType: "text/plain" },
  pdf: { mimeType: "application/pdf" },
  png: { mimeType: "image/png" },
  jpg: { mimeType: "image/jpeg" },
  jpeg: { mimeType: "image/jpeg" },
  webp: { mimeType: "image/webp" },
  xls: { mimeType: "application/vnd.ms-excel" },
  xlsx: {
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  },
  zip: { mimeType: "application/zip" },
  mat: { mimeType: "application/vnd.matlab.mat" },
  parquet: { mimeType: "application/vnd.apache.parquet" },
};

function requireUuid(value: string, label: string): void {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new Error(label + " is not a valid UUID.");
  }
}

function normalizedDisplayName(name: string): string {
  const cleaned = name.replace(/[\\/\0-\x1f\x7f]/g, "_").trim().slice(0, 255);
  return cleaned || "dataset-file";
}

function getAllowedFileType(file: File): { extension: string; mimeType: string } {
  const dot = file.name.lastIndexOf(".");
  const extension = dot >= 0 ? file.name.slice(dot + 1).toLowerCase() : "";
  const selected = ALLOWED_DATASET_TYPES[extension];
  if (!selected) {
    throw new Error("This file type is not allowed. Use CSV, TSV, JSON, TXT, PDF, PNG, JPEG, WebP, XLS/XLSX, ZIP, MAT, or Parquet.");
  }

  const suppliedMime = file.type.trim().toLowerCase();
  if (suppliedMime && suppliedMime !== selected.mimeType) {
    throw new Error("The file extension and browser-reported MIME type do not match.");
  }

  return { extension, mimeType: selected.mimeType };
}

async function sha256Hex(file: File): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error("SHA-256 requires a secure browser context (HTTPS or localhost).");
  }

  const data = await file.arrayBuffer();
  const digest = await globalThis.crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export type UploadedResearchDatasetAsset = {
  storageAttached: true;
  storageFileName: string;
  mediaType: string;
  sizeBytes: number;
  checksum: string;
  versionId: string;
  versionNumber: number;
};

export type ResearchDatasetVersionRecord = {
  id: string;
  projectId: string;
  datasetId: string;
  versionNumber: number;
  storageFileName: string;
  mediaType: string;
  sizeBytes: number;
  checksumSha256: string;
  createdAt: string;
};

export type ResearchDatasetIntegrityResult = {
  status: "verified" | "mismatch";
  expectedChecksum: string;
  computedChecksum: string;
  byteSize: number;
  verifiedAt: string;
};

export type ResearchDatasetIntegrityCheckRecord = ResearchDatasetIntegrityResult & {
  versionId: string;
};

export async function uploadResearchDatasetAsset(
  projectId: string,
  dataset: ResearchDatasetProvenance,
  file: File,
): Promise<UploadedResearchDatasetAsset> {
  requireUuid(projectId, "Research project ID");
  requireUuid(dataset.id, "Dataset ID");

  if (!file || file.size <= 0 || file.size > MAX_RESEARCH_DATASET_BYTES) {
    throw new Error("Choose a non-empty file no larger than 50 MiB.");
  }

  const { extension, mimeType } = getAllowedFileType(file);
  const checksum = await sha256Hex(file);
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError) throw new Error("Unable to verify the signed-in account: " + authError.message);
  if (!authData.user) throw new Error("Sign in to the verified development Supabase project before uploading files.");

  const projectResult = await supabase
    .from("research_projects")
    .select("id")
    .eq("id", projectId)
    .maybeSingle();
  if (projectResult.error) throw new Error("Unable to verify project access: " + projectResult.error.message);
  if (!projectResult.data) throw new Error("This research project is not backed up to the selected Supabase project yet, or your account cannot edit it.");

  const existingDataset = await supabase
    .from("research_datasets")
    .select("id, project_id, storage_path")
    .eq("id", dataset.id)
    .maybeSingle();
  if (existingDataset.error) throw new Error("Unable to inspect the dataset record: " + existingDataset.error.message);

  if (existingDataset.data && existingDataset.data.project_id !== projectId) {
    throw new Error("This dataset ID is already attached to a different research project.");
  }
  if (!existingDataset.data) {
    const inserted = await supabase.from("research_datasets").insert({
      id: dataset.id,
      project_id: projectId,
      name: dataset.name,
      source_description: dataset.source,
      collected_at: dataset.collectedAt ?? null,
      imported_at: dataset.importedAt,
      license: dataset.license ?? null,
      units: dataset.units ?? {},
      provenance_notes: dataset.notes ?? "",
      created_by: authData.user.id,
    });
    if (inserted.error) throw new Error("Unable to save dataset provenance before upload: " + inserted.error.message);
  }

  const objectPath =
    projectId + "/" + dataset.id + "/" + globalThis.crypto.randomUUID() + "." + extension;
  const uploaded = await supabase.storage
    .from(RESEARCH_DATASET_BUCKET)
    .upload(objectPath, file, {
      cacheControl: "3600",
      contentType: mimeType,
      upsert: false,
    });

  if (uploaded.error) {
    throw new Error("The dataset record is saved, but the private file upload failed: " + uploaded.error.message);
  }

  const displayName = normalizedDisplayName(file.name);
  const versionWrite = await supabase.rpc("record_research_dataset_version", {
    p_project_id: projectId,
    p_dataset_id: dataset.id,
    p_storage_path: objectPath,
    p_storage_file_name: displayName,
    p_media_type: mimeType,
    p_size_bytes: file.size,
    p_checksum_sha256: checksum,
  });

  const versionRow = (Array.isArray(versionWrite.data)
    ? versionWrite.data[0]
    : versionWrite.data) as Record<string, unknown> | null;

  if (
    versionWrite.error ||
    !versionRow ||
    typeof versionRow.dataset_version_id !== "string" ||
    typeof versionRow.version_number !== "number"
  ) {
    const cleanup = await supabase.storage
      .from(RESEARCH_DATASET_BUCKET)
      .remove([objectPath]);
    const cleanupNote = cleanup.error
      ? " The unregistered upload could not be removed automatically; contact the project administrator before retrying."
      : "";
    throw new Error(
      "The private file was uploaded, but its immutable dataset version could not be recorded." +
      (versionWrite.error ? " " + versionWrite.error.message : "") +
      cleanupNote,
    );
  }

  return {
    storageAttached: true,
    storageFileName: displayName,
    mediaType: mimeType,
    sizeBytes: file.size,
    checksum,
    versionId: versionRow.dataset_version_id,
    versionNumber: versionRow.version_number,
  };
}

export async function downloadResearchDatasetAsset(
  projectId: string,
  datasetId: string,
): Promise<void> {
  requireUuid(projectId, "Research project ID");
  requireUuid(datasetId, "Dataset ID");

  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError) throw new Error("Unable to verify the signed-in account: " + authError.message);
  if (!authData.user) throw new Error("Sign in to download this private research dataset.");

  const metadata = await supabase
    .from("research_datasets")
    .select("storage_bucket, storage_path, storage_file_name, media_type")
    .eq("id", datasetId)
    .eq("project_id", projectId)
    .maybeSingle();

  if (metadata.error) throw new Error("Unable to read dataset access metadata: " + metadata.error.message);
  if (!metadata.data?.storage_path || metadata.data.storage_bucket !== RESEARCH_DATASET_BUCKET) {
    throw new Error("No private file is attached to this dataset.");
  }

  const expectedPrefix = projectId + "/" + datasetId + "/";
  if (!metadata.data.storage_path.startsWith(expectedPrefix) || metadata.data.storage_path.includes("..")) {
    throw new Error("Stored dataset path failed its project-boundary check.");
  }

  const result = await supabase.storage
    .from(RESEARCH_DATASET_BUCKET)
    .download(metadata.data.storage_path);
  if (result.error) throw new Error("Unable to download the private dataset: " + result.error.message);

  const blobUrl = URL.createObjectURL(result.data);
  const anchor = document.createElement("a");
  anchor.href = blobUrl;
  anchor.download = normalizedDisplayName(metadata.data.storage_file_name ?? "research-dataset");
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
}

export async function loadResearchDatasetVersions(
  projectId: string,
  datasetId: string,
): Promise<ResearchDatasetVersionRecord[]> {
  requireUuid(projectId, "Research project ID");
  requireUuid(datasetId, "Dataset ID");

  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError) throw new Error("Unable to verify the signed-in account: " + authError.message);
  if (!authData.user) throw new Error("Sign in to view private dataset version history.");

  const result = await supabase
    .from("research_dataset_versions")
    .select("id, project_id, dataset_id, version_number, storage_file_name, media_type, size_bytes, checksum_sha256, created_at")
    .eq("project_id", projectId)
    .eq("dataset_id", datasetId)
    .order("version_number", { ascending: false });

  if (result.error) throw new Error("Unable to load dataset version history: " + result.error.message);

  return ((result.data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    id: typeof row.id === "string" ? row.id : "",
    projectId: typeof row.project_id === "string" ? row.project_id : "",
    datasetId: typeof row.dataset_id === "string" ? row.dataset_id : "",
    versionNumber: typeof row.version_number === "number" ? row.version_number : 0,
    storageFileName: typeof row.storage_file_name === "string" ? row.storage_file_name : "Dataset file",
    mediaType: typeof row.media_type === "string" ? row.media_type : "application/octet-stream",
    sizeBytes: typeof row.size_bytes === "number" ? row.size_bytes : 0,
    checksumSha256: typeof row.checksum_sha256 === "string" ? row.checksum_sha256 : "",
    createdAt: typeof row.created_at === "string" ? row.created_at : "",
  }));
}

export async function loadResearchDatasetIntegrityChecks(
  projectId: string,
  datasetId: string,
): Promise<ResearchDatasetIntegrityCheckRecord[]> {
  requireUuid(projectId, "Research project ID");
  requireUuid(datasetId, "Dataset ID");

  const result = await supabase
    .from("research_dataset_integrity_checks")
    .select("version_id, expected_checksum_sha256, computed_checksum_sha256, verification_status, byte_size, verified_at")
    .eq("project_id", projectId)
    .eq("dataset_id", datasetId)
    .order("verified_at", { ascending: false });

  if (result.error) throw new Error("Unable to load checksum-verification history: " + result.error.message);

  return ((result.data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    versionId: typeof row.version_id === "string" ? row.version_id : "",
    expectedChecksum: typeof row.expected_checksum_sha256 === "string" ? row.expected_checksum_sha256 : "",
    computedChecksum: typeof row.computed_checksum_sha256 === "string" ? row.computed_checksum_sha256 : "",
    status: row.verification_status === "verified" ? "verified" : "mismatch",
    byteSize: typeof row.byte_size === "number" ? row.byte_size : 0,
    verifiedAt: typeof row.verified_at === "string" ? row.verified_at : "",
  }));
}

export async function downloadResearchDatasetVersion(
  projectId: string,
  versionId: string,
): Promise<void> {
  requireUuid(projectId, "Research project ID");
  requireUuid(versionId, "Dataset version ID");

  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError) throw new Error("Unable to verify the signed-in account: " + authError.message);
  if (!authData.user) throw new Error("Sign in to download this private dataset version.");

  const metadata = await supabase
    .from("research_dataset_versions")
    .select("dataset_id, storage_bucket, storage_path, storage_file_name")
    .eq("id", versionId)
    .eq("project_id", projectId)
    .maybeSingle();

  if (metadata.error) throw new Error("Unable to read dataset version access metadata: " + metadata.error.message);
  if (!metadata.data || metadata.data.storage_bucket !== RESEARCH_DATASET_BUCKET) {
    throw new Error("This dataset version is unavailable to the current account.");
  }

  const expectedPrefix = projectId + "/" + metadata.data.dataset_id + "/";
  if (!metadata.data.storage_path.startsWith(expectedPrefix) || metadata.data.storage_path.includes("..")) {
    throw new Error("Stored dataset version path failed its project-boundary check.");
  }

  const result = await supabase.storage
    .from(RESEARCH_DATASET_BUCKET)
    .download(metadata.data.storage_path);
  if (result.error) throw new Error("Unable to download the private dataset version: " + result.error.message);

  const blobUrl = URL.createObjectURL(result.data);
  const anchor = document.createElement("a");
  anchor.href = blobUrl;
  anchor.download = normalizedDisplayName(metadata.data.storage_file_name ?? "research-dataset");
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
}

export async function verifyResearchDatasetVersionIntegrity(
  versionId: string,
): Promise<ResearchDatasetIntegrityResult> {
  requireUuid(versionId, "Dataset version ID");

  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw new Error("Unable to read the current session: " + sessionError.message);
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) throw new Error("Sign in before verifying a dataset file.");

  const response = await fetch("/api/research/datasets/verify-checksum", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + accessToken,
    },
    body: JSON.stringify({ versionId }),
  });

  const body = (await response.json().catch(() => ({}))) as Partial<ResearchDatasetIntegrityResult> & { error?: string };
  if (!response.ok) {
    throw new Error(body.error || "The server could not verify this dataset version.");
  }
  if (
    (body.status !== "verified" && body.status !== "mismatch") ||
    typeof body.expectedChecksum !== "string" ||
    typeof body.computedChecksum !== "string" ||
    typeof body.byteSize !== "number" ||
    typeof body.verifiedAt !== "string"
  ) {
    throw new Error("The integrity verification service returned an invalid response.");
  }
  return body as ResearchDatasetIntegrityResult;
}
