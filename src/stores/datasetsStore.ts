import { create } from "zustand";
import { engine, EngineError } from "@/services/engine";
import type { DatasetMeta } from "@/types/contracts";

interface DatasetsState {
  datasets: DatasetMeta[];
  loading: boolean;
  error: string | null;
  load: () => Promise<void>;
  importCsv: (name: string, filename: string, csvBase64: string) => Promise<DatasetMeta>;
  sync: (datasetId: string) => Promise<void>;
  remove: (datasetId: string) => Promise<void>;
  clearError: () => void;
}

export const useDatasetsStore = create<DatasetsState>((set, get) => ({
  datasets: [],
  loading: false,
  error: null,

  load: async () => {
    set({ loading: true, error: null });
    try {
      set({ datasets: await engine.listDatasets() });
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    } finally {
      set({ loading: false });
    }
  },

  importCsv: async (name, filename, csvBase64) => {
    set({ error: null });
    try {
      const meta = await engine.importDataset({ name, filename, csv_base64: csvBase64 });
      set({ datasets: [...get().datasets.filter((d) => d.dataset_id !== meta.dataset_id), meta] });
      return meta;
    } catch (error) {
      const message = error instanceof EngineError ? error.message : String(error);
      set({ error: message });
      throw error;
    }
  },

  sync: async (datasetId) => {
    set({ error: null });
    try {
      const updated = await engine.syncDataset(datasetId);
      set({ datasets: get().datasets.map((d) => (d.dataset_id === datasetId ? updated : d)) });
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
      await get().load();
      throw error;
    }
  },

  remove: async (datasetId) => {
    set({ error: null });
    try {
      await engine.deleteDataset(datasetId);
      set({ datasets: get().datasets.filter((d) => d.dataset_id !== datasetId) });
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  clearError: () => set({ error: null }),
}));
