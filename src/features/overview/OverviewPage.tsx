import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { BarChart3, Database, LayoutDashboard, Sparkles, Table2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { IconChip } from "@/components/ui/icon-chip";
import { SpinnerBlock } from "@/components/ui/misc";
import { BrandMark } from "@/components/layout/BrandMark";
import { engine } from "@/services/engine";
import { useDatasetsStore } from "@/stores/datasetsStore";
import { useDashboardsStore } from "@/stores/dashboardsStore";
import { formatNumber } from "@/lib/utils";
import type { AIStatus, EngineHealth } from "@/types/contracts";

const ACTIONS = [
  {
    to: "/data",
    icon: Database,
    title: "Connecter des données",
    text: "Importez un CSV : schéma inféré, versions et synchronisation automatique.",
  },
  {
    to: "/analysis",
    icon: BarChart3,
    title: "Poser une question",
    text: "Le moteur IA traduit votre question en plan d'analyse validé, exécuté par Pandas.",
  },
  {
    to: "/dashboards",
    icon: LayoutDashboard,
    title: "Composer un dashboard",
    text: "Glissez-déposez des widgets : KPI, barres, courbes, camemberts, tableaux.",
  },
];

export function OverviewPage() {
  const { datasets, load: loadDatasets } = useDatasetsStore();
  const { summaries, loadSummaries } = useDashboardsStore();
  const [health, setHealth] = useState<EngineHealth | null>(null);
  const [ai, setAi] = useState<AIStatus | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    void loadDatasets();
    void loadSummaries();
  }, [loadDatasets, loadSummaries]);

  // Le moteur peut être encore en démarrage au premier rendu (mode Tauri).
  // On retente tant que la santé n'est pas confirmée, sans bloquer la page.
  useEffect(() => {
    let cancelled = false;
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const probe = () => {
      // La santé du moteur décide du réessai ; le statut IA reste facultatif
      // (fournisseur non configuré, pas de réseau…).
      engine
        .health()
        .then(async (h) => {
          const a = await engine.aiStatus().catch(() => null);
          return [h, a] as const;
        })
        .then(([h, a]) => {
          if (cancelled) return;
          setHealth(h);
          setAi(a);
          setReady(true);
        })
        .catch(() => {
          if (cancelled) return;
          setReady(true);
          attempt += 1;
          if (attempt <= 15) timer = setTimeout(probe, 2000);
        });
    };
    probe();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, []);

  if (!ready) return <SpinnerBlock label="Connexion au moteur local…" />;

  const totalRows = datasets.reduce((sum, d) => sum + d.row_count, 0);
  const online = health?.status === "ok";
  const provider =
    ai?.active_provider === "groq" ? "Groq" : ai?.active_provider === "ollama" ? "Ollama" : "—";

  const tiles = [
    { icon: Database, value: formatNumber(datasets.length), label: "jeux de données" },
    { icon: Table2, value: formatNumber(totalRows), label: "lignes indexées" },
    { icon: LayoutDashboard, value: formatNumber(summaries.length), label: "dashboards" },
    { icon: Sparkles, value: provider, label: "fournisseur IA" },
  ];

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {/* Bandeau de marque : mêmes couleurs que l'icône (marine + logo blanc) */}
      <div className="flex flex-wrap items-center gap-4 rounded-xl bg-brand px-5 py-5 text-brand-fg">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-brand-fg/10 ring-1 ring-brand-fg/15">
          <BrandMark className="h-6 w-auto" />
        </div>
        <div className="min-w-0">
          <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-brand-fg/60">
            DUNIA BI
          </p>
          <h1 className="text-lg font-semibold leading-tight">Vue d'ensemble</h1>
          <p className="mt-0.5 text-xs text-brand-fg/70">
            Business Intelligence locale : les données ne quittent jamais cette machine.
          </p>
        </div>
        <Badge
          variant="default"
          className="ml-auto shrink-0 border-brand-fg/25 bg-brand-fg/12 text-brand-fg"
        >
          {online ? "Moteur en ligne" : "Moteur hors ligne"}
        </Badge>
      </div>

      {/* Tuiles chiffrées */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {tiles.map((tile) => (
          <Card key={tile.label}>
            <CardContent className="flex items-start gap-3 pt-4">
              <IconChip icon={tile.icon} size="md" />
              <div className="min-w-0">
                <p className="truncate text-xl font-semibold tabular-nums leading-tight">
                  {tile.value}
                </p>
                <p className="text-xs text-muted">{tile.label}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Raccourcis */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {ACTIONS.map((action) => (
          <Link key={action.to} to={action.to} className="group">
            <Card className="h-full transition-colors group-hover:border-brand/40">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-sm">
                  <IconChip icon={action.icon} />
                  {action.title}
                </CardTitle>
                <CardDescription className="pt-1">{action.text}</CardDescription>
              </CardHeader>
            </Card>
          </Link>
        ))}
      </div>

      {/* État du moteur */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand text-brand-fg ring-1 ring-brand-fg/10">
              <BrandMark className="h-4 w-auto" />
            </span>
            État du moteur
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-2 text-xs">
          <Badge variant={online ? "success" : "danger"}>
            {online ? "En ligne" : "Hors ligne"}
          </Badge>
          <span className="text-muted">version {health?.engine_version ?? "—"}</span>
          <span className="text-muted">contrat v{health?.contract_version ?? "—"}</span>
          {ai ? (
            <span className="text-muted">
              IA :{" "}
              {ai.providers.map((p) => (
                <Badge
                  key={p.name}
                  variant={p.configured && p.reachable ? "success" : "default"}
                  className="ml-1"
                >
                  {p.name}
                </Badge>
              ))}
            </span>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
