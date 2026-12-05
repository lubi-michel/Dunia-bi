/**
 * Analysis Studio : question en langage naturel -> plan JSON via Groq/Ollama ->
 * aperçu et édition du plan -> exécution -> tableau -> explication IA ->
 * ajout au dashboard.
 */
import { useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  Sparkles,
  Play,
  Wand2,
  MessageSquareText,
  Plus,
  History,
} from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { IconChip } from "@/components/ui/icon-chip";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/input";
import { ErrorNote, Spinner, SpinnerBlock } from "@/components/ui/misc";
import { DataTable } from "@/components/data-table/DataTable";
import { engine, EngineError, summarizeResult } from "@/services/engine";
import { useAnalysisStore, type AnalysisHistoryEntry } from "@/stores/analysisStore";
import { useDatasetsStore } from "@/stores/datasetsStore";
import { useDashboardsStore } from "@/stores/dashboardsStore";
import { Input } from "@/components/ui/input";
import { formatDate, formatNumber, shortId } from "@/lib/utils";
import { WIDGET_TYPE_LABELS, type AnalysisPlan, type WidgetConfig, type WidgetType } from "@/types/contracts";

const SAMPLE_QUESTIONS = [
  "Quel est le chiffre d'affaires total ?",
  "Chiffre d'affaires par région",
  "Évolution mensuelle du chiffre d'affaires",
  "Top 10 des produits par quantité vendue",
];

