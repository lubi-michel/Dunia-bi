/** Page Settings : fournisseur IA (Groq / Ollama), test de connexion, thème. */
import { useEffect, useState } from "react";
import { Bot, Cloud, HardDrive, Moon, Settings2, SunMedium } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { IconChip } from "@/components/ui/icon-chip";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { ErrorNote, Spinner, SpinnerBlock } from "@/components/ui/misc";
import { engine, isTauri } from "@/services/engine";
import { useSettingsStore } from "@/stores/settingsStore";
import type { AIStatus, EngineHealth, ProviderInfo } from "@/types/contracts";

function ProviderCard({
  provider,
  active,
  onSwitch,
  onTest,
  testing,
}: {
  provider: ProviderInfo;
  active: boolean;
  onSwitch: () => void;
  onTest: () => void;
  testing: boolean;
}) {
  const ready = provider.configured && provider.reachable;
  return (
    <Card className={active ? "border-accent/60" : undefined}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm">
          {provider.name === "groq" ? <IconChip icon={Cloud} /> : <IconChip icon={HardDrive} />}
          {provider.name === "groq" ? "Groq (cloud)" : "Ollama (local)"}
          {active ? <Badge variant="accent">actif</Badge> : null}
        </CardTitle>
        <CardDescription>
          {provider.name === "groq"
            ? "Modèle distant via API — la clé reste dans le .env, jamais dans l'interface."
            : "Modèle local via l'API Ollama — vos données ne sortent pas de la machine."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Badge variant={provider.configured ? "success" : "default"}>
            {provider.configured ? "configuré" : "non configuré"}
          </Badge>
          <Badge variant={ready ? "success" : "warning"}>
            {ready ? "joignable" : "injoignable"}
          </Badge>
          {provider.model ? <span className="text-muted">{provider.model}</span> : null}
        </div>
        {provider.detail ? <p className="text-[11px] text-warning">{provider.detail}</p> : null}
        <div className="flex gap-2">
          <Button size="sm" variant={active ? "secondary" : "primary"} disabled={active || !provider.configured} onClick={onSwitch}>
            <Bot className="h-3.5 w-3.5" /> {active ? "Utilisé" : "Activer"}
          </Button>
          <Button size="sm" variant="secondary" disabled={testing || !provider.configured} onClick={onTest}>
            {testing ? <Spinner className="h-3.5 w-3.5" /> : null} Tester
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export function SettingsPage() {
  const { theme, toggleTheme } = useSettingsStore();
  const [ai, setAi] = useState<AIStatus | null>(null);
  const [health, setHealth] = useState<EngineHealth | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);

  const refresh = () => {
    engine
      .aiStatus()
      .then(setAi)
      .catch((exc) => setError(exc instanceof Error ? exc.message : String(exc)));
  };

  useEffect(() => {
    refresh();
    engine.health().then(setHealth).catch(() => undefined);
  }, []);

  const switchProvider = async (provider: "groq" | "ollama") => {
    setError(null);
    try {
      setAi(await engine.aiSwitchProvider(provider));
    } catch (exc) {
      setError(exc instanceof Error ? exc.message : String(exc));
    }
  };

  const testProvider = async () => {
    setTesting(true);
    setTestResult(null);
    setError(null);
    try {
      const response = await engine.aiTest();
      setTestResult(`${response.provider} · ${response.model} · ${response.latency_ms} ms — « ${response.answer} »`);
      refresh();
    } catch (exc) {
      setError(exc instanceof Error ? exc.message : String(exc));
    } finally {
      setTesting(false);
    }
  };

  if (!ai) return <SpinnerBlock label="Chargement des réglages…" />;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        icon={Settings2}
        title="Settings"
        description="Configuration du moteur local et du fournisseur d'intelligence artificielle."
      />

      {error ? <ErrorNote message={error} /> : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Intelligence artificielle</CardTitle>
          <CardDescription>
            Le LLM produit des plans d'analyse JSON déclaratifs, validés avant exécution. Aucun code généré n'est exécuté.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {ai.providers.map((provider) => (
            <ProviderCard
              key={provider.name}
              provider={provider}
              active={provider.name === ai.active_provider}
              onSwitch={() => void switchProvider(provider.name)}
              onTest={() => void testProvider()}
              testing={testing}
            />
          ))}
        </CardContent>
        {testResult ? (
          <CardContent>
            <p className="rounded-lg border border-success/30 bg-success/8 px-3 py-2 text-xs text-success">
              {testResult}
            </p>
          </CardContent>
        ) : null}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Apparence</CardTitle>
        </CardHeader>
        <CardContent>
          <Button variant="secondary" onClick={toggleTheme}>
            {theme === "dark" ? <SunMedium className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            {theme === "dark" ? "Mode clair" : "Mode sombre"}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Moteur</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1 text-xs text-muted">
          <p>
            Version : <span className="text-foreground">{health?.engine_version ?? "—"}</span> · Contrat JSON v
            <span className="text-foreground">{health?.contract_version ?? "—"}</span>
          </p>
          <p>
            Mode : <span className="text-foreground">{isTauri() ? "application de bureau (Tauri)" : "navigateur (développement)"}</span>
          </p>
          <p>
            Stockage local : <span className="break-all text-foreground">{health?.data_dir ?? "—"}</span>
          </p>
          <p className="pt-2 text-[11px]">
            La clé API Groq est lue par le moteur depuis le fichier <code>.env</code> (variables{" "}
            <code>groq_api</code> ou <code>GROQ_API_KEY</code>) et n'est jamais exposée au frontend.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
