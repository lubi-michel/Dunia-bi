import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { BarChart3, Database, LayoutDashboard, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { SpinnerBlock } from "@/components/ui/misc";
import { engine } from "@/services/engine";
import { useDatasetsStore } from "@/stores/datasetsStore";
import { useDashboardsStore } from "@/stores/dashboardsStore";
import { formatNumber } from "@/lib/utils";
import type { AIStatus, EngineHealth } from "@/types/contracts";

export function OverviewPage() {
  const { datasets, load: loadDatasets } = useDatasetsStore();
  const { summaries, loadSummaries } = useDashboardsStore();
  const [health, setHealth] = useState<EngineHealth | null>(null);
  const [ai, setAi] = useState<AIStatus | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    void loadDatasets();
    void loadSummaries();
    Promise.all([engine.health(), engine.aiStatus()])
      .then(([h, a]) => {
        setHealth(h);
        setAi(a);
      })
      .catch(() => undefined)
      .finally(() => setReady(true));
  }, [loadDatasets, loadSummaries]);

  if (!ready) return <SpinnerBlock label="Connexion au moteur local…" />;

  const totalRows = datasets.reduce((sum, d) => sum + d.row_count, 0);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-lg font-semibold">Overview</h1>
        <p className="text-xs text-muted">
          Votre espace de Business Intelligence local : les données ne quittent jamais cette machine.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card>
          <CardContent className="pt-4">
            <p className="text-2xl font-semibold tabular-nums">{datasets.length}</p>
            <p className="text-xs text-muted">jeux de données</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-2xl font-semibold tabular-nums">{formatNumber(totalRows)}</p>
            <p className="text-xs text-muted">lignes indexées</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-2xl font-semibold tabular-nums">{summaries.length}</p>
            <p className="text-xs text-muted">dashboards</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="truncate text-base font-semibold">
              {ai?.active_provider === "groq" ? "Groq" : ai?.active_provider === "ollama" ? "Ollama" : "—"}
            </p>
            <p className="text-xs text-muted">fournisseur IA</p>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {[
          { to: "/data", icon: Database, title: "Connecter des données", text: "Importez un CSV : schéma inféré, versions et synchronisation automatique." },
          { to: "/analysis", icon: BarChart3, title: "Poser une question", text: "Le moteur IA traduit votre question en plan d'analyse validé, exécuté par Pandas." },
          { to: "/dashboards", icon: LayoutDashboard, title: "Composer un dashboard", text: "Glissez-déposez des widgets : KPI, barres, courbes, camemberts, tableaux." },
        ].map((item) => (
          <Link key={item.to} to={item.to} className="group">
            <Card className="h-full transition-colors group-hover:border-accent/60">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-sm">
                  <item.icon className="h-4 w-4 text-accent" />
                  {item.title}
                </CardTitle>
                <CardDescription>{item.text}</CardDescription>
              </CardHeader>
            </Card>
          </Link>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <Sparkles className="h-4 w-4 text-accent" /> État du moteur
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-2 text-xs">
          <Badge variant={health?.status === "ok" ? "success" : "danger"}>
            {health?.status === "ok" ? "En ligne" : "Hors ligne"}</Badge>
          <span className="text-muted">version {health?.engine_version ?? "—"}</span>
          <span className="text-muted">contrat v{health?.contract_version ?? "—"}</span>
          {ai ? (
            <span className="text-muted">
              IA :{" "}
              {ai.providers.map((p) => (
                <Badge key={p.name} variant={p.configured && p.reachable ? "success" : "default"} className="ml-1">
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
