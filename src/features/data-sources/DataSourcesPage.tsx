import { useEffect, useRef, useState } from "react";
import { Database, FileUp, RefreshCw, Trash2, Table2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { EmptyState, ErrorNote, Spinner, SpinnerBlock } from "@/components/ui/misc";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DataTable } from "@/components/data-table/DataTable";
import { engine } from "@/services/engine";
import { useDatasetsStore } from "@/stores/datasetsStore";
import { formatDate, formatNumber } from "@/lib/utils";
import type { DatasetMeta, DatasetPreview } from "@/types/contracts";

const STATUS_VARIANT: Record<DatasetMeta["status"], "success" | "accent" | "warning" | "danger"> = {
  available: "success",
  syncing: "accent",
  stale: "warning",
  error: "danger",
};

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      resolve(result.slice(result.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function DatasetDetail({ datasetId, onClose }: { datasetId: string; onClose: () => void }) {
  const [preview, setPreview] = useState<DatasetPreview | null>(null);
  const [loading, setLoading] = useState(true);
  const dataset = useDatasetsStore((s) => s.datasets.find((d) => d.dataset_id === datasetId));

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    engine
      .previewDataset(datasetId, 100)
      .then((data) => mounted && setPreview(data))
      .finally(() => mounted && setLoading(false));
    return () => {
      mounted = false;
    };
  }, [datasetId]);

  return (
    <DialogContent title="Détail du jeu de données" description={`Aperçu, schéma et profil — ${datasetId}`}>
      {loading || !preview ? (
        <SpinnerBlock />
      ) : (
        <Tabs defaultValue="preview">
          <TabsList>
            <TabsTrigger value="preview">Aperçu</TabsTrigger>
            <TabsTrigger value="schema">Schéma</TabsTrigger>
          </TabsList>
          <TabsContent value="preview" className="mt-3">
            <DataTable
              columns={preview.columns}
              columnTypes={preview.column_types}
              rows={preview.rows.slice(0, 50)}
              compact
            />
            <p className="mt-2 text-[11px] text-muted">
              {formatNumber(preview.row_count)} lignes au total · {preview.rows.length} affichées
            </p>
          </TabsContent>
          <TabsContent value="schema" className="mt-3">
            <DataTable
              columns={["name", "dtype", "missing", "unique", "examples"]}
              rows={(dataset?.columns ?? preview.columns.map((name) => ({
                name,
                dtype: preview.column_types[name],
                missing: 0,
                unique: null,
                examples: [],
              }))).map((column) => ({
                name: column.name,
                dtype: column.dtype,
                missing: column.missing,
                unique: column.unique,
                examples: column.examples.join(", "),
              }))}
              compact
            />
          </TabsContent>
        </Tabs>
      )}
      <div className="mt-4 flex justify-end">
        <Button variant="ghost" onClick={onClose}>
          Fermer
        </Button>
      </div>
    </DialogContent>
  );
}

