import { create } from "zustand";
import { engine } from "@/services/engine";
import type { Dashboard, DashboardSummary, WidgetConfig } from "@/types/contracts";

interface DashboardsState {
  summaries: DashboardSummary[];
  current: Dashboard | null;
  loading: boolean;
  saving: boolean;
  dirty: boolean;
  error: string | null;

  loadSummaries: () => Promise<void>;
  open: (dashboardId: string) => Promise<void>;
  create: (name: string) => Promise<Dashboard>;
  save: () => Promise<void>;
  rename: (name: string) => void;
  close: () => void;
  remove: (dashboardId: string) => Promise<void>;

  addWidget: (widget: WidgetConfig) => void;
  updateWidget: (widgetId: string, patch: Partial<WidgetConfig>) => void;
  removeWidget: (widgetId: string) => void;
  duplicateWidget: (widgetId: string) => void;
  setLayouts: (widgets: WidgetConfig[]) => void;
}

export const useDashboardsStore = create<DashboardsState>((set, get) => ({
  summaries: [],
  current: null,
  loading: false,
  saving: false,
  dirty: false,
  error: null,

  loadSummaries: async () => {
    set({ loading: true, error: null });
    try {
      set({ summaries: await engine.listDashboards() });
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    } finally {
      set({ loading: false });
    }
  },

  open: async (dashboardId) => {
    set({ loading: true, error: null });
    try {
      const dashboard = await engine.getDashboard(dashboardId);
      set({ current: dashboard, dirty: false });
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    } finally {
      set({ loading: false });
    }
  },

  create: async (name) => {
    const dashboard = await engine.createDashboard(name);
    set({ current: dashboard, dirty: false });
    await get().loadSummaries();
    return dashboard;
  },

  save: async () => {
    const { current } = get();
    if (!current) return;
    set({ saving: true, error: null });
    try {
      const saved = await engine.saveDashboard(
        current.dashboard_id,
        current.name,
        current.widgets,
      );
      set({ current: saved, dirty: false });
      await get().loadSummaries();
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    } finally {
      set({ saving: false });
    }
  },

  rename: (name) => {
    const { current } = get();
    if (!current) return;
    set({ current: { ...current, name }, dirty: true });
  },

  close: () => set({ current: null, dirty: false }),

  remove: async (dashboardId) => {
    try {
      await engine.deleteDashboard(dashboardId);
      const { current } = get();
      if (current?.dashboard_id === dashboardId) set({ current: null });
      await get().loadSummaries();
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  addWidget: (widget) => {
    const { current } = get();
    if (!current) return;
    set({ current: { ...current, widgets: [...current.widgets, widget] }, dirty: true });
  },

  updateWidget: (widgetId, patch) => {
    const { current } = get();
    if (!current) return;
    set({
      current: {
        ...current,
        widgets: current.widgets.map((w) =>
          w.widget_id === widgetId
            ? { ...w, ...patch, query: patch.query ?? w.query, appearance: patch.appearance ?? w.appearance, layout: patch.layout ?? w.layout }
            : w,
        ),
      },
      dirty: true,
    });
  },

  removeWidget: (widgetId) => {
    const { current } = get();
    if (!current) return;
    set({
      current: { ...current, widgets: current.widgets.filter((w) => w.widget_id !== widgetId) },
      dirty: true,
    });
  },

  duplicateWidget: (widgetId) => {
    const { current } = get();
    if (!current) return;
    const source = current.widgets.find((w) => w.widget_id === widgetId);
    if (!source) return;
    const copy: WidgetConfig = {
      ...source,
      widget_id: `wgt_${Math.random().toString(36).slice(2, 10)}`,
      title: `${source.title} (copie)`,
      layout: { ...source.layout, y: source.layout.y + source.layout.h },
    };
    set({ current: { ...current, widgets: [...current.widgets, copy] }, dirty: true });
  },

  setLayouts: (widgets) => {
    const { current } = get();
    if (!current) return;
    set({ current: { ...current, widgets }, dirty: true });
  },
}));
