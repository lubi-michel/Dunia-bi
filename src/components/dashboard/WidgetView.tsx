/**
 * Rendu d'un widget : KPI (chiffre unique), tableau, heatmap (matrice de
 * corrélation) ou graphique ECharts construit à partir du résultat d'analyse.
 */
import { useMemo } from "react";
import { EChart } from "@/components/charts/EChart";
import {
  buildChartOption,
  DARK_THEME,
  LIGHT_THEME,
  numericColumns,
} from "@/components/charts/buildOption";
import { DataTable } from "@/components/data-table/DataTable";
import { formatNumber } from "@/lib/utils";
import { useSettingsStore } from "@/stores/settingsStore";
import type { AnalysisResult, WidgetConfig } from "@/types/contracts";

function KpiView({ result }: { result: AnalysisResult }) {
  const numeric = numericColumns(result);
  const row = result.rows[0] ?? {};
  const primary = numeric[0] ?? result.columns[0];
  if (!primary) return <p className="text-xs text-muted">Aucune valeur</p>;
  const value = row[primary];
  return (
    <div className="flex h-full flex-col items-center justify-center gap-1">
      <p className="text-3xl font-semibold tabular-nums">{formatNumber(value)}</p>
      <p className="text-xs text-muted">{primary}</p>
      {numeric.length > 1 ? (
        <div className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-1">
          {numeric.slice(1, 4).map((col) => (
            <div key={col} className="text-center">
              <p className="text-sm font-medium tabular-nums">{formatNumber(row[col])}</p>
              <p className="text-[10px] text-muted">{col}</p>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function HeatmapView({ result }: { result: AnalysisResult }) {
  const numeric = numericColumns(result);
  const labelCol = result.columns[0];
  if (numeric.length < 2) return <p className="text-xs text-muted">Matrice insuffisante</p>;
  const yLabels: string[] = [];
  const data: [number, number, number][] = [];
  result.rows.forEach((row, y) => {
    yLabels.push(String(row[labelCol] ?? y));
    numeric.forEach((col, x) => {
      const value = row[col];
      if (typeof value === "number" && Number.isFinite(value)) data.push([x, y, value]);
    });
  });
  const option = {
    tooltip: {
      position: "top" as const,
      backgroundColor: "#151923",
      borderColor: "#262c3b",
      textStyle: { color: "#e8eaf2", fontSize: 12 },
      formatter: (params: { data: [number, number, number] }) => {
        const [x, y, value] = params.data;
        return `${yLabels[y]} × ${numeric[x]}<br/>${value.toFixed(3)}`;
      },
    },
    grid: { left: 8, right: 16, top: 8, bottom: 8, containLabel: true },
    xAxis: {
      type: "category",
      data: numeric,
      splitArea: { show: true },
      axisLabel: { fontSize: 9, rotate: 30 },
    },
    yAxis: { type: "category", data: yLabels, splitArea: { show: true }, axisLabel: { fontSize: 9 } },
    visualMap: {
      min: -1,
      max: 1,
      calculable: false,
      orient: "horizontal" as const,
      left: "center",
      bottom: 0,
      itemWidth: 10,
      itemHeight: 80,
      textStyle: { fontSize: 9 },
      inRange: { color: ["#E5484D", "#f6f7fb", "#6478F9"] },
    },
    series: [
      {
        type: "heatmap",
        data,
        label: { show: true, fontSize: 8, formatter: (p: { data: [number, number, number] }) => p.data[2].toFixed(2) },
      },
    ],
  };
  return <EChart option={option} />;
}

export function WidgetView({ widget, result }: { widget: WidgetConfig; result: AnalysisResult }) {
  const theme = useSettingsStore((s) => s.theme);
  const chartTheme = theme === "dark" ? DARK_THEME : LIGHT_THEME;

  const option = useMemo(() => {
    if (widget.type === "kpi" || widget.type === "table" || widget.type === "heatmap") return null;
    return buildChartOption(widget.type, result, widget.appearance, chartTheme);
  }, [widget.type, widget.appearance, result, chartTheme]);

  if (widget.type === "kpi") return <KpiView result={result} />;
  if (widget.type === "table") {
    return (
      <div className="h-full overflow-auto">
        <DataTable
          columns={result.columns}
          columnTypes={result.column_types}
          rows={result.rows.slice(0, 200)}
          compact
        />
      </div>
    );
  }
  if (widget.type === "heatmap") return <HeatmapView result={result} />;
  if (!option) return <p className="flex h-full items-center justify-center text-xs text-muted">Résultat non compatible avec ce type de graphique</p>;
  return <EChart option={option} />;
}
