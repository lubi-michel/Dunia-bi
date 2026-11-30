"""Contrats JSON versionnés échangés entre le moteur Python et le frontend.

Ces modèles Pydantic constituent la source de vérité côté Python ; le fichier
`src/types/contracts.ts` les reflète côté TypeScript. Toute modification doit
être appliquée des deux côtés (contract_version : 1).
"""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

ContractVersion = Literal["1"]

# ---------------------------------------------------------------------------
# Data Service
# ---------------------------------------------------------------------------

DatasetStatus = Literal["available", "syncing", "stale", "error"]
LogicalDType = Literal["number", "integer", "string", "datetime", "boolean", "category"]


class ColumnSchema(BaseModel):
    name: str
    dtype: LogicalDType
    nullable: bool = True
    missing: int = 0
    unique: int | None = None
    examples: list[str] = Field(default_factory=list)


class DatasetMeta(BaseModel):
    contract_version: ContractVersion = "1"
    dataset_id: str
    name: str
    source_type: str = "csv_file"  # csv_file | postgresql | mysql | sqlite
    format: Literal["parquet", "csv"] = "parquet"
    schema_version: int = 1
    dataset_version: int = 1
    sync_interval_seconds: int | None = None
    status: DatasetStatus = "available"
    last_successful_sync: str | None = None
    row_count: int = 0
    columns: list[ColumnSchema] = Field(default_factory=list)
    source_filename: str | None = None
    error: str | None = None


class DatasetPreview(BaseModel):
    contract_version: ContractVersion = "1"
    dataset_id: str
    columns: list[str]
    column_types: dict[str, LogicalDType]
    rows: list[dict[str, Any]]
    row_count: int


# ---------------------------------------------------------------------------
# Analytics & Intelligence Service — plans d'analyse
# ---------------------------------------------------------------------------

# Type de visualisation : partagé par les réponses IA (chart_type conseillé)
# et par les widgets du dashboard. Défini ici, avant les modèles qui l'utilisent.
WidgetType = Literal[
    "kpi", "bar", "line", "pie", "donut", "scatter", "table", "heatmap", "histogram"
]

AnalysisOperation = Literal[
    "describe", "filter", "group_aggregate", "kpi", "corr", "trend"
]
AggFunction = Literal[
    "sum", "avg", "min", "max", "count", "count_distinct", "median", "std"
]
FilterOperator = Literal[
    "==", "!=", ">", ">=", "<", "<=", "in", "not_in",
    "contains", "between", "is_null", "is_not_null",
]
SortDirection = Literal["asc", "desc"]
TimeGrain = Literal["day", "week", "month", "quarter", "year"]


class FilterCondition(BaseModel):
    column: str
    operator: FilterOperator
    value: Any = None


class MetricSpec(BaseModel):
    column: str
    function: AggFunction
    alias: str | None = None


class OrderSpec(BaseModel):
    column: str
    direction: SortDirection = "asc"


class AnalysisPlan(BaseModel):
    """Plan analytique déclaratif, validé avant exécution.

    Le LLM produit ce JSON ; le moteur le valide contre le schéma du dataset
    puis l'exécute avec Pandas. Aucun code exécutable n'est accepté.
    """

    contract_version: ContractVersion = "1"
    operation: AnalysisOperation
    dataset: str
    columns: list[str] | None = None  # describe / sélection de colonnes
    filters: list[FilterCondition] = Field(default_factory=list)
    group_by: list[str] = Field(default_factory=list)
    metrics: list[MetricSpec] = Field(default_factory=list)
    order_by: list[OrderSpec] = Field(default_factory=list)
    date_column: str | None = None  # trend
    grain: TimeGrain | None = None  # trend
    limit: int = 1_000


class ValidationIssue(BaseModel):
    field: str
    message: str


class ResultMeta(BaseModel):
    dataset_id: str
    dataset_version: int
    plan: AnalysisPlan
    executed_at: str
    duration_ms: int
    row_count: int
    truncated: bool = False
    # Aperçu du plan exécuté (affichage) + visualisation conseillée
    pandas: str | None = None
    chart_type: WidgetType | None = None


