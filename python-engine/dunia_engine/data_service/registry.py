"""Registre des datasets : métadonnées SQLite + gestion du cycle de vie.

Le registre implémente le pipeline du Data Service :
ajout de source -> import -> validation -> publication d'une version ->
synchronisation -> statuts (available / syncing / stale / error).

La synchronisation s'effectue dans un fichier temporaire : la version active
n'est remplacée qu'après validation réussie, sinon la dernière version valide
est conservée et l'erreur est journalisée.
"""

from __future__ import annotations

import json
import re
import shutil
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd

from ..config import DATASETS_DIR, DB_PATH, DEFAULT_SYNC_INTERVAL_SECONDS, ensure_dirs
from ..contracts import ColumnSchema, DatasetMeta, DatasetPreview
from . import storage

_SCHEMA = """
CREATE TABLE IF NOT EXISTS datasets (
    dataset_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    source_type TEXT NOT NULL DEFAULT 'csv_file',
    format TEXT NOT NULL,
    schema_version INTEGER NOT NULL DEFAULT 1,
    dataset_version INTEGER NOT NULL DEFAULT 1,
    sync_interval_seconds INTEGER,
    status TEXT NOT NULL DEFAULT 'available',
    last_successful_sync TEXT,
    row_count INTEGER NOT NULL DEFAULT 0,
    columns_json TEXT NOT NULL DEFAULT '[]',
    source_filename TEXT,
    error TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
"""


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _slug(text: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", text.lower()).strip("_")
    return slug or "dataset"


class DatasetRegistry:
    """Accès concurrent-safe au registre SQLite + cache fichiers."""

    def __init__(self, db_path: Path = DB_PATH, datasets_dir: Path = DATASETS_DIR):
        ensure_dirs()
        self.db_path = Path(db_path)
        self.datasets_dir = Path(datasets_dir)
        self._lock = threading.RLock()
        self._cache: dict[str, pd.DataFrame] = {}
        with self._connect() as conn:
            conn.executescript(_SCHEMA)

    # -- connexion ---------------------------------------------------------
    def _connect(self):
        import sqlite3

        conn = sqlite3.connect(self.db_path, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        return conn

    # -- paramètres applicatifs (fournisseur IA actif, etc.) ---------------
    def get_setting(self, key: str, default: str | None = None) -> str | None:
        with self._lock, self._connect() as conn:
            row = conn.execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
        return row["value"] if row else default

    def set_setting(self, key: str, value: str) -> None:
        with self._lock, self._connect() as conn:
            conn.execute(
                "INSERT INTO settings (key, value) VALUES (?, ?) "
                "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                (key, value),
            )

    # -- chemins -----------------------------------------------------------
    def dataset_dir(self, dataset_id: str) -> Path:
        return self.datasets_dir / dataset_id

    # -- lecture -----------------------------------------------------------
    def list_datasets(self) -> list[DatasetMeta]:
        with self._lock, self._connect() as conn:
            rows = conn.execute("SELECT * FROM datasets ORDER BY name").fetchall()
        return [self._row_to_meta(r) for r in rows]

    def get_dataset(self, dataset_id: str) -> DatasetMeta:
        with self._lock, self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM datasets WHERE dataset_id = ?", (dataset_id,)
            ).fetchone()
        if row is None:
            raise KeyError(f"Dataset introuvable : {dataset_id}")
        return self._row_to_meta(row)

    def load_dataframe(self, dataset_id: str) -> pd.DataFrame:
        """Charge le dataset (cache mémoire par version)."""
        meta = self.get_dataset(dataset_id)
        cache_key = f"{meta.dataset_id}:{meta.dataset_version}"
        cached = self._cache.get(cache_key)
        if cached is not None:
            return cached
        df = storage.load_dataframe(self.dataset_dir(dataset_id), meta.format)
        self._cache = {cache_key: df}  # cache volontairement mono-dataset
        return df

    def preview(self, dataset_id: str, limit: int = 50) -> DatasetPreview:
        meta = self.get_dataset(dataset_id)
        df = self.load_dataframe(dataset_id)
        sample = df.head(limit)
        return DatasetPreview(
            dataset_id=dataset_id,
            columns=[str(c) for c in df.columns],
            column_types={str(c): storage.logical_dtype(df[c]) for c in df.columns},
            rows=storage.dataframe_to_json_rows(sample),
            row_count=meta.row_count,
        )

    # -- import / sync ------------------------------------------------------
    def import_csv(
        self,
        name: str,
        data: bytes,
        filename: str | None = None,
        sync_interval_seconds: int | None = None,
        dataset_id: str | None = None,
    ) -> DatasetMeta:
        """Importe un CSV, valide le schéma et publie la version 1."""
        with self._lock:
            df = storage.read_csv_bytes(data)
            df = storage.normalize_dtypes(df)
            columns = storage.describe_columns(df)
            if not columns:
                raise ValueError("Le fichier ne contient aucune colonne exploitable")

            dataset_id = dataset_id or f"ds_{_slug(name)}_{uuid.uuid4().hex[:6]}"
            now = _now()
            directory = self.dataset_dir(dataset_id)
            # écriture dans un répertoire temporaire puis promotion
            staging = directory.with_suffix(".tmp")
            if staging.exists():
                shutil.rmtree(staging)
            fmt = storage.save_dataframe(df, staging, "parquet")
            if directory.exists():
                shutil.rmtree(directory)
            staging.rename(directory)

            with self._connect() as conn:
                conn.execute(
                    """
                    INSERT INTO datasets (
                        dataset_id, name, source_type, format, schema_version,
                        dataset_version, sync_interval_seconds, status,
                        last_successful_sync, row_count, columns_json,
                        source_filename, error, created_at, updated_at
                    ) VALUES (?, ?, 'csv_file', ?, 1, 1, ?, 'available', ?, ?, ?, ?, NULL, ?, ?)
                    ON CONFLICT(dataset_id) DO UPDATE SET
                        name = excluded.name,
                        format = excluded.format,
                        dataset_version = datasets.dataset_version + 1,
                        sync_interval_seconds = excluded.sync_interval_seconds,
                        status = 'available',
                        last_successful_sync = excluded.last_successful_sync,
                        row_count = excluded.row_count,
                        columns_json = excluded.columns_json,
                        source_filename = excluded.source_filename,
                        error = NULL,
                        updated_at = excluded.updated_at
                    """,
                    (
                        dataset_id,
                        name,
                        fmt,
                        sync_interval_seconds or DEFAULT_SYNC_INTERVAL_SECONDS,
                        now,
                        int(len(df)),
                        json.dumps([c.model_dump() for c in columns]),
                        filename,
                        now,
                        now,
                    ),
                )
            # conserve une copie source pour la synchronisation
            (directory / "source.csv").write_bytes(data)
            self._cache.pop(f"{dataset_id}:1", None)
            return self.get_dataset(dataset_id)

    def sync(self, dataset_id: str) -> DatasetMeta:
        """Rejoue la source enregistrée ; échec -> dernière version valide conservée."""
        meta = self.get_dataset(dataset_id)
        directory = self.dataset_dir(dataset_id)
        source = directory / "source.csv"
        if not source.exists():
            raise ValueError("Aucune source enregistrée pour la synchronisation")
        self._set_status(dataset_id, "syncing")
        try:
            df = storage.normalize_dtypes(storage.read_csv_path(source))
            columns = storage.describe_columns(df)
            staging = directory.with_suffix(".sync")
            if staging.exists():
                shutil.rmtree(staging)
            fmt = storage.save_dataframe(df, staging, "parquet")
            old_data = directory / f"data.{meta.format}"
            backup = directory / f"data.{meta.format}.bak"
            if old_data.exists():
                shutil.copy2(old_data, backup)
            for item in staging.iterdir():
                shutil.copy2(item, directory / item.name)
            shutil.rmtree(staging)
            if backup.exists():
                backup.unlink()
            now = _now()
            with self._lock, self._connect() as conn:
                conn.execute(
                    """
                    UPDATE datasets SET
                        format = ?, dataset_version = dataset_version + 1,
                        status = 'available', last_successful_sync = ?,
                        row_count = ?, columns_json = ?, error = NULL, updated_at = ?
                    WHERE dataset_id = ?
                    """,
                    (
                        fmt,
                        now,
                        int(len(df)),
                        json.dumps([c.model_dump() for c in columns]),
                        now,
                        dataset_id,
                    ),
                )
            self._cache.clear()
            return self.get_dataset(dataset_id)
        except Exception as exc:  # noqa: BLE001 - on conserve la version valide
            now = _now()
            with self._lock, self._connect() as conn:
                conn.execute(
                    "UPDATE datasets SET status = 'error', error = ?, updated_at = ? "
                    "WHERE dataset_id = ?",
                    (str(exc), now, dataset_id),
                )
            raise

    def delete(self, dataset_id: str) -> None:
        with self._lock:
            with self._connect() as conn:
                conn.execute("DELETE FROM datasets WHERE dataset_id = ?", (dataset_id,))
            directory = self.dataset_dir(dataset_id)
            if directory.exists():
                shutil.rmtree(directory)
            self._cache.clear()

    # -- interne -----------------------------------------------------------
    def _set_status(self, dataset_id: str, status: str) -> None:
        with self._lock, self._connect() as conn:
            conn.execute(
                "UPDATE datasets SET status = ?, updated_at = ? WHERE dataset_id = ?",
                (status, _now(), dataset_id),
            )

    @staticmethod
    def _row_to_meta(row) -> DatasetMeta:
        columns = [ColumnSchema(**c) for c in json.loads(row["columns_json"])]
        return DatasetMeta(
            dataset_id=row["dataset_id"],
            name=row["name"],
            source_type=row["source_type"],
            format=row["format"],
            schema_version=row["schema_version"],
            dataset_version=row["dataset_version"],
            sync_interval_seconds=row["sync_interval_seconds"],
            status=row["status"],
            last_successful_sync=row["last_successful_sync"],
            row_count=row["row_count"],
            columns=columns,
            source_filename=row["source_filename"],
            error=row["error"],
        )
