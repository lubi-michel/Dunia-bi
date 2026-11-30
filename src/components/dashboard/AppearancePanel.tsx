/** Panneau d'apparence d'un widget : réglages visuels indépendants d'ECharts. */
import { PALETTE_PRESETS } from "@/lib/utils";
import { Field, Input, Label } from "@/components/ui/input";
import { Switch } from "@/components/ui/misc";
import { cn } from "@/lib/utils";
import type { WidgetAppearance, WidgetConfig } from "@/types/contracts";

const SERIES_COLORS = ["#6478F9", "#20BFA9", "#F9A620", "#E5484D", "#8E61E3", "#2E9BD6"];

export function AppearancePanel({
  appearance,
  onChange,
  seriesCount = 0,
}: {
  appearance: WidgetAppearance;
  onChange: (appearance: WidgetAppearance) => void;
  seriesCount?: number;
}) {
  const patch = (partial: Partial<WidgetAppearance>) =>
    onChange({ ...appearance, ...partial, mode: "manual" });

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label>Palette</Label>
        <div className="grid grid-cols-2 gap-2">
          {PALETTE_PRESETS.map((preset) => {
            const active =
              appearance.mode === "auto" ||
              JSON.stringify(preset.colors.slice(0, 4)) === JSON.stringify((appearance.palette ?? []).slice(0, 4));
            return (
              <button
                key={preset.name}
                type="button"
                onClick={() => onChange({ ...appearance, mode: "manual", palette: preset.colors })}
                className={cn(
                  "rounded-lg border p-2 text-left transition-colors",
                  active ? "border-accent bg-accent/5" : "border-border hover:bg-surface-2",
                )}
              >
                <span className="mb-1.5 block text-[11px] font-medium">{preset.name}</span>
                <span className="flex gap-1">
                  {preset.colors.slice(0, 6).map((color) => (
                    <span key={color} className="h-3 w-3 rounded-sm" style={{ backgroundColor: color }} />
                  ))}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Fond">
          <Input
            type="color"
            value={appearance.background || "#ffffff"}
            onChange={(e) => patch({ background: e.target.value })}
            className="h-8 cursor-pointer px-1.5"
          />
        </Field>
        <Field label="Texte">
          <Input
            type="color"
            value={appearance.text_color || "#171a23"}
            onChange={(e) => patch({ text_color: e.target.value })}
            className="h-8 cursor-pointer px-1.5"
          />
        </Field>
        <Field label="Axes">
          <Input
            type="color"
            value={appearance.axis_color || "#c9cfdd"}
            onChange={(e) => patch({ axis_color: e.target.value })}
            className="h-8 cursor-pointer px-1.5"
          />
        </Field>
        <Field label="Grille">
          <Input
            type="color"
            value={appearance.grid_color || "#e8ebf3"}
            onChange={(e) => patch({ grid_color: e.target.value })}
            className="h-8 cursor-pointer px-1.5"
          />
        </Field>
      </div>

      {seriesCount > 0 ? (
        <div className="space-y-2">
          <Label>Couleurs par série</Label>
          <div className="space-y-1.5">
            {Array.from({ length: Math.min(seriesCount, 6) }).map((_, index) => (
              <div key={index} className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted">Série {index + 1}</span>
                <Input
                  type="color"
                  value={appearance.series_colors?.[String(index)] || SERIES_COLORS[index % SERIES_COLORS.length]}
                  onChange={(e) =>
                    patch({
                      series_colors: { ...appearance.series_colors, [String(index)]: e.target.value },
                    })
                  }
                  className="h-7 w-14 cursor-pointer px-1"
                />
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <Field label={`Opacité de l'aire : ${Math.round((appearance.area_opacity ?? 0.25) * 100)} %`}>
        <input
          type="range"
          min={0}
          max={100}
          value={Math.round((appearance.area_opacity ?? 0.25) * 100)}
          onChange={(e) => patch({ area_opacity: Number(e.target.value) / 100 })}
          className="w-full accent-[var(--accent)]"
        />
      </Field>

      <div className="flex items-center justify-between">
        <Label htmlFor="show-legend">Afficher la légende</Label>
        <Switch
          checked={appearance.show_legend !== false}
          onCheckedChange={(checked) => patch({ show_legend: checked })}
        />
      </div>
      <div className="flex items-center justify-between">
        <Label htmlFor="show-grid">Afficher la grille</Label>
        <Switch
          checked={appearance.show_grid !== false}
          onCheckedChange={(checked) => patch({ show_grid: checked })}
        />
      </div>

      {appearance.mode === "manual" ? (
        <button
          type="button"
          className="w-full rounded-lg border border-border px-3 py-1.5 text-xs text-muted hover:bg-surface-2"
          onClick={() => onChange({ ...appearance, mode: "auto", palette: [], series_colors: {}, background: null, text_color: null, axis_color: null, grid_color: null })}
        >
          Réinitialiser (mode automatique)
        </button>
      ) : null}
    </div>
  );
}

export type { WidgetConfig };
