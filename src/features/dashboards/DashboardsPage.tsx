import { useCallback, useEffect, useMemo, useState } from "react";
import GridLayout, { type Layout } from "react-grid-layout";
import { LayoutDashboard, Plus, Save, Trash2, PanelRightOpen, PanelRightClose } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import "react-grid-layout/css/styles.css";
import "react-resizable/css/styles.css";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, ErrorNote, SpinnerBlock } from "@/components/ui/misc";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { AppearancePanel } from "@/components/dashboard/AppearancePanel";
import { WidgetBuilderDialog } from "@/components/dashboard/WidgetBuilderDialog";
import { WidgetCard } from "@/components/dashboard/WidgetCard";
import { useDashboardsStore } from "@/stores/dashboardsStore";
import { useDatasetsStore } from "@/stores/datasetsStore";
import { cn } from "@/lib/utils";
import type { WidgetConfig } from "@/types/contracts";

function toRglLayout(widget: WidgetConfig): Layout {
  return {
    i: widget.widget_id,
    x: widget.layout.x,
    y: widget.layout.y,
    w: widget.layout.w,
    h: widget.layout.h,
    minW: widget.layout.min_w ?? 2,
    minH: widget.layout.min_h ?? 2,
  };
}

export function DashboardsPage() {
  const {
    summaries,
    current,
    loading,
    saving,
    dirty,
    error,
    loadSummaries,
    open,
    create,
    save,
    rename,
    close,
    remove,
    addWidget,
    updateWidget,
    removeWidget,
    duplicateWidget,
    setLayouts,
  } = useDashboardsStore();
  const { datasets, load: loadDatasets } = useDatasetsStore();

  const [builderOpen, setBuilderOpen] = useState(false);
  const [editingWidget, setEditingWidget] = useState<WidgetConfig | null>(null);
  const [appearanceWidgetId, setAppearanceWidgetId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("Mon dashboard");
  const [width, setWidth] = useState(1200);

  useEffect(() => {
    void loadSummaries();
    void loadDatasets();
  }, [loadSummaries, loadDatasets]);

  useEffect(() => {
    const element = document.getElementById("dashboard-grid-container");
    if (!element) return;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    setWidth(element.clientWidth);
    return () => observer.disconnect();
  }, [current?.dashboard_id]);

  const onLayoutChange = useCallback(
    (layouts: Layout[]) => {
      if (!current) return;
      const byId = new Map(layouts.map((l) => [l.i, l]));
      setLayouts(
        current.widgets.map((widget) => {
          const layout = byId.get(widget.widget_id);
          if (!layout) return widget;
          return {
            ...widget,
            layout: { ...widget.layout, x: layout.x, y: layout.y, w: layout.w, h: layout.h },
          };
        }),
      );
    },
    [current, setLayouts],
  );

  const appearanceWidget = useMemo(
    () => current?.widgets.find((w) => w.widget_id === appearanceWidgetId) ?? null,
    [current, appearanceWidgetId],
  );

  const seriesCount = useMemo(() => {
    if (!appearanceWidget) return 0;
    return appearanceWidget.query.metrics?.length || 1;
  }, [appearanceWidget]);

  // --- Vue liste -----------------------------------------------------------
  if (!current) {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <PageHeader
          icon={LayoutDashboard}
          title="Dashboards"
          description="Des tableaux de bord composés de widgets recalculés à la volée."
          actions={
            <Button variant="primary" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" /> Nouveau dashboard
            </Button>
          }
        />
        {error ? <ErrorNote message={error} /> : null}
        {loading ? (
          <SpinnerBlock />
        ) : summaries.length === 0 ? (
          <EmptyState
            title="Aucun dashboard"
            description="Créez un dashboard pour composer vos visualisations : barres, courbes, camemberts, KPI et tableaux."
            action={
              <Button variant="primary" onClick={() => setCreateOpen(true)}>
                <Plus className="h-4 w-4" /> Créer un dashboard
              </Button>
            }
          />
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {summaries.map((summary) => (
              <Card key={summary.dashboard_id} className="transition-colors hover:border-accent/50">
                <CardHeader className="flex-row items-start justify-between gap-2 space-y-0">
                  <div className="min-w-0">
                    <CardTitle className="truncate">{summary.name}</CardTitle>
                    <p className="mt-0.5 text-[11px] text-muted">
                      {summary.widget_count} widget{summary.widget_count > 1 ? "s" : ""}
                    </p>
                  </div>
                  <Button
                    size="icon"
                    variant="ghost"
                    title="Supprimer"
                    onClick={() => void remove(summary.dashboard_id)}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-danger" />
                  </Button>
                </CardHeader>
                <CardContent>
                  <Button size="sm" variant="secondary" onClick={() => void open(summary.dashboard_id)}>
                    Ouvrir
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
        <Dialog open={createOpen} onOpenChange={setCreateOpen}>
          <DialogContent title="Nouveau dashboard">
            <div className="space-y-3">
              <Field label="Nom">
                <Input value={newName} onChange={(e) => setNewName(e.target.value)} autoFocus />
              </Field>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setCreateOpen(false)}>
                  Annuler
                </Button>
                <Button
                  variant="primary"
                  onClick={async () => {
                    const dashboard = await create(newName.trim() || "Mon dashboard");
                    setCreateOpen(false);
                    await open(dashboard.dashboard_id);
                  }}
                >
                  Créer
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    );
  }

  // --- Vue édition ---------------------------------------------------------
  return (
    <div className="flex h-full flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="sm" onClick={close}>
          ← Dashboards
        </Button>
        <input
          value={current.name}
          onChange={(e) => rename(e.target.value)}
          className="min-w-48 rounded-lg border border-transparent bg-transparent px-2 py-1 text-sm font-semibold hover:border-border focus-visible:border-accent focus-visible:outline-none"
        />
        <div className="flex-1" />
        <span className={cn("text-[11px]", dirty ? "text-warning" : "text-muted")}>
          {dirty ? "Modifications non enregistrées" : "Enregistré"}
        </span>
        <Button variant="secondary" size="sm" onClick={() => setAppearanceWidgetId(null)}>
          {appearanceWidget ? <PanelRightClose className="h-3.5 w-3.5" /> : <PanelRightOpen className="h-3.5 w-3.5" />}
          Panneau
        </Button>
        <Button variant="primary" size="sm" disabled={saving || !dirty} onClick={() => void save()}>
          <Save className="h-3.5 w-3.5" />
          {saving ? "Enregistrement…" : "Enregistrer"}
        </Button>
        <Button variant="secondary" size="sm" onClick={() => { setEditingWidget(null); setBuilderOpen(true); }}>
          <Plus className="h-3.5 w-3.5" /> Widget
        </Button>
      </div>

      {error ? <ErrorNote message={error} /> : null}

      <div className="flex min-h-0 flex-1 gap-4">
        <div id="dashboard-grid-container" className="min-w-0 flex-1 overflow-auto">
          {current.widgets.length === 0 ? (
            <EmptyState
              title="Dashboard vide"
              description="Ajoutez des widgets : KPI, barres, courbes, camemberts, tableaux…"
              action={
                <Button variant="primary" onClick={() => { setEditingWidget(null); setBuilderOpen(true); }}>
                  <Plus className="h-4 w-4" /> Ajouter un widget
                </Button>
              }
            />
          ) : (
            <GridLayout
              className="layout"
              layout={current.widgets.map(toRglLayout)}
              cols={12}
              rowHeight={56}
              width={Math.max(320, width - 8)}
              draggableHandle=".widget-drag"
              onLayoutChange={onLayoutChange}
              compactType="vertical"
            >
              {current.widgets.map((widget) => (
                <div key={widget.widget_id}>
                  <WidgetCard
                    widget={widget}
                    onConfigure={() => { setEditingWidget(widget); setBuilderOpen(true); }}
                    onDuplicate={() => duplicateWidget(widget.widget_id)}
                    onRemove={() => removeWidget(widget.widget_id)}
                  />
                </div>
              ))}
            </GridLayout>
          )}
        </div>

        {appearanceWidget ? (
          <aside className="hidden w-72 shrink-0 overflow-y-auto rounded-xl border border-border bg-surface p-4 lg:block">
            <h3 className="mb-1 text-sm font-semibold">Apparence</h3>
            <p className="mb-4 text-[11px] text-muted">« {appearanceWidget.title} »</p>
            <AppearancePanel
              appearance={appearanceWidget.appearance}
              seriesCount={seriesCount}
              onChange={(appearance) => updateWidget(appearanceWidget.widget_id, { appearance })}
            />
          </aside>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-2">
        {current.widgets.map((widget) => (
          <button
            key={widget.widget_id}
            type="button"
            onClick={() => setAppearanceWidgetId(widget.widget_id === appearanceWidgetId ? null : widget.widget_id)}
            className={cn(
              "rounded-full border px-2.5 py-1 text-[11px] transition-colors",
              widget.widget_id === appearanceWidgetId
                ? "border-accent bg-accent/10 text-accent"
                : "border-border text-muted hover:text-foreground",
            )}
          >
            {widget.title}
          </button>
        ))}
      </div>

      <WidgetBuilderDialog
        open={builderOpen}
        onOpenChange={setBuilderOpen}
        datasets={datasets}
        initial={editingWidget}
        onSubmit={(widget) => {
          if (editingWidget) updateWidget(editingWidget.widget_id, widget);
          else addWidget(widget);
          setEditingWidget(null);
        }}
      />
    </div>
  );
}
