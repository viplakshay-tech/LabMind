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

export type TwinCoverageKind = "core" | "preview" | "timeline" | "none";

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
      label: "Simulation-linked circuit 3D + 4D state replay",
      shortLabel: "CORE 3D + 4D REPLAY",
      description:
        "The deterministic circuit logic model drives the 3D circuit scene, and recorded input/output states can be replayed over time. This is a software-simulated twin, not a physical hardware connection.",
      has3DRepresentation: true,
      hasTemporalPreview: true,
      simulationLinked: true,
      hardwareConnected: false,
    };
  }

  if (has3DRepresentation) {
    return {
      kind: "preview",
      label: hasTemporalPreview
        ? "Registered 3D preview + temporal workflow preview"
        : "Registered 3D preview",
      shortLabel: hasTemporalPreview ? "3D PREVIEW + TIME" : "3D PREVIEW",
      description: hasTemporalPreview
        ? "The catalogue enables a procedural 3D preview and staged temporal workflow preview. The scene is not necessarily an experiment-specific model; live state synchronization and physical hardware connectivity are not asserted."
        : "The catalogue enables a procedural 3D preview. A temporal workflow preview is not currently enabled for this experiment; the scene is not a validated physical twin.",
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
