/**
 * Dialog de construction d'un widget : type de visualisation, jeu de données,
 * opération analytique, dimensions et métriques. Les valeurs libres sont
 * saisies en JSON compact pour les filtres avancés.
 */
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { ErrorNote } from "@/components/ui/misc";
import { Field, Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { shortId } from "@/lib/utils";
import type {
  AggFunction,
  AnalysisOperation,
  DatasetMeta,
  MetricSpec,
  TimeGrain,
  WidgetAppearance,
  WidgetConfig,
  WidgetType,
} from "@/types/contracts";
import { AGG_FUNCTIONS, TIME_GRAINS, WIDGET_TYPE_LABELS } from "@/types/contracts";

const OPERATIONS: { value: AnalysisOperation; label: string }[] = [
  { value: "group_aggregate", label: "Agrégation par groupe" },
  { value: "kpi", label: "Indicateur global (KPI)" },
  { value: "trend", label: "Série temporelle" },
  { value: "filter", label: "Lignes (tableau)" },
  { value: "describe", label: "Description du schéma" },
];

const CHART_TYPES: WidgetType[] = ["bar", "line", "pie", "donut", "scatter", "table", "kpi", "heatmap", "histogram"];

const DEFAULT_APPEARANCE: WidgetAppearance = {
  mode: "auto",
  palette: [],
  area_opacity: 0.25,
  show_legend: true,
  show_grid: true,
};

function isNumericType(dtype: string): boolean {
  return dtype === "number" || dtype === "integer";
}

export function WidgetBuilderDialog({
  open,
  onOpenChange,
  datasets,
  initial,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  datasets: DatasetMeta[];
  initial?: WidgetConfig | null;
  onSubmit: (widget: WidgetConfig) => void;
}) {
  const [title, setTitle] = useState(initial?.title ?? "Nouveau widget");
  const [type, setType] = useState<WidgetType>(initial?.type ?? "bar");
  const [datasetId, setDatasetId] = useState(initial?.dataset_id ?? datasets[0]?.dataset_id ?? "");
  const [operation, setOperation] = useState<AnalysisOperation>(initial?.query.operation ?? "group_aggregate");
  const [groupBy, setGroupBy] = useState<string>(initial?.query.group_by?.[0] ?? "");
  const [metricColumn, setMetricColumn] = useState<string>(initial?.query.metrics?.[0]?.column ?? "");
  const [metricFunction, setMetricFunction] = useState<AggFunction>(initial?.query.metrics?.[0]?.function ?? "sum");
  const [dateColumn, setDateColumn] = useState<string>(initial?.query.date_column ?? "");
  const [grain, setGrain] = useState<TimeGrain>(initial?.query.grain ?? "month");
  const [limit, setLimit] = useState(String(initial?.query.limit ?? 1000));
  const [error, setError] = useState<string | null>(null);

  const dataset = useMemo(
    () => datasets.find((d) => d.dataset_id === datasetId) ?? null,
    [datasets, datasetId],
  );
  const columns = dataset?.columns ?? [];
  const numericColumns = columns.filter((c) => isNumericType(c.dtype));
  const dateColumns = columns.filter((c) => c.dtype === "datetime");

  const handleSubmit = () => {
    setError(null);
    if (!dataset) return setError("Sélectionnez un jeu de données.");
    if (!title.trim()) return setError("Le titre est requis.");

    const metrics: MetricSpec[] = [];
    if (operation === "group_aggregate" || operation === "kpi" || operation === "trend") {
      if (!metricColumn) return setError("Choisissez une colonne pour la métrique.");
      metrics.push({ column: metricColumn, function: metricFunction });
    }
    if (operation === "group_aggregate" && !groupBy) return setError("Choisissez une dimension.");
    if (operation === "trend" && !dateColumn) return setError("Choisissez une colonne de date.");

    const parsedLimit = Math.max(1, Math.min(10000, Number(limit) || 1000));

    const widget: WidgetConfig = {
      contract_version: "1",
      widget_id: initial?.widget_id ?? shortId("wgt"),
      title: title.trim(),
      type,
      dataset_id: datasetId,
      query: {
        operation,
        group_by: operation === "group_aggregate" && groupBy ? [groupBy] : [],
        metrics,
        filters: initial?.query.filters ?? [],
        order_by:
          operation === "group_aggregate" && metrics[0]
            ? [{ column: metrics[0].alias ?? `${metrics[0].function}_${metrics[0].column}`, direction: "desc" }]
            : [],
        date_column: operation === "trend" ? dateColumn : null,
        grain: operation === "trend" ? grain : null,
        columns: operation === "describe" || operation === "filter" ? columns.slice(0, 12).map((c) => c.name) : null,
        limit: parsedLimit,
      },
      appearance: initial?.appearance ?? { ...DEFAULT_APPEARANCE },
      layout: initial?.layout ?? { x: 0, y: 0, w: 6, h: 4, min_w: 2, min_h: 2 },
    };
    onSubmit(widget);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={initial ? "Configurer le widget" : "Ajouter un widget"} description="Le widget recalculera sa donnée à chaque ouverture du dashboard.">
        <div className="space-y-3">
          {error ? <ErrorNote message={error} /> : null}
          <Field label="Titre">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Type de visualisation">
              <Select
                value={type}
                onValueChange={(v) => setType(v as WidgetType)}
                options={CHART_TYPES.map((t) => ({ value: t, label: WIDGET_TYPE_LABELS[t] }))}
              />
            </Field>
            <Field label="Jeu de données">
              <Select
                value={datasetId}
                onValueChange={(v) => {
                  setDatasetId(v);
                  setGroupBy("");
                  setMetricColumn("");
                  setDateColumn("");
                }}
                options={datasets.map((d) => ({ value: d.dataset_id, label: d.name }))}
              />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Opération">
              <Select
                value={operation}
                onValueChange={(v) => setOperation(v as AnalysisOperation)}
                options={OPERATIONS}
              />
            </Field>
            <Field label="Limite de lignes">
              <Input type="number" min={1} max={10000} value={limit} onChange={(e) => setLimit(e.target.value)} />
            </Field>
          </div>
          {(operation === "group_aggregate" || operation === "kpi" || operation === "trend") && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Métrique (colonne)">
                <Select
                  value={metricColumn}
                  onValueChange={setMetricColumn}
                  placeholder="Colonne…"
                  options={(operation === "trend" ? numericColumns : columns).map((c) => ({
                    value: c.name,
                    label: `${c.name} (${c.dtype})`,
                  }))}
                />
              </Field>
              <Field label="Fonction">
                <Select
                  value={metricFunction}
                  onValueChange={(v) => setMetricFunction(v as AggFunction)}
                  options={AGG_FUNCTIONS.map((f) => ({ value: f, label: f }))}
                />
              </Field>
            </div>
          )}
          {operation === "group_aggregate" && (
            <Field label="Dimension (group_by)">
              <Select
                value={groupBy}
                onValueChange={setGroupBy}
                placeholder="Colonne…"
                options={columns.map((c) => ({ value: c.name, label: `${c.name} (${c.dtype})` }))}
              />
            </Field>
          )}
          {operation === "trend" && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Colonne de date">
                <Select
                  value={dateColumn}
                  onValueChange={setDateColumn}
                  placeholder="Date…"
                  options={dateColumns.map((c) => ({ value: c.name, label: c.name }))}
                />
              </Field>
              <Field label="Granularité">
                <Select
                  value={grain}
                  onValueChange={(v) => setGrain(v as TimeGrain)}
                  options={TIME_GRAINS.map((g) => ({ value: g, label: g }))}
                />
              </Field>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Annuler
            </Button>
            <Button variant="primary" onClick={handleSubmit}>
              {initial ? "Enregistrer" : "Ajouter"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
