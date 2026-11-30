"""Workspace Service — persistance des dashboards.

Le workspace stocke la configuration des widgets (références de datasets,
requêtes analytiques, apparence, disposition) mais jamais de copies de
datasets : les widgets recalculent leurs résultats à la volée.
"""

from __future__ import annotations

import json
import sqlite3
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path

from ..config import DB_PATH, ensure_dirs
from ..contracts import Dashboard, DashboardSummary, DashboardSaveRequest, WidgetConfig

_SCHEMA = """
CREATE TABLE IF NOT EXISTS dashboards (
    dashboard_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    widgets_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
"""


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


class WorkspaceStore:
    def __init__(self, db_path: Path | None = None):
        ensure_dirs()
        self.db_path = Path(db_path or DB_PATH)
        self._lock = threading.RLock()
        with self._connect() as conn:
            conn.executescript(_SCHEMA)

    def _connect(self):
        conn = sqlite3.connect(self.db_path, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        return conn

    def list_dashboards(self) -> list[DashboardSummary]:
        with self._lock, self._connect() as conn:
            rows = conn.execute(
                "SELECT dashboard_id, name, widgets_json, updated_at FROM dashboards ORDER BY updated_at DESC"
            ).fetchall()
        return [
            DashboardSummary(
                dashboard_id=r["dashboard_id"],
                name=r["name"],
                widget_count=len(json.loads(r["widgets_json"])),
                updated_at=r["updated_at"],
            )
            for r in rows
        ]

    def get_dashboard(self, dashboard_id: str) -> Dashboard:
        with self._lock, self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM dashboards WHERE dashboard_id = ?", (dashboard_id,)
            ).fetchone()
        if row is None:
            raise KeyError(f"Dashboard introuvable : {dashboard_id}")
        return Dashboard(
            dashboard_id=row["dashboard_id"],
            name=row["name"],
            widgets=[WidgetConfig(**w) for w in json.loads(row["widgets_json"])],
            created_at=row["created_at"],
            updated_at=row["updated_at"],
        )

    def save_dashboard(self, request: DashboardSaveRequest, dashboard_id: str | None = None) -> Dashboard:
        """Crée ou remplace un dashboard (remplacement atomique de la config)."""
        now = _now()
        with self._lock, self._connect() as conn:
            if dashboard_id:
                row = conn.execute(
                    "SELECT created_at FROM dashboards WHERE dashboard_id = ?", (dashboard_id,)
                ).fetchone()
                created_at = row["created_at"] if row else now
            else:
                dashboard_id = f"dash_{uuid.uuid4().hex[:10]}"
                created_at = now
            conn.execute(
                """
                INSERT INTO dashboards (dashboard_id, name, widgets_json, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(dashboard_id) DO UPDATE SET
                    name = excluded.name,
                    widgets_json = excluded.widgets_json,
                    updated_at = excluded.updated_at
                """,
                (
                    dashboard_id,
                    request.name,
                    json.dumps([w.model_dump() for w in request.widgets]),
                    created_at,
                    now,
                ),
            )
        return self.get_dashboard(dashboard_id)

    def delete_dashboard(self, dashboard_id: str) -> None:
        with self._lock, self._connect() as conn:
            conn.execute("DELETE FROM dashboards WHERE dashboard_id = ?", (dashboard_id,))

