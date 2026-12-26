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