export function AnalysisStudioPage() {
  const { datasets, load: loadDatasets } = useDatasetsStore();
  const {
    question,
    plan,
    result,
    history,
    setQuestion,
    setPlan,
    setResult,
    pushHistory,
    loadHistoryEntry,
    clearHistory,
  } = useAnalysisStore();
  const { summaries, loadSummaries } = useDashboardsStore();

  const [datasetId, setDatasetId] = useState<string>("");
  const [generating, setGenerating] = useState(false);
  const [executing, setExecuting] = useState(false);
  const [explaining, setExplaining] = useState(false);
  const [explanation, setExplanation] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [planJson, setPlanJson] = useState<string>("");
  const [provider, setProvider] = useState<string>("…");
  const [addToDashboardOpen, setAddToDashboardOpen] = useState(false);
  const [widgetDraft, setWidgetDraft] = useState<Partial<WidgetConfig> | null>(null);
  // Aperçu Pandas du plan + type de graphique conseillé (fournis par le moteur)
  const [planPandas, setPlanPandas] = useState<string | null>(null);
  const [planChartType, setPlanChartType] = useState<WidgetType | null>(null);

  useEffect(() => {
    void loadDatasets();
    void loadSummaries();
    engine
      .aiStatus()
      .then((status) => setProvider(`${status.active_provider}`))
      .catch(() => setProvider("hors ligne"));
  }, [loadDatasets, loadSummaries]);

  useEffect(() => {
    if (!datasetId && datasets[0]) setDatasetId(datasets[0].dataset_id);
  }, [datasets, datasetId]);

  useEffect(() => {
    setPlanJson(plan ? JSON.stringify(plan, null, 2) : "");
  }, [plan]);

  // Le résultat expose l'aperçu Pandas et le type conseillé : on les reprend
  // aussi quand on recharge une entrée depuis l'historique.
  useEffect(() => {
    if (result?.meta) {
      setPlanPandas(result.meta.pandas ?? null);
      setPlanChartType(result.meta.chart_type ?? null);
    }
  }, [result]);

  const dataset = useMemo(
    () => datasets.find((d) => d.dataset_id === datasetId) ?? null,
    [datasets, datasetId],
  );

  const applyPlan = (nextPlan: AnalysisPlan) => {
    setPlan(nextPlan);
  };

  const generate = async () => {
    if (!question.trim() || !datasetId) return;
    setGenerating(true);
    setError(null);
    setExplanation(null);
    try {
      const response = await engine.generatePlan(question.trim(), datasetId);
      applyPlan(response.plan);
      setPlanPandas(response.pandas ?? null);
      setPlanChartType(response.chart_type ?? null);
    } catch (exc) {
      setError(exc instanceof EngineError ? exc.message : String(exc));
    } finally {
      setGenerating(false);
    }
  };

  const execute = async () => {
    if (!plan) return;
    setExecuting(true);
    setError(null);
    setExplanation(null);
    try {
      let parsed: AnalysisPlan;
      try {
        parsed = JSON.parse(planJson) as AnalysisPlan;
      } catch {
        throw new EngineError("Le plan JSON est invalide : corrigez la syntaxe avant d'exécuter.");
      }
      parsed = { ...parsed, dataset: datasetId };
      const execution = await engine.executePlan(parsed);
      setPlan(parsed);
      setResult(execution);
      if (dataset) {
        pushHistory({
          id: shortId("run"),
          question: question.trim() || "(plan manuel)",
          datasetId,
          datasetName: dataset.name,
          plan: parsed,
          result: execution,
          createdAt: new Date().toISOString(),
        });
      }
    } catch (exc) {
      setError(exc instanceof EngineError ? exc.message : String(exc));
    } finally {
      setExecuting(false);
    }
  };

  const explain = async () => {
    if (!result || !plan) return;
    setExplaining(true);
    setError(null);
    try {
      const response = await engine.explain({
        question: question.trim() || "(analyse manuelle)",
        plan,
        result_summary: summarizeResult(result),
      });
      setExplanation(response.explanation);
    } catch (exc) {
      setError(exc instanceof EngineError ? exc.message : String(exc));
    } finally {
      setExplaining(false);
    }
  };

  const prepareWidget = () => {
    if (!result || !plan || !dataset) return;
    setWidgetDraft({
      query: plan,
      // Nom par défaut : l'alias de la première métrique, sinon « Analyse »
      title: plan.metrics?.[0]?.alias || "Analyse",
      // Type conseillé par le moteur, sinon l'heuristique d'origine
      type:
        planChartType ??
        (plan.operation === "kpi" ? "kpi" : plan.operation === "trend" ? "line" : "bar"),
    });
    setAddToDashboardOpen(true);
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        icon={BarChart3}
        title="Analysis Studio"
        description="Posez une question, le moteur IA produit un plan d'analyse déclaratif — jamais du code exécuté."
      />

      {/* Question + dataset */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <IconChip icon={Sparkles} /> Votre question
            <Badge variant="accent" className="ml-auto">
              {provider === "groq" ? "Groq" : provider === "ollama" ? "Ollama (local)" : provider}
            </Badge>
          </CardTitle>
          <CardDescription>
            Exemples : {SAMPLE_QUESTIONS.map((q, i) => (
              <button
                key={q}
                type="button"
                className="text-accent underline-offset-2 hover:underline"
                onClick={() => setQuestion(q)}
              >
                {q}
                {i < SAMPLE_QUESTIONS.length - 1 ? " · " : ""}
              </button>
            ))}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-[260px_1fr]">
            <Select
              value={datasetId}
              onValueChange={setDatasetId}
              placeholder="Jeu de données…"
              options={datasets.map((d) => ({ value: d.dataset_id, label: `${d.name} (${formatNumber(d.row_count)} lignes)` }))}
            />
            <Textarea
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ex. : chiffre d'affaires par région et par mois pour le dernier trimestre…"
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void generate();
              }}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" disabled={generating || !question.trim() || !datasetId} onClick={() => void generate()}>
              {generating ? <Spinner className="h-4 w-4" /> : <Wand2 className="h-4 w-4" />}
              {generating ? "Génération du plan…" : "Générer le plan"}
            </Button>
            {dataset ? (
              <span className="text-[11px] text-muted">
                {dataset.columns.length} colonnes · {formatNumber(dataset.row_count)} lignes · v{dataset.dataset_version}
              </span>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {error ? <ErrorNote message={error} /> : null}

      {/* Plan éditable */}
      {plan ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              Plan d'analyse
              <Badge variant="default">{plan.operation}</Badge>
            </CardTitle>
            <CardDescription>
              Contrat JSON versionné, validé par le moteur avant exécution. Vous pouvez l'éditer librement.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {planPandas || planChartType ? (
              <div className="space-y-2 rounded-lg border border-border bg-surface-2 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="accent">Pandas</Badge>
                  {planChartType ? (
                    <Badge variant="default">
                      Graphique conseillé : {WIDGET_TYPE_LABELS[planChartType]}
                    </Badge>
                  ) : null}
                </div>
                {planPandas ? (
                  <pre className="overflow-x-auto whitespace-pre font-mono text-[11px] leading-relaxed">
                    {planPandas}
                  </pre>
                ) : null}
              </div>
            ) : null}
            <Textarea value={planJson} onChange={(e) => setPlanJson(e.target.value)} className="min-h-40" />
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" disabled={executing} onClick={() => void execute()}>
                {executing ? <Spinner className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                {executing ? "Exécution…" : "Exécuter"}
              </Button>
              <Button variant="secondary" disabled={!result || explaining} onClick={() => void explain()}>
                {explaining ? <Spinner className="h-4 w-4" /> : <MessageSquareText className="h-4 w-4" />}
                {explaining ? "Rédaction…" : "Expliquer les résultats"}
              </Button>
              <Button variant="secondary" disabled={!result} onClick={prepareWidget}>
                <Plus className="h-4 w-4" /> Ajouter au dashboard
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Explication IA */}
      {explanation ? (
        <Card className="border-accent/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <IconChip icon={MessageSquareText} /> Lecture des résultats
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm leading-relaxed">{explanation}</p>
          </CardContent>
        </Card>
      ) : null}

      {/* Résultats */}
      {result ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2">
              Résultats
              <Badge variant="success">{formatNumber(result.meta.row_count)} lignes</Badge>
              <Badge variant="default">{result.meta.duration_ms} ms</Badge>
              {result.meta.truncated ? <Badge variant="warning">tronqué</Badge> : null}
              {result.meta.chart_type ? (
                <Badge variant="accent">
                  Graphique conseillé : {WIDGET_TYPE_LABELS[result.meta.chart_type]}
                </Badge>
              ) : null}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <DataTable columns={result.columns} columnTypes={result.column_types} rows={result.rows.slice(0, 500)} />
            {result.rows.length > 500 ? (
              <p className="mt-2 text-[11px] text-muted">500 premières lignes affichées sur {formatNumber(result.rows.length)}.</p>
            ) : null}
          </CardContent>
        </Card>
      ) : executing ? (
        <SpinnerBlock label="Exécution du plan…" />
      ) : null}

      {/* Historique */}
      {history.length > 0 ? (
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle className="flex items-center gap-2">
              <IconChip icon={History} /> Historique
            </CardTitle>
            <Button size="sm" variant="ghost" onClick={clearHistory}>
              Vider
            </Button>
          </CardHeader>
          <CardContent>
            <div className="space-y-1">
              {history.slice(0, 12).map((entry: AnalysisHistoryEntry) => (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => loadHistoryEntry(entry.id)}
                  className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-surface-2"
                >
                  <span className="min-w-0 flex-1 truncate">{entry.question}</span>
                  <span className="shrink-0 text-muted">{entry.datasetName}</span>
                  <Badge variant="default">{entry.plan.operation}</Badge>
                  <span className="shrink-0 text-[10px] text-muted">{formatDate(entry.createdAt)}</span>
                </button>
              ))}
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Ajout au dashboard */}
      <Dialog open={addToDashboardOpen} onOpenChange={setAddToDashboardOpen}>
        <DialogContent title="Ajouter au dashboard" description="Choisissez le dashboard et le type de visualisation.">
      {dataset ? (
        <AddToDashboardForm
          datasetId={datasetId}
          draft={widgetDraft ?? {}}
          summaries={summaries}
          onDone={() => setAddToDashboardOpen(false)}
        />
      ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

const NEW_DASHBOARD = "__new__";

const CHART_TYPES: WidgetType[] = [
  "bar",
  "line",
  "pie",
  "donut",
  "scatter",
  "table",
  "kpi",
  "heatmap",
  "histogram",
];

function AddToDashboardForm({
  datasetId,
  draft,
  summaries,
  onDone,
}: {
  datasetId: string;
  draft: Partial<WidgetConfig>;
  summaries: { dashboard_id: string; name: string }[];
  onDone: () => void;
}) {
  const { open, create, addWidget } = useDashboardsStore();
  const [dashboardId, setDashboardId] = useState(summaries[0]?.dashboard_id ?? NEW_DASHBOARD);
  // Titre par défaut : l'alias de la métrique, sinon « Analyse »
  const [title, setTitle] = useState(draft.title || "Analyse");
  // Type de visualisation transmis par le studio (recommandation du moteur)
  const [type, setType] = useState<WidgetType>(draft.type ?? "bar");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      let targetId = dashboardId;
      if (!targetId || targetId === NEW_DASHBOARD) {
        const created = await create("Mon dashboard");
        targetId = created.dashboard_id;
      }
      await open(targetId);
      const plan = draft.query as AnalysisPlan;
      addWidget({
        contract_version: "1",
        widget_id: shortId("wgt"),
        title: title.trim() || "Analyse",
        type,
        dataset_id: datasetId,
        query: {
          operation: plan.operation,
          group_by: plan.group_by ?? [],
          metrics: plan.metrics ?? [],
          filters: plan.filters ?? [],
          order_by: plan.order_by ?? [],
          date_column: plan.date_column ?? null,
          grain: plan.grain ?? null,
          columns: plan.columns ?? null,
          limit: plan.limit ?? 1000,
        },
        appearance: draft.appearance ?? {
          mode: "auto",
          palette: [],
          area_opacity: 0.25,
          show_legend: true,
          show_grid: true,
        },
        layout: draft.layout ?? { x: 0, y: 0, w: 6, h: 4, min_w: 2, min_h: 2 },
      });
      onDone();
    } catch (exc) {
      setError(exc instanceof Error ? exc.message : String(exc));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      {error ? <ErrorNote message={error} /> : null}
      <Select
        value={dashboardId}
        onValueChange={setDashboardId}
        placeholder="Dashboard…"
        options={[
          ...summaries.map((s) => ({ value: s.dashboard_id, label: s.name })),
          { value: NEW_DASHBOARD, label: "+ Créer « Mon dashboard »" },
        ]}
      />
      <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Titre du widget" />
      <Select
        value={type}
        onValueChange={(v) => setType(v as WidgetType)}
        placeholder="Type de visualisation…"
        options={CHART_TYPES.map((t) => ({ value: t, label: WIDGET_TYPE_LABELS[t] }))}
      />
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onDone}>
          Annuler
        </Button>
        <Button variant="primary" disabled={busy} onClick={() => void submit()}>
          {busy ? "Ajout…" : "Ajouter"}
        </Button>
      </div>
    </div>
  );
}
