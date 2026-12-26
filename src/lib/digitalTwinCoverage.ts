import type { LabCatalogExperiment } from "@/data/labCatalog";

export const CORE_TWIN_EXPERIMENT_IDS = new Set([
  "logic-gates",
  "half-adder",
  "full-adder",
  "4-1-multiplexer",
  "1-4-demultiplexer",
  "2-4-decoder",
  "4-2-encoder",
  "sr-flip-flop",
]);

export type TwinCoverageKind = "core" | "asset" | "timeline" | "none";

export type TwinCoverage = {
  kind: TwinCoverageKind;
  label: string;
  shortLabel: string;
  description: string;
  has3DRepresentation: boolean;
  hasTemporalPreview: boolean;
  simulationLinked: boolean;
  hardwareConnected: false;
};

type TwinCapabilitySource = Pick<
  LabCatalogExperiment,
  "id" | "catalogStatus" | "capabilities"
>;

export function isCoreTwinExperiment(
  experiment: Pick<LabCatalogExperiment, "id" | "catalogStatus">,
): boolean {
  return (
    CORE_TWIN_EXPERIMENT_IDS.has(experiment.id) ||
    String(experiment.catalogStatus ?? "").trim().toLowerCase() === "core"
  );
}

/**
 * Reports only capabilities explicitly registered for an experiment.
 *
 * A rendered 3D scene or a staged timeline is not automatically a
 * simulation-linked or hardware-connected digital twin.
 */
export function getTwinCoverage(
  experiment: TwinCapabilitySource,
): TwinCoverage {
  const core = isCoreTwinExperiment(experiment);
  const has3DRepresentation =
    core || Boolean(experiment.capabilities?.digitalTwin3D);
  const hasTemporalPreview =
    core || Boolean(experiment.capabilities?.timeline4D);

  if (core) {
    return {
      kind: "core",
      label: "Specialized circuit 3D + temporal preview",
      shortLabel: "CORE 3D + TIME",
      description:
        "The original software-driven circuit workspace is available with a staged temporal preview. It is not synchronized to a physical circuit board.",
      has3DRepresentation: true,
      hasTemporalPreview: true,
      simulationLinked: true,
      hardwareConnected: false,
    };
  }

  if (has3DRepresentation) {
    return {
      kind: "asset",
      label: hasTemporalPreview
        ? "Registered 3D representation + temporal preview"
        : "Registered 3D representation",
      shortLabel: hasTemporalPreview ? "3D + TIME" : "3D AVAILABLE",
      description: hasTemporalPreview
        ? "The catalogue registers 3D and temporal-preview capabilities. Live model-state synchronization and physical hardware connectivity are not asserted."
        : "The catalogue registers a 3D representation. A temporal preview is not currently enabled for this experiment.",
      has3DRepresentation: true,
      hasTemporalPreview,
      simulationLinked: false,
      hardwareConnected: false,
    };
  }

  if (hasTemporalPreview) {
    return {
      kind: "timeline",
      label: "Temporal workflow preview only",
      shortLabel: "TIME ONLY",
      description:
        "A staged workflow preview is available, but this experiment does not currently register a dedicated 3D representation.",
      has3DRepresentation: false,
      hasTemporalPreview: true,
      simulationLinked: false,
      hardwareConnected: false,
    };
  }

  return {
    kind: "none",
    label: "Digital twin capability not enabled",
    shortLabel: "NOT ENABLED",
    description:
      "No 3D representation or temporal-preview capability is registered for this experiment yet. Its lab workspace remains available where separately supported.",
    has3DRepresentation: false,
    hasTemporalPreview: false,
    simulationLinked: false,
    hardwareConnected: false,
  };
}

export function getTwinCoverageLabel(
  experiment: TwinCapabilitySource,
): string {
  return getTwinCoverage(experiment).label;
}
