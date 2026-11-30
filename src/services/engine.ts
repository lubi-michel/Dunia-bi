/**
 * Passerelle vers le moteur local.
 *
 * - Dans Tauri : le noyau Rust lance le moteur et expose l'URL + le jeton via
 *   la commande `get_engine_info`.
 * - Dans le navigateur (dev) : le moteur tourne sur http://127.0.0.1:8747
 *   démarré manuellement sans jeton.
 */

import { invoke } from "@tauri-apps/api/core";
import type {
  AIStatus,
  AnalysisPlan,
  AnalysisResult,
  AITestResponse,
  Dashboard,
  DashboardSummary,
  DatasetMeta,
  DatasetPreview,
  EngineHealth,
  EngineInfo,
  ExplainResponse,
  PlanGenerationResponse,
  Row,
  ValidationIssue,
} from "@/types/contracts";

export class EngineError extends Error {
  issues: ValidationIssue[] = [];

  constructor(message: string, issues: ValidationIssue[] = []) {
    super(message);
    this.name = "EngineError";
    this.issues = issues;
  }
}

let engineInfoCache: EngineInfo | null = null;

export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function resolveEngine(): Promise<EngineInfo> {
  if (engineInfoCache) return engineInfoCache;
  if (isTauri()) {
    engineInfoCache = await invoke<EngineInfo>("get_engine_info");
  } else {
    // Mode navigateur : URL relative -> même origine, forwards par le proxy
    // Vite vers le moteur local (fonctionne aussi dans le panneau de preview).
    engineInfoCache = {
      url: (import.meta.env.VITE_ENGINE_URL as string | undefined) ?? "",
      token: null,
    };
  }
  return engineInfoCache;
}

/** Permet à l'UI de signaler un moteur injoignable sans planter. */
export function resetEngineCache() {
  engineInfoCache = null;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { url, token } = await resolveEngine();
  let response: Response;
  try {
    response = await fetch(`${url}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { "X-Dunia-Token": token } : {}),
        ...(init.headers ?? {}),
      },
    });
  } catch {
    throw new EngineError(
      "Moteur local injoignable. Vérifiez que le service tourne sur " + url,
    );
  }
  if (!response.ok) {
    let message = `Erreur ${response.status}`;
    let issues: ValidationIssue[] = [];
    try {
      const body = await response.json();
      const detail = body.detail ?? body;
      if (typeof detail === "string") message = detail;
      else if (detail?.message) {
        message = detail.message;
        if (Array.isArray(detail.issues)) issues = detail.issues;
      }
    } catch {
      /* corps non JSON */
    }
    throw new EngineError(message, issues);
  }
  return response.json() as Promise<T>;
}

const json = (body: unknown): RequestInit => ({
  method: "POST",
  body: JSON.stringify(body),
});

export const engine = {
  health: () => request<EngineHealth>("/api/v1/health"),

  // Data Service
  listDatasets: () => request<DatasetMeta[]>("/api/v1/datasets"),
  importDataset: (payload: {
    name: string;
    filename: string;
    csv_base64: string;
    sync_interval_seconds?: number;
  }) => request<DatasetMeta>("/api/v1/datasets/import", json(payload)),
  syncDataset: (id: string) => request<DatasetMeta>(`/api/v1/datasets/${id}/sync`, { method: "POST" }),
  deleteDataset: (id: string) =>
    request<{ deleted: string }>(`/api/v1/datasets/${id}`, { method: "DELETE" }),
  previewDataset: (id: string, limit = 50) =>
    request<DatasetPreview>(`/api/v1/datasets/${id}/preview?limit=${limit}`),

  // Analyse
  catalog: () =>
    request<{
      operations: Record<string, string>;
      agg_functions: string[];
      filter_operators: string[];
      time_grains: string[];
    }>("/api/v1/analyze/catalog"),
  executePlan: (plan: AnalysisPlan) =>
    request<AnalysisResult>("/api/v1/analyze/execute", json({ plan })),

  // Intelligence artificielle
  aiStatus: () => request<AIStatus>("/api/v1/ai/status"),
  aiSwitchProvider: (provider: "groq" | "ollama") =>
    request<AIStatus>("/api/v1/ai/provider", json({ provider })),
  aiTest: () => request<AITestResponse>("/api/v1/ai/test"),
  generatePlan: (question: string, datasetId: string) =>
    request<PlanGenerationResponse>("/api/v1/ai/plan", json({ question, dataset_id: datasetId })),
  explain: (payload: {
    question: string;
    plan: AnalysisPlan;
    result_summary: Record<string, unknown>;
  }) => request<ExplainResponse>("/api/v1/ai/explain", json(payload)),

  // Workspace
  listDashboards: () => request<DashboardSummary[]>("/api/v1/workspaces"),
  getDashboard: (id: string) => request<Dashboard>(`/api/v1/workspaces/${id}`),
  createDashboard: (name: string, widgets = []) =>
    request<Dashboard>("/api/v1/workspaces", json({ name, widgets })),
  saveDashboard: (id: string, name: string, widgets: Dashboard["widgets"]) =>
    request<Dashboard>(`/api/v1/workspaces/${id}`, {
      method: "PUT",
      body: JSON.stringify({ name, widgets }),
    }),
  deleteDashboard: (id: string) =>
    request<{ deleted: string }>(`/api/v1/workspaces/${id}`, { method: "DELETE" }),
};

/** Résumé compact des résultats envoyé au LLM pour l'explication. */
export function summarizeResult(result: AnalysisResult, maxRows = 10): Record<string, unknown> {
  return {
    columns: result.columns,
    column_types: result.column_types,
    row_count: result.meta.row_count,
    truncated: result.meta.truncated,
    sample_rows: result.rows.slice(0, maxRows) as Row[],
  };
}
