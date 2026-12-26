"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useState,
  type ReactNode,
} from "react";

import {
  computeExpectedOutputs,
  computeNextSrState,
  computeObservedOutputs,
  defaultInputsForExperiment,
  isWorkspaceExperimentId,
  outputsMatch,
} from "@/lib/circuitSimulation";
import type { Experiment } from "@/types/experiment";
import type {
  ActiveFault,
  CircuitWorkspaceAction,
  CircuitWorkspaceSnapshot,
  CircuitWorkspaceState,
} from "@/types/circuitWorkspace";
import { TROUBLESHOOTER_STATE_KEY } from "@/types/circuitWorkspace";
import { isCircuitWorkspaceSnapshot } from "@/lib/circuitHistory";

const HISTORY_LIMIT = 80;

function recompute(
  experiment: Experiment | null,
  inputs: Record<string, number>,
  faults: ActiveFault[],
): Pick<CircuitWorkspaceState, "expectedOutputs" | "observedOutputs"> {
  if (!experiment || !isWorkspaceExperimentId(experiment.id)) {
    return { expectedOutputs: {}, observedOutputs: {} };
  }

  const expectedOutputs = computeExpectedOutputs(experiment.id, inputs);
  const observedOutputs = computeObservedOutputs(
    experiment.id,
    inputs,
    faults,
  );

  return { expectedOutputs, observedOutputs };
}

function createInitialState(): CircuitWorkspaceState {
  return {
    experiment: null,
    inputs: {},
    expectedOutputs: {},
    observedOutputs: {},
    faults: [],
    eventLabel: "Initial state",
  };
}

function circuitWorkspaceReducer(
  state: CircuitWorkspaceState,
  action: CircuitWorkspaceAction,
): CircuitWorkspaceState {
  switch (action.type) {
    case "INIT": {
      const inputs = { ...action.inputs };
      const faults: ActiveFault[] = [];

      return {
        experiment: action.experiment,
        inputs,
        faults,
        eventLabel: "Initial circuit state",
        ...recompute(action.experiment, inputs, faults),
      };
    }

    case "RESTORE_SNAPSHOT": {
      if (
        state.experiment?.id !== action.snapshot.experimentId ||
        !state.experiment
      ) {
        return state;
      }

      const inputs = { ...action.snapshot.inputs };
      const faults = action.snapshot.faults.map((fault) => ({ ...fault }));

      return {
        ...state,
        inputs,
        faults,
        eventLabel: "Restored saved circuit state",
        ...recompute(state.experiment, inputs, faults),
      };
    }

    case "SET_INPUT": {
      const normalizedValue = action.value === 1 ? 1 : 0;
      const inputs = {
        ...state.inputs,
        [action.name]: normalizedValue,
      };

      if (
        state.experiment?.id === "sr-flip-flop" &&
        (action.name === "S" || action.name === "R")
      ) {
        const currentQ = state.inputs.__Q === 1 ? 1 : 0;
        const s = inputs.S === 1 ? 1 : 0;
        const r = inputs.R === 1 ? 1 : 0;
        inputs.__Q = computeNextSrState(currentQ, s, r);
      }

      if (state.inputs[action.name] === normalizedValue) {
        return state;
      }

      return {
        ...state,
        inputs,
        eventLabel: `${action.name} switched ${normalizedValue === 1 ? "ON" : "OFF"}`,
        ...recompute(state.experiment, inputs, state.faults),
      };
    }

    case "TOGGLE_FAULT": {
      const exists = state.faults.some((fault) => fault.id === action.fault.id);
      const faults = exists
        ? state.faults.filter((fault) => fault.id !== action.fault.id)
        : [...state.faults, action.fault];

      return {
        ...state,
        faults,
        eventLabel: exists
          ? `Fault removed · ${action.fault.target}`
          : `Fault injected · ${action.fault.target}`,
        ...recompute(state.experiment, state.inputs, faults),
      };
    }

    case "CLEAR_FAULTS":
      if (state.faults.length === 0) return state;
      return {
        ...state,
        faults: [],
        eventLabel: "All injected faults cleared",
        ...recompute(state.experiment, state.inputs, []),
      };

    case "RESET": {
      if (
        !state.experiment ||
        !isWorkspaceExperimentId(state.experiment.id)
      ) {
        return state;
      }

      const inputs = defaultInputsForExperiment(state.experiment.id);
      const faults: ActiveFault[] = [];

      return {
        ...state,
        inputs,
        faults,
        eventLabel: "Circuit reset to default state",
        ...recompute(state.experiment, inputs, faults),
      };
    }

    default:
      return state;
  }
}

