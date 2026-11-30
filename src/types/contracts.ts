/**
 * Contrats JSON versionnés — reflet TypeScript de python-engine/dunia_engine/contracts.py
 * (contract_version : 1). Toute modification doit être appliquée des deux côtés.
 */

export type LogicalDType = "number" | "integer" | "string" | "datetime" | "boolean" | "category";
export type DatasetStatus = "available" | "syncing" | "stale" | "error";

export interface ColumnSchema {
  name: string;
  dtype: LogicalDType;
  nullable: boolean;
  missing: number;
  unique: number | null;
  examples: string[];
}

export interface DatasetMeta {
  contract_version: "1";
  dataset_id: string;
  name: string;
  source_type: string;
  format: "parquet" | "csv";
  schema_version: number;
  dataset_version: number;
  sync_interval_seconds: number | null;
  status: DatasetStatus;
  last_successful_sync: string | null;
  row_count: number;
  columns: ColumnSchema[];
  source_filename: string | null;
  error: string | null;
}

export type Row = Record<string, unknown>;

export interface DatasetPreview {
  contract_version: "1";
  dataset_id: string;
  columns: string[];
  column_types: Record<string, LogicalDType>;
  rows: Row[];
  row_count: number;
}

// ------------------------------------------------------------------ Analyse

export type AnalysisOperation =
  | "describe"
  | "filter"
  | "group_aggregate"
  | "kpi"
  | "corr"
  | "trend";

export type AggFunction =
  | "sum"
  | "avg"
  | "min"
  | "max"
  | "count"
  | "count_distinct"
  | "median"
  | "std";

export type FilterOperator =
  | "=="
  | "!="
  | ">"
  | ">="
  | "<"
  | "<="
  | "in"
  | "not_in"
  | "contains"
  | "between"
  | "is_null"
  | "is_not_null";

export type TimeGrain = "day" | "week" | "month" | "quarter" | "year";

export interface FilterCondition {
  column: string;
  operator: FilterOperator;
  value?: unknown;
}

export interface MetricSpec {
  column: string;
  function: AggFunction;
  alias?: string | null;
}

export interface OrderSpec {
  column: string;
  direction: "asc" | "desc";
}

export interface AnalysisPlan {
  contract_version?: "1";
  operation: AnalysisOperation;
  dataset: string;
  columns?: string[] | null;
  filters?: FilterCondition[];
  group_by?: string[];
  metrics?: MetricSpec[];
  order_by?: OrderSpec[];
  date_column?: string | null;
  grain?: TimeGrain | null;
  limit?: number;
}

export interface ValidationIssue {
  field: string;
  message: string;
}

export interface ResultMeta {
  dataset_id: string;
  dataset_version: number;
  plan: AnalysisPlan;
  executed_at: string;
  duration_ms: number;
  row_count: number;
  truncated: boolean;
  /** Aperçu du plan exécuté (affichage uniquement, jamais exécuté) */
  pandas: string | null;
  /** Type de graphique conseillé pour visualiser ce résultat */
  chart_type: WidgetType | null;
}

export interface AnalysisResult {
  contract_version: "1";
  columns: string[];
  column_types: Record<string, LogicalDType>;
  rows: Row[];
  meta: ResultMeta;
}

// ---------------------------------------------------------------------- IA

export interface ProviderInfo {
  name: "groq" | "ollama";
  configured: boolean;
  reachable: boolean;
  model: string | null;
  detail: string | null;
}

export interface AIStatus {
  contract_version: "1";
  active_provider: "groq" | "ollama";
  providers: ProviderInfo[];
}

export interface PlanGenerationResponse {
  contract_version: "1";
  plan: AnalysisPlan;
  rationale: string | null;
  /** Aperçu lisible du code Pandas équivalent au plan (affichage uniquement) */
  pandas: string | null;
  /** Type de graphique conseillé pour visualiser le résultat attendu */
  chart_type: WidgetType | null;
  provider: string;
  model: string;
}

export interface ExplainResponse {
  contract_version: "1";
  explanation: string;
  provider: string;
  model: string;
}

export interface AITestResponse {
  provider: string;
  model: string;
  latency_ms: number;
  answer: string;
}

// --------------------------------------------------------------- Workspace

export type WidgetType =
  | "kpi"
  | "bar"
  | "line"
  | "pie"
  | "donut"
  | "scatter"
  | "table"
  | "heatmap"
  | "histogram";

export interface WidgetQuery {
  operation: AnalysisOperation;
  group_by?: string[];
  metrics?: MetricSpec[];
  filters?: FilterCondition[];
  order_by?: OrderSpec[];
  date_column?: string | null;
  grain?: TimeGrain | null;
  columns?: string[] | null;
  limit?: number;
}

export interface WidgetAppearance {
  mode: "auto" | "manual";
  palette: string[];
  background?: string | null;
  text_color?: string | null;
  axis_color?: string | null;
  grid_color?: string | null;
  series_colors?: Record<string, string>;
  area_opacity?: number;
  show_legend?: boolean;
  show_grid?: boolean;
}

export interface WidgetLayout {
  x: number;
  y: number;
  w: number;
  h: number;
  min_w?: number;
  min_h?: number;
}

export interface WidgetConfig {
  contract_version?: "1";
  widget_id: string;
  title: string;
  type: WidgetType;
  dataset_id: string;
  query: WidgetQuery;
  appearance: WidgetAppearance;
  layout: WidgetLayout;
}

export interface Dashboard {
  contract_version: "1";
  dashboard_id: string;
  name: string;
  widgets: WidgetConfig[];
  created_at: string;
  updated_at: string;
}

export interface DashboardSummary {
  dashboard_id: string;
  name: string;
  widget_count: number;
  updated_at: string;
}

export interface EngineHealth {
  status: string;
  engine_version: string;
  contract_version: string;
  data_dir: string;
}

export interface EngineInfo {
  url: string;
  token?: string | null;
}

export const AGG_FUNCTIONS: AggFunction[] = [
  "sum",
  "avg",
  "min",
  "max",
  "count",
  "count_distinct",
  "median",
  "std",
];

export const FILTER_OPERATORS: FilterOperator[] = [
  "==",
  "!=",
  ">",
  ">=",
  "<",
  "<=",
  "in",
  "not_in",
  "contains",
  "between",
  "is_null",
  "is_not_null",
];

export const TIME_GRAINS: TimeGrain[] = ["day", "week", "month", "quarter", "year"];

export const WIDGET_TYPE_LABELS: Record<WidgetType, string> = {
  kpi: "Carte KPI",
  bar: "Barres",
  line: "Courbe",
  pie: "Camembert",
  donut: "Donut",
  scatter: "Nuage de points",
  table: "Tableau",
  heatmap: "Carte thermique",
  histogram: "Histogramme",
};
