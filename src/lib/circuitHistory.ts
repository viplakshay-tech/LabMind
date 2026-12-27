import type {
  ActiveFault,
  CircuitWorkspaceSnapshot,
} from "@/types/circuitWorkspace";

function isNumericRecord(value: unknown): value is Record<string, number> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  return Object.values(value as Record<string, unknown>).every(
    (item) => typeof item === "number" && Number.isFinite(item),
  );
}

export function isCircuitWorkspaceSnapshot(
  value: unknown,
): value is CircuitWorkspaceSnapshot {
  if (!value || typeof value !== "object") return false;

  const snapshot = value as Partial<CircuitWorkspaceSnapshot>;
  const isFault = (fault: unknown): fault is ActiveFault => {
    if (!fault || typeof fault !== "object") return false;

    const candidate = fault as Partial<ActiveFault>;
    return (
      typeof candidate.id === "string" &&
      typeof candidate.target === "string" &&
      (candidate.kind === "FLOATING_INPUT" ||
        candidate.kind === "OUTPUT_STUCK_LOW" ||
        candidate.kind === "OUTPUT_STUCK_HIGH")
    );
  };

  return (
    (snapshot.id === undefined || typeof snapshot.id === "string") &&
    typeof snapshot.experimentId === "string" &&
    typeof snapshot.timestamp === "string" &&
    isNumericRecord(snapshot.inputs) &&
    isNumericRecord(snapshot.expectedOutputs) &&
    isNumericRecord(snapshot.observedOutputs) &&
    Array.isArray(snapshot.faults) &&
    snapshot.faults.every(isFault) &&
    (snapshot.eventLabel === undefined ||
      typeof snapshot.eventLabel === "string")
  );
}
