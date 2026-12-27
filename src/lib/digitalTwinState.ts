export interface ExperimentRunSnapshot {
  id: string;
  runNumber: number;
  recordedAt: string;
  parameters: Record<string, number>;
  outputs: Array<{
    label: string;
    value: string;
    detail?: string;
  }>;
  classification: "calculated" | "estimated";
  caveat: string;
}

export function isExperimentRunSnapshot(
  value: unknown,
): value is ExperimentRunSnapshot {
  if (!value || typeof value !== "object") return false;

  const candidate = value as Record<string, unknown>;
  const parameters = candidate.parameters;
  const outputs = candidate.outputs;

  if (
    typeof candidate.id !== "string" ||
    typeof candidate.runNumber !== "number" ||
    !Number.isFinite(candidate.runNumber) ||
    typeof candidate.recordedAt !== "string" ||
    !parameters ||
    typeof parameters !== "object" ||
    Array.isArray(parameters) ||
    !Array.isArray(outputs) ||
    (candidate.classification !== "calculated" &&
      candidate.classification !== "estimated") ||
    typeof candidate.caveat !== "string"
  ) {
    return false;
  }

  if (
    !Object.values(parameters as Record<string, unknown>).every(
      (parameter) =>
        typeof parameter === "number" && Number.isFinite(parameter),
    )
  ) {
    return false;
  }

  return outputs.every(
    (output: unknown) =>
      Boolean(output) &&
      typeof output === "object" &&
      typeof (output as Record<string, unknown>).label === "string" &&
      typeof (output as Record<string, unknown>).value === "string",
  );
}
