import { createHash, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_DATASET_BYTES = 50 * 1024 * 1024;
const MAX_REQUEST_BYTES = 2048;
const MAX_ACCESS_TOKEN_LENGTH = 8192;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type DatasetVersionRow = {
  project_id: string;
  dataset_id: string;
  storage_bucket: string;
  storage_path: string;
  size_bytes: number;
  checksum_sha256: string;
};

async function readLimitedBody(request: Request): Promise<string | null> {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BYTES) return null;

  const reader = request.body?.getReader();
  if (!reader) return "";

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_REQUEST_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(combined);
}

export async function POST(request: Request) {
  const authorization = request.headers.get("authorization") ?? "";
  const accessToken = authorization.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (!accessToken || accessToken.length > MAX_ACCESS_TOKEN_LENGTH) {
    return Response.json({ error: "Sign in before verifying a dataset file." }, { status: 401 });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!supabaseUrl || !anonKey) {
    return Response.json({ error: "Supabase is not configured for this environment." }, { status: 503 });
  }
  if (!serviceRoleKey) {
    return Response.json(
      { error: "Server-side integrity logging is not configured. Add SUPABASE_SERVICE_ROLE_KEY as a server-only environment variable." },
      { status: 503 },
    );
  }

  const rawBody = await readLimitedBody(request);
  if (rawBody === null) {
    return Response.json({ error: "The checksum verification request is too large." }, { status: 413 });
  }

  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return Response.json({ error: "A valid JSON request body is required." }, { status: 400 });
  }
  const versionId =
    body && typeof body === "object"
      ? (body as Record<string, unknown>).versionId
      : null;
  if (typeof versionId !== "string" || !UUID_PATTERN.test(versionId)) {
    return Response.json({ error: "A valid dataset version ID is required." }, { status: 400 });
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: "Bearer " + accessToken } },
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser(accessToken);
  if (authError || !authData.user) {
    return Response.json({ error: "Your LabMind session is invalid or expired. Sign in again." }, { status: 401 });
  }

  // This RLS-scoped lookup proves that the requester can see the requested
  // version before any privileged server client is used.
  const versionResult = await userClient
    .from("research_dataset_versions")
    .select("project_id, dataset_id, storage_bucket, storage_path, size_bytes, checksum_sha256")
    .eq("id", versionId)
    .maybeSingle();
  if (versionResult.error) {
    return Response.json({ error: "Unable to read dataset version access metadata: " + versionResult.error.message }, { status: 400 });
  }
  const version = versionResult.data as DatasetVersionRow | null;
  if (!version) {
    return Response.json({ error: "This dataset version is not available to the signed-in project collaborator." }, { status: 404 });
  }

  const expectedPrefix = version.project_id + "/" + version.dataset_id + "/";
  if (
    version.storage_bucket !== "labmind-research-private" ||
    !version.storage_path.startsWith(expectedPrefix) ||
    version.storage_path.includes("..") ||
    !/^[a-f0-9]{64}$/i.test(version.checksum_sha256) ||
    version.size_bytes < 1 ||
    version.size_bytes > MAX_DATASET_BYTES
  ) {
    return Response.json({ error: "Stored dataset version metadata failed integrity-boundary validation." }, { status: 409 });
  }

  // Download through the user's own token so Storage RLS remains authoritative.
  const fileResult = await userClient.storage
    .from("labmind-research-private")
    .download(version.storage_path);
  if (fileResult.error) {
    return Response.json({ error: "Unable to read the private dataset object: " + fileResult.error.message }, { status: 400 });
  }

  if (fileResult.data.size > MAX_DATASET_BYTES) {
    return Response.json({ error: "The downloaded object exceeds the supported verification size." }, { status: 413 });
  }

  const bytes = Buffer.from(await fileResult.data.arrayBuffer());
  if (bytes.byteLength > MAX_DATASET_BYTES) {
    return Response.json({ error: "The downloaded object exceeds the supported verification size." }, { status: 413 });
  }

  const computedChecksum = createHash("sha256").update(bytes).digest("hex");
  const expectedChecksum = version.checksum_sha256.toLowerCase();
  const checksumMatches = timingSafeEqual(
    Buffer.from(expectedChecksum, "hex"),
    Buffer.from(computedChecksum, "hex"),
  );
  const status = bytes.byteLength === version.size_bytes && checksumMatches
    ? "verified"
    : "mismatch";
  const verifiedAt = new Date().toISOString();

  // Only this server route holds the service-role key. The caller's identity
  // and project access were validated above; browser code cannot write checks.
  const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });
  const auditWrite = await serviceClient
    .from("research_dataset_integrity_checks")
    .insert({
      project_id: version.project_id,
      dataset_id: version.dataset_id,
      version_id: versionId,
      expected_checksum_sha256: expectedChecksum,
      computed_checksum_sha256: computedChecksum,
      verification_status: status,
      byte_size: bytes.byteLength,
      verified_by: authData.user.id,
      verified_at: verifiedAt,
    });
  if (auditWrite.error) {
    return Response.json({ error: "The checksum was computed, but the immutable integrity result could not be recorded: " + auditWrite.error.message }, { status: 500 });
  }

  return Response.json({
    status,
    expectedChecksum,
    computedChecksum,
    byteSize: bytes.byteLength,
    verifiedAt,
  });
}