function SchemaCard({ dataset }: { dataset: DatasetMeta }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Table2 className="h-3.5 w-3.5 text-accent" /> Schéma détecté
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-muted">
                <th className="py-1 pr-3 font-medium">Colonne</th>
                <th className="py-1 pr-3 font-medium">Type</th>
                <th className="py-1 pr-3 font-medium">Manquants</th>
                <th className="py-1 pr-3 font-medium">Uniques</th>
                <th className="py-1 font-medium">Exemples</th>
              </tr>
            </thead>
            <tbody>
              {dataset.columns.map((column) => (
                <tr key={column.name} className="border-t border-border/60">
                  <td className="py-1.5 pr-3 font-medium">{column.name}</td>
                  <td className="py-1.5 pr-3">
                    <Badge variant="default">{column.dtype}</Badge>
                  </td>
                  <td className="py-1.5 pr-3 tabular-nums">{formatNumber(column.missing)}</td>
                  <td className="py-1.5 pr-3 tabular-nums">{formatNumber(column.unique)}</td>
                  <td className="max-w-56 truncate py-1.5 text-muted">{column.examples.join(", ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}

export function DataSourcesPage() {
  const { datasets, loading, error, load, importCsv, sync, remove } = useDatasetsStore();
  const [importing, setImporting] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [datasetName, setDatasetName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void load();
  }, [load]);

  const handleImport = async () => {
    if (!file) return;
    setImporting(true);
    try {
      const name = datasetName.trim() || file.name.replace(/\.[^.]+$/, "");
      await importCsv(name, file.name, await fileToBase64(file));
      setImportOpen(false);
      setFile(null);
      setDatasetName("");
    } finally {
      setImporting(false);
    }
  };

  const handleSync = async (datasetId: string) => {
    setSyncingId(datasetId);
    try {
      await sync(datasetId);
    } finally {
      setSyncingId(null);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-semibold">Data Sources</h1>
          <p className="text-xs text-muted">
            Importez vos CSV : le moteur détecte le schéma, publie une version et le reste du calcul se fait localement.
          </p>
        </div>
        <Button variant="primary" onClick={() => setImportOpen(true)}>
          <FileUp className="h-4 w-4" /> Importer un CSV
        </Button>
      </div>

      {error ? <ErrorNote message={error} /> : null}

      {loading ? (
        <SpinnerBlock />
      ) : datasets.length === 0 ? (
        <EmptyState
          icon={<Database className="h-7 w-7" />}
          title="Aucune source de données"
          description="Importez un fichier CSV pour commencer : le schéma sera inféré automatiquement (dates, nombres, catégories)."
          action={
            <Button variant="primary" onClick={() => setImportOpen(true)}>
              <FileUp className="h-4 w-4" /> Importer un CSV
            </Button>
          }
        />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {datasets.map((dataset) => (
              <Card key={dataset.dataset_id}>
                <CardHeader className="flex-row items-start justify-between gap-2 space-y-0">
                  <div className="min-w-0">
                    <CardTitle className="truncate">{dataset.name}</CardTitle>
                    <p className="mt-0.5 text-[11px] text-muted">
                      {dataset.source_filename ?? "—"} · v{dataset.dataset_version} ·{" "}
                      {formatNumber(dataset.row_count)} lignes · {dataset.columns.length} colonnes
                    </p>
                    <p className="mt-0.5 text-[10px] text-muted">
                      Synchronisé le {formatDate(dataset.last_successful_sync)}
                    </p>
                  </div>
                  <Badge variant={STATUS_VARIANT[dataset.status]}>
                    {dataset.status === "available" ? "Disponible" : dataset.status === "syncing" ? "Sync…" : dataset.status === "stale" ? "Obsolète" : "Erreur"}
                  </Badge>
                </CardHeader>
                <CardContent>
                  {dataset.error ? <ErrorNote message={dataset.error} className="mb-3" /> : null}
                  <div className="flex flex-wrap items-center gap-2">
                    <Button size="sm" variant="secondary" onClick={() => setDetailId(dataset.dataset_id)}>
                      <Table2 className="h-3.5 w-3.5" /> Aperçu
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={syncingId === dataset.dataset_id}
                      onClick={() => void handleSync(dataset.dataset_id)}
                    >
                      {syncingId === dataset.dataset_id ? (
                        <Spinner className="h-3.5 w-3.5" />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5" />
                      )}
                      Synchroniser
                    </Button>
                    <Button size="sm" variant="danger" onClick={() => void remove(dataset.dataset_id)}>
                      <Trash2 className="h-3.5 w-3.5" /> Supprimer
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
          {datasets.map((dataset) => (
            <SchemaCard key={`schema-${dataset.dataset_id}`} dataset={dataset} />
          ))}
        </div>
      )}

      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent title="Importer un CSV" description="Le fichier reste sur cette machine : il est copié dans le stockage local du moteur.">
          <div className="space-y-3">
            <Field label="Nom du jeu de données" hint="Laissez vide pour utiliser le nom du fichier.">
              <Input value={datasetName} onChange={(e) => setDatasetName(e.target.value)} placeholder="Ventes 2025" />
            </Field>
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                const dropped = e.dataTransfer.files[0];
                if (dropped) setFile(dropped);
              }}
              onClick={() => fileInput.current?.click()}
              className={
                dragActive
                  ? "cursor-pointer rounded-xl border-2 border-dashed border-accent bg-accent/5 px-4 py-8 text-center"
                  : "cursor-pointer rounded-xl border-2 border-dashed border-border px-4 py-8 text-center hover:bg-surface-2"
              }
            >
              <FileUp className="mx-auto mb-2 h-6 w-6 text-muted" />
              <p className="text-sm font-medium">{file ? file.name : "Déposez un fichier CSV ici"}</p>
              <p className="mt-1 text-[11px] text-muted">
                {file ? `${formatNumber(Math.round(file.size / 1024))} Ko` : "ou cliquez pour parcourir"}
              </p>
              <input
                ref={fileInput}
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </div>
            {error ? <ErrorNote message={error} /> : null}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setImportOpen(false)}>
                Annuler
              </Button>
              <Button variant="primary" disabled={!file || importing} onClick={() => void handleImport()}>
                {importing ? "Importation…" : "Importer"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {detailId ? <DatasetDetail datasetId={detailId} onClose={() => setDetailId(null)} /> : null}
    </div>
  );
}
