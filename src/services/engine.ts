/**
 * Passerelle vers le moteur local.
 *
 * - Dans Tauri : le noyau Rust lance le moteur et expose l'URL + le jeton via
 *   la commande `get_engine_info`.
 * - Dans le navigateur (dev) : le moteur est démarré automatiquement par Vite
 *   (plugin `dunia-engine-local`) sur http://127.0.0.1:8747, sans jeton.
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
  // Mode navigateur : URL relative -> même origine, forwards par le proxy
  // Vite vers le moteur local (fonctionne aussi dans le panneau de preview).
  const direct = sameOrigin();
  if (!isTauri()) {
    engineInfoCache = direct;
    return engineInfoCache;
  }
  try {
    const info = await invoke<EngineInfo>("get_engine_info");
    // Le noyau renvoie une URL vide quand il n'a pas pu démarrer le moteur
    // (ou pendant son démarrage) : l'URL relative reste alors la meilleure
    // chance d'atteindre l'instance servie par Vite.
    if (info?.url) {
      engineInfoCache = info;
      return engineInfoCache;
    }
    console.warn("[engine] le noyau n'a annoncé aucun moteur — repli sur /api (proxy Vite)");
  } catch (exc) {
    console.warn("[engine] get_engine_info indisponible — repli sur /api (proxy Vite)", exc);
  }
  engineInfoCache = direct;
  return engineInfoCache;
}

/** Permet à l'UI de signaler un moteur injoignable sans planter. */
export function resetEngineCache() {
  engineInfoCache = null;
}

// Au tout premier rendu, le moteur peut encore finir de démarrer (surtout en
// mode Tauri, où le noyau annonce l'URL dès le lancement du processus). Sans
// nouvel essai, un simple refus de connexion laissait l'interface sur
// « Hors ligne » jusqu'au rechargement de la page.
const RETRY_DELAYS_MS = [200, 400, 700, 1000, 1500, 2000, 2500, 2500];

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Origine relative : passe par le proxy Vite (dev) au lieu d'une URL absolue. */
function sameOrigin(): EngineInfo {
  return {
    url: (import.meta.env.VITE_ENGINE_URL as string | undefined) ?? "",
    token: null,
  };
}

async function send(path: string, init: RequestInit): Promise<Response> {
  const { url, token } = await resolveEngine();
  return fetch(`${url}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { "X-Dunia-Token": token } : {}),
      ...(init.headers ?? {}),
    },
  });
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response | null = null;
  let lastError: unknown = null;
  // Une écriture réessayée pourrait être appliquée deux fois (import de
  // dataset…) : seuls les appels idempotents bénéficient des nouveaux essais.
  const idempotent = !init.method || init.method === "GET" || init.method === "HEAD";
  const maxAttempts = idempotent ? RETRY_DELAYS_MS.length : 0;

  for (let attempt = 0; attempt <= maxAttempts; attempt += 1) {
    if (attempt > 0) await sleep(RETRY_DELAYS_MS[attempt - 1]);
    try {
      response = await send(path, init);
      break;
    } catch (exc) {
      // Seuls les échecs réseau sont réessayés (moteur pas encore à l'écoute).
      lastError = exc;
    }
  }

  const announced = (await resolveEngine()).url;
  // L'URL fournie par le noyau peut être inutilisable (annonce `:0`, processus
  // mort, port volé) alors que le moteur de dev écoute derrière le proxy Vite.
  if (!response && announced) {
    console.warn(`[engine] ${announced} ne répond pas — repli sur l'origine courante (/api)`);
  }
  if (!response && announced && idempotent) {
    engineInfoCache = sameOrigin();
    for (let attempt = 0; attempt < 3 && !response; attempt += 1) {
      try {
        response = await send(path, init);
      } catch (exc) {
        lastError = exc;
        if (attempt < 2) await sleep(500);
      }
    }
  } else if (!response && announced) {
    // Écriture : on ne rejoue pas ici, mais le prochain appel partira du bon endroit.
    engineInfoCache = sameOrigin();
  }

  if (!response) {
    const { url } = await resolveEngine();
    // L'info moteur a peut-être été résolue trop tôt (noyau Tauri encore en
    // train de démarrer) : on l'oublie pour que le prochain appel la redemande.
    resetEngineCache();
    throw new EngineError(
      `Moteur local injoignable (${url || "origine courante"}). ` +
        "Le service Python est peut-être encore en cours de démarrage." +
        (lastError instanceof Error ? ` (${lastError.message})` : ""),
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
