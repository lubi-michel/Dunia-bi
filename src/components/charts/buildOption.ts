/**
 * Conversion configuration widget + apparence -> option ECharts.
 *
 * La fonction est pure et indépendante du framework : elle reçoit le résultat
 * d'une exécution d'analyse et renvoie un objet option ECharts valide.
 */
import { DEFAULT_PALETTE } from "@/lib/utils";
import type {
  AnalysisResult,
  Row,
  WidgetAppearance,
  WidgetType,
} from "@/types/contracts";

export interface ChartTheme {
  text: string;
  muted: string;
  axis: string;
  grid: string;
  background: string;
}

export const LIGHT_THEME: ChartTheme = {
  text: "#171a23",
  muted: "#6b7280",
  axis: "#c9cfdd",
  grid: "#e8ebf3",
  background: "transparent",
};

export const DARK_THEME: ChartTheme = {
  text: "#e8eaf2",
  muted: "#98a1b3",
  axis: "#3a4358",
  grid: "#262c3b",
  background: "transparent",
};

function colorsFor(appearance: WidgetAppearance): string[] {
  if (appearance.mode === "manual" && appearance.palette?.length) return appearance.palette;
  return DEFAULT_PALETTE;
}

function isNumeric(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** Colonnes numériques du résultat, dans l'ordre. */
export function numericColumns(result: AnalysisResult): string[] {
  return result.columns.filter((c) =>
    ["number", "integer"].includes(result.column_types[c] ?? ""),
  );
}

/** Première colonne "catégorielle" (non numérique), sinon la première colonne. */
export function categoryColumn(result: AnalysisResult): string | null {
  const found = result.columns.find(
    (c) => !["number", "integer"].includes(result.column_types[c] ?? ""),
  );
  return found ?? result.columns[0] ?? null;
}

function baseOption(appearance: WidgetAppearance, theme: ChartTheme) {
  const textColor = appearance.text_color || theme.text;
  const axisColor = appearance.axis_color || theme.axis;
  const gridColor = appearance.grid_color || theme.grid;
  return {
    backgroundColor: appearance.background || theme.background,
    textStyle: { color: textColor },
    tooltip: {
      trigger: "axis" as const,
      backgroundColor: "#151923",
      borderColor: "#262c3b",
      textStyle: { color: "#e8eaf2", fontSize: 12 },
    },
    color: colorsFor(appearance),
    legend: {
      show: appearance.show_legend !== false,
      textStyle: { color: textColor },
      top: 0,
      type: "scroll" as const,
    },
    grid: {
      show: appearance.show_grid !== false,
      borderColor: gridColor,
      left: 8,
      right: 16,
      top: appearance.show_legend !== false ? 36 : 16,
      bottom: 8,
      containLabel: true,
    },
    _axisColor: axisColor,
    _textColor: textColor,
  } as Record<string, unknown>;
}

function seriesColorFor(appearance: WidgetAppearance, index: number, palette: string[]): string {
  const override = appearance.series_colors?.[String(index)];
  return override || palette[index % palette.length];
}

/** Histogramme calculé côté client (racine carrée du nombre de lignes). */
export function computeHistogram(rows: Row[], column: string, bins = 0) {
  const values = rows.map((r) => r[column]).filter(isNumeric);
  if (values.length === 0) return { labels: [] as string[], counts: [] as number[] };
  const min = Math.min(...values);
  const max = Math.max(...values);
  const binCount = bins || Math.max(5, Math.ceil(Math.sqrt(values.length)));
  const width = max === min ? 1 : (max - min) / binCount;
  const counts = new Array(binCount).fill(0);
  for (const value of values) {
    const idx = Math.min(binCount - 1, Math.floor((value - min) / width));
    counts[idx] += 1;
  }
  const labels = counts.map((_, i) => {
    const from = min + i * width;
    const to = from + width;
    return `${Math.round(from * 100) / 100} – ${Math.round(to * 100) / 100}`;
  });
  return { labels, counts };
}

export function buildChartOption(
  type: WidgetType,
  result: AnalysisResult,
  appearance: WidgetAppearance,
  theme: ChartTheme,
): Record<string, unknown> | null {
  const palette = colorsFor(appearance);
  const base = baseOption(appearance, theme);
  const axisColor = base._axisColor as string;
  const rows = result.rows;

  if (type === "kpi" || type === "table" || type === "heatmap") return null;

  if (type === "histogram") {
    const column = numericColumns(result)[0];
    if (!column) return null;
    const { labels, counts } = computeHistogram(rows, column);
    return {
      ...base,
      xAxis: {
        type: "category",
        data: labels,
        axisLine: { lineStyle: { color: axisColor } },
        axisLabel: { color: base._textColor as string, fontSize: 10, interval: 0, rotate: 30 },
      },
      yAxis: {
        type: "value",
        splitLine: { show: appearance.show_grid !== false, lineStyle: { color: base.grid } },
        axisLabel: { color: base._textColor as string, fontSize: 10 },
      },
      series: [
        {
          type: "bar",
          data: counts.map((value, i) => ({
            value,
            itemStyle: { color: seriesColorFor(appearance, i, palette) },
          })),
          barCategoryGap: "10%",
        },
      ],
    };
  }

  if (type === "pie" || type === "donut") {
    const nameCol = categoryColumn(result);
    const valueCol = numericColumns(result)[0];
    if (!nameCol || !valueCol) return null;
    const data = rows
      .filter((r) => r[nameCol] !== null && r[nameCol] !== undefined)
      .slice(0, 20)
      .map((r, i) => ({
        name: String(r[nameCol]),
        value: isNumeric(r[valueCol]) ? r[valueCol] : 0,
        itemStyle: { color: seriesColorFor(appearance, i, palette) },
      }));
    return {
      ...base,
      series: [
        {
          type: "pie",
          radius: type === "donut" ? ["45%", "70%"] : "70%",
          center: ["50%", "55%"],
          data,
          label: { color: base._textColor as string, fontSize: 11 },
          itemStyle: { borderColor: appearance.background || theme.background, borderWidth: 2 },
          emphasis: { itemStyle: { shadowBlur: 8, shadowColor: "rgba(0,0,0,0.25)" } },
        },
      ],
    };
  }

  if (type === "scatter") {
    const numeric = numericColumns(result);
    if (numeric.length < 2) return null;
    const [xCol, yCol] = numeric;
    const data = rows
      .map((r) => (isNumeric(r[xCol]) && isNumeric(r[yCol]) ? [r[xCol], r[yCol]] : null))
      .filter((v): v is [number, number] => v !== null)
      .slice(0, 3000);
    return {
      ...base,
      xAxis: {
        type: "value",
        name: xCol,
        nameTextStyle: { color: base._textColor as string },
        axisLine: { lineStyle: { color: axisColor } },
        splitLine: { show: appearance.show_grid !== false, lineStyle: { color: base.grid } },
        axisLabel: { color: base._textColor as string, fontSize: 10 },
      },
      yAxis: {
        type: "value",
        name: yCol,
        nameTextStyle: { color: base._textColor as string },
        axisLine: { lineStyle: { color: axisColor } },
        splitLine: { show: appearance.show_grid !== false, lineStyle: { color: base.grid } },
        axisLabel: { color: base._textColor as string, fontSize: 10 },
      },
      series: [
        {
          type: "scatter",
          data,
          symbolSize: 7,
          itemStyle: { color: palette[0], opacity: Math.max(0.15, appearance.area_opacity ?? 0.6) },
        },
      ],
    };
  }

  // bar / line : première colonne catégorielle en X, une série par colonne numérique
  const xCol = categoryColumn(result);
  const valueCols = numericColumns(result);
  if (!xCol || valueCols.length === 0) return null;
  const categories = rows.map((r) => String(r[xCol] ?? ""));
  const isLine = type === "line";
  const series = valueCols.map((col, seriesIndex) => ({
    type: isLine ? "line" : "bar",
    name: col,
    data: rows.map((r) => (isNumeric(r[col]) ? r[col] : null)),
    smooth: isLine,
    symbolSize: 5,
    color: seriesColorFor(appearance, seriesIndex, palette),
    ...(isLine && appearance.area_opacity !== undefined
      ? { areaStyle: { opacity: appearance.area_opacity } }
      : {}),
    barMaxWidth: 48,
  }));

  return {
    ...base,
    xAxis: {
      type: "category",
      data: categories,
      axisLine: { lineStyle: { color: axisColor } },
      axisLabel: {
        color: base._textColor as string,
        fontSize: 10,
        interval: "auto",
        hideOverlap: true,
      },
    },
    yAxis: {
      type: "value",
      splitLine: { show: appearance.show_grid !== false, lineStyle: { color: base.grid } },
      axisLabel: { color: base._textColor as string, fontSize: 10 },
    },
    series,
  };
}