interface CircuitWorkspaceContextValue extends CircuitWorkspaceState {
  setInput: (name: string, value: number) => void;
  toggleFault: (fault: ActiveFault) => void;
  clearFaults: () => void;
  reset: () => void;
  allOutputsPass: boolean;
  outputNames: string[];
  inputNames: string[];
  saveTroubleshooterSnapshot: () => void;
  history: CircuitWorkspaceSnapshot[];
  selectedHistoryIndex: number | null;
  displayInputs: Record<string, number>;
  displayOutputs: Record<string, number>;
  selectHistoryFrame: (index: number | null) => void;
}

const CircuitWorkspaceContext =
  createContext<CircuitWorkspaceContextValue | null>(null);

interface CircuitWorkspaceProviderProps {
  experiment: Experiment;
  children: ReactNode;
}

export function CircuitWorkspaceProvider({
  experiment,
  children,
}: CircuitWorkspaceProviderProps) {
  const [state, dispatch] = useReducer(
    circuitWorkspaceReducer,
    undefined,
    () => {
      const base = createInitialState();

      if (!isWorkspaceExperimentId(experiment.id)) {
        return { ...base, experiment };
      }

      const inputs = defaultInputsForExperiment(experiment.id);
      const faults: ActiveFault[] = [];

      return {
        experiment,
        inputs,
        faults,
        eventLabel: "Initial circuit state",
        ...recompute(experiment, inputs, faults),
      };
    },
  );
  const [history, setHistory] = useState<CircuitWorkspaceSnapshot[]>([]);
  const [historyHydrated, setHistoryHydrated] = useState(false);
  const [selectedHistoryIndex, setSelectedHistoryIndex] = useState<number | null>(null);

  const historyStorageKey = `labmind.circuit-history.v1:${experiment.id}`;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const saved = window.localStorage.getItem(historyStorageKey);
        if (saved) {
          const parsed: unknown = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            const restoredHistory = parsed
              .filter(isCircuitWorkspaceSnapshot)
              .filter((snapshot) => snapshot.experimentId === experiment.id)
              .slice(-HISTORY_LIMIT);

            setHistory(restoredHistory);
            const latestSnapshot = restoredHistory[restoredHistory.length - 1];
            if (latestSnapshot) {
              dispatch({
                type: "RESTORE_SNAPSHOT",
                snapshot: latestSnapshot,
              });
            }
          }
        }
      } catch {
        // Keep the live circuit usable even when local storage is unavailable.
      } finally {
        setHistoryHydrated(true);
      }
    }, 0);

    return () => window.clearTimeout(timer);
  }, [experiment.id, historyStorageKey]);
  useEffect(() => {
    if (!historyHydrated || state.experiment?.id !== experiment.id) return;

    const snapshot: CircuitWorkspaceSnapshot = {
      id: window.crypto.randomUUID(),
      experimentId: experiment.id,
      inputs: { ...state.inputs },
      expectedOutputs: { ...state.expectedOutputs },
      observedOutputs: { ...state.observedOutputs },
      faults: state.faults.map((fault) => ({ ...fault })),
      timestamp: new Date().toISOString(),
      eventLabel: state.eventLabel,
    };

    const timer = window.setTimeout(() => {
      setHistory((current) => {
        const last = current[current.length - 1];
        if (
          last &&
          last.experimentId === snapshot.experimentId &&
          JSON.stringify(last.inputs) === JSON.stringify(snapshot.inputs) &&
          JSON.stringify(last.expectedOutputs) === JSON.stringify(snapshot.expectedOutputs) &&
          JSON.stringify(last.observedOutputs) === JSON.stringify(snapshot.observedOutputs) &&
          JSON.stringify(last.faults) === JSON.stringify(snapshot.faults)
        ) {
          return current;
        }

        return [...current, snapshot].slice(-HISTORY_LIMIT);
      });
    }, 0);

    return () => window.clearTimeout(timer);
  }, [experiment.id, historyHydrated, state]);
  useEffect(() => {
    if (!historyHydrated) return;
    try {
      window.localStorage.setItem(historyStorageKey, JSON.stringify(history));
    } catch {
      // The state timeline remains available for the current session.
    }
  }, [history, historyHydrated, historyStorageKey]);

  const inputNames = experiment.truthTableSpec.inputs;
  const outputNames = experiment.truthTableSpec.outputs;

  const setInput = useCallback((name: string, value: number) => {
    setSelectedHistoryIndex(null);
    dispatch({ type: "SET_INPUT", name, value });
  }, []);

  const toggleFault = useCallback((fault: ActiveFault) => {
    setSelectedHistoryIndex(null);
    dispatch({ type: "TOGGLE_FAULT", fault });
  }, []);

  const clearFaults = useCallback(() => {
    setSelectedHistoryIndex(null);
    dispatch({ type: "CLEAR_FAULTS" });
  }, []);

  const reset = useCallback(() => {
    setSelectedHistoryIndex(null);
    dispatch({ type: "RESET" });
  }, []);

  const selectHistoryFrame = useCallback((index: number | null) => {
    if (index === null) {
      setSelectedHistoryIndex(null);
      return;
    }
    setSelectedHistoryIndex(Math.max(0, Math.min(index, history.length - 1)));
  }, [history.length]);

  const selectedSnapshot =
    selectedHistoryIndex === null ? null : history[selectedHistoryIndex] ?? null;
  const displayInputs = selectedSnapshot?.inputs ?? state.inputs;
  const displayOutputs = selectedSnapshot?.observedOutputs ?? state.observedOutputs;

  const allOutputsPass = useMemo(
    () =>
      outputsMatch(
        state.expectedOutputs,
        state.observedOutputs,
        outputNames,
      ),
    [state.expectedOutputs, state.observedOutputs, outputNames],
  );

  const saveTroubleshooterSnapshot = useCallback(() => {
    if (!state.experiment) return;

    const snapshot: CircuitWorkspaceSnapshot = {
      id: window.crypto.randomUUID(),
      experimentId: state.experiment.id,
      inputs: state.inputs,
      expectedOutputs: state.expectedOutputs,
      observedOutputs: state.observedOutputs,
      faults: state.faults,
      timestamp: new Date().toISOString(),
      eventLabel: state.eventLabel,
    };

    try {
      sessionStorage.setItem(
        TROUBLESHOOTER_STATE_KEY,
        JSON.stringify(snapshot),
      );
    } catch {
      /* sessionStorage unavailable */
    }
  }, [state]);

  const value = useMemo(
    (): CircuitWorkspaceContextValue => ({
      ...state,
      setInput,
      toggleFault,
      clearFaults,
      reset,
      allOutputsPass,
      outputNames,
      inputNames,
      saveTroubleshooterSnapshot,
      history,
      selectedHistoryIndex,
      displayInputs,
      displayOutputs,
      selectHistoryFrame,
    }),
    [
      state,
      setInput,
      toggleFault,
      clearFaults,
      reset,
      allOutputsPass,
      outputNames,
      inputNames,
      saveTroubleshooterSnapshot,
      history,
      selectedHistoryIndex,
      displayInputs,
      displayOutputs,
      selectHistoryFrame,
    ],
  );

  return (
    <CircuitWorkspaceContext.Provider value={value}>
      {children}
    </CircuitWorkspaceContext.Provider>
  );
}

export function useCircuitWorkspace(): CircuitWorkspaceContextValue {
  const ctx = useContext(CircuitWorkspaceContext);

  if (!ctx) {
    throw new Error(
      "useCircuitWorkspace must be used within CircuitWorkspaceProvider",
    );
  }

  return ctx;
}
