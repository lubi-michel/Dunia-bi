import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { AnalysisPlan, AnalysisResult } from "@/types/contracts";

export interface AnalysisHistoryEntry {
  id: string;
  question: string;
  datasetId: string;
  datasetName: string;
  plan: AnalysisPlan;
  result: AnalysisResult;
  createdAt: string;
}

interface AnalysisState {
  question: string;
  plan: AnalysisPlan | null;
  result: AnalysisResult | null;
  history: AnalysisHistoryEntry[];
  setQuestion: (question: string) => void;
  setPlan: (plan: AnalysisPlan | null) => void;
  setResult: (result: AnalysisResult | null) => void;
  pushHistory: (entry: AnalysisHistoryEntry) => void;
  loadHistoryEntry: (id: string) => void;
  clearHistory: () => void;
}

const MAX_HISTORY = 30;

export const useAnalysisStore = create<AnalysisState>()(
  persist(
    (set, get) => ({
      question: "",
      plan: null,
      result: null,
      history: [],

      setQuestion: (question) => set({ question }),
      setPlan: (plan) => set({ plan }),
      setResult: (result) => set({ result }),

      pushHistory: (entry) =>
        set({ history: [entry, ...get().history].slice(0, MAX_HISTORY) }),

      loadHistoryEntry: (id) => {
        const entry = get().history.find((h) => h.id === id);
        if (!entry) return;
        set({ question: entry.question, plan: entry.plan, result: entry.result });
      },

      clearHistory: () => set({ history: [] }),
    }),
    { name: "dunia-analysis" },
  ),
);
