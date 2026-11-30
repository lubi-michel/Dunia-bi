/** Carte widget : exécution de la requête + rendu + actions d'en-tête. */
import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw, Settings2, Copy, Trash2, GripVertical, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/misc";
import { engine, EngineError } from "@/services/engine";
import type { AnalysisResult, WidgetConfig } from "@/types/contracts";
import { WidgetView } from "./WidgetView";

export function WidgetCard({
  widget,
  onConfigure,
  onDuplicate,
  onRemove,
}: {
  widget: WidgetConfig;
  onConfigure: () => void;
  onDuplicate: () => void;
  onRemove: () => void;
}) {
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const mounted = useRef(true);

  const execute = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const plan = { ...widget.query, dataset: widget.dataset_id } as Parameters<
        typeof engine.executePlan
      >[0];
      const execution = await engine.executePlan(plan);
      if (mounted.current) setResult(execution);
    } catch (exc) {
      if (mounted.current) {
        setError(exc instanceof EngineError ? exc.message : String(exc));
      }
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [widget.query, widget.dataset_id]);

  useEffect(() => {
    mounted.current = true;
    void execute();
    return () => {
      mounted.current = false;
    };
  }, [execute]);

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
      <div className="flex items-center gap-1.5 border-b border-border/60 px-3 py-2">
        <span className="widget-drag cursor-grab text-muted hover:text-foreground" title="Déplacer">
          <GripVertical className="h-3.5 w-3.5" />
        </span>
        <p className="min-w-0 flex-1 truncate text-xs font-semibold">{widget.title}</p>
        {loading ? <Spinner className="h-3 w-3" /> : null}
        <Button size="icon" variant="ghost" title="Rafraîchir" onClick={() => void execute()}>
          <RefreshCw className="h-3 w-3" />
        </Button>
        <Button size="icon" variant="ghost" title="Configurer" onClick={onConfigure}>
          <Settings2 className="h-3 w-3" />
        </Button>
        <Button size="icon" variant="ghost" title="Dupliquer" onClick={onDuplicate}>
          <Copy className="h-3 w-3" />
        </Button>
        <Button size="icon" variant="ghost" title="Supprimer" onClick={onRemove}>
          <Trash2 className="h-3 w-3 text-danger" />
        </Button>
      </div>
      <div className="min-h-0 flex-1 p-3">
        {error ? (
          <div className="flex h-full flex-col items-center justify-center gap-1.5 text-center">
            <AlertTriangle className="h-5 w-5 text-warning" />
            <p className="max-w-sm text-[11px] leading-relaxed text-muted">{error}</p>
            <Button size="sm" variant="secondary" onClick={() => void execute()}>
              Réessayer
            </Button>
          </div>
        ) : result ? (
          <WidgetView widget={widget} result={result} />
        ) : (
          <div className="flex h-full items-center justify-center text-xs text-muted">Chargement…</div>
        )}
      </div>
    </div>
  );
}