class AnalysisResult(BaseModel):
    contract_version: ContractVersion = "1"
    columns: list[str]
    column_types: dict[str, LogicalDType]
    rows: list[dict[str, Any]]
    meta: ResultMeta


# ---------------------------------------------------------------------------
# Intelligence artificielle (Groq / Ollama)
# ---------------------------------------------------------------------------

class ProviderInfo(BaseModel):
    name: Literal["groq", "ollama"]
    configured: bool
    reachable: bool = False
    model: str | None = None
    detail: str | None = None


class AIStatus(BaseModel):
    contract_version: ContractVersion = "1"
    active_provider: Literal["groq", "ollama"]
    providers: list[ProviderInfo]


class PlanGenerationRequest(BaseModel):
    question: str
    dataset_id: str


class PlanGenerationResponse(BaseModel):
    contract_version: ContractVersion = "1"
    plan: AnalysisPlan
    rationale: str | None = None
    # Aperçu lisible du code Pandas équivalent au plan (affichage uniquement)
    pandas: str | None = None
    # Type de graphique conseillé pour visualiser le résultat attendu
    chart_type: WidgetType | None = None
    provider: str
    model: str


class ExplainRequest(BaseModel):
    question: str
    plan: AnalysisPlan
    # Résumé compact des résultats (pas le jeu de données complet)
    result_summary: dict[str, Any]


class ExplainResponse(BaseModel):
    contract_version: ContractVersion = "1"
    explanation: str
    provider: str
    model: str


# ---------------------------------------------------------------------------
# Visualization & Workspace Service
# ---------------------------------------------------------------------------

class WidgetQuery(BaseModel):
    """Configuration analytique d'un widget (contrat, pas du code)."""

    operation: AnalysisOperation = "group_aggregate"
    group_by: list[str] = Field(default_factory=list)
    metrics: list[MetricSpec] = Field(default_factory=list)
    filters: list[FilterCondition] = Field(default_factory=list)
    order_by: list[OrderSpec] = Field(default_factory=list)
    date_column: str | None = None
    grain: TimeGrain | None = None
    columns: list[str] | None = None
    limit: int = 1_000

    def to_plan(self, dataset_id: str) -> AnalysisPlan:
        return AnalysisPlan(
            operation=self.operation,
            dataset=dataset_id,
            columns=self.columns,
            filters=self.filters,
            group_by=self.group_by,
            metrics=self.metrics,
            order_by=self.order_by,
            date_column=self.date_column,
            grain=self.grain,
            limit=self.limit,
        )


class WidgetAppearance(BaseModel):
    """Réglages visuels indépendants d'ECharts ; le frontend les convertit."""

    mode: Literal["auto", "manual"] = "auto"
    palette: list[str] = Field(default_factory=list)
    background: str | None = None
    text_color: str | None = None
    axis_color: str | None = None
    grid_color: str | None = None
    series_colors: dict[str, str] = Field(default_factory=dict)  # index -> hex
    area_opacity: float = 0.25
    show_legend: bool = True
    show_grid: bool = True


class WidgetLayout(BaseModel):
    x: int = 0
    y: int = 0
    w: int = 6
    h: int = 4
    min_w: int = 2
    min_h: int = 2


class WidgetConfig(BaseModel):
    contract_version: ContractVersion = "1"
    widget_id: str
    title: str
    type: WidgetType
    dataset_id: str
    query: WidgetQuery
    appearance: WidgetAppearance = Field(default_factory=WidgetAppearance)
    layout: WidgetLayout = Field(default_factory=WidgetLayout)


class Dashboard(BaseModel):
    contract_version: ContractVersion = "1"
    dashboard_id: str
    name: str
    widgets: list[WidgetConfig] = Field(default_factory=list)
    created_at: str
    updated_at: str


class DashboardSummary(BaseModel):
    dashboard_id: str
    name: str
    widget_count: int
    updated_at: str


class DashboardSaveRequest(BaseModel):
    name: str
    widgets: list[WidgetConfig] = Field(default_factory=list)
