"""Fixtures partagées : registre isolé dans un répertoire temporaire."""

from __future__ import annotations

import csv
import io
from pathlib import Path

import pytest

from dunia_engine.data_service.registry import DatasetRegistry


def build_sales_csv(rows: int = 120) -> bytes:
    """CSV de ventes minimal et déterministe (fixtures indépendantes du disque)."""
    buffer = io.StringIO()
    writer = csv.DictWriter(
        buffer, fieldnames=["date", "region", "produit", "quantite", "chiffre_affaires"]
    )
    writer.writeheader()
    regions = ["Nord", "Sud"]
    produits = ["Pro", "Lite"]
    for i in range(rows):
        writer.writerow(
            {
                "date": f"2025-{(i % 12) + 1:02d}-{(i % 27) + 1:02d}",
                "region": regions[i % 2],
                "produit": produits[i % 2],
                "quantite": (i % 7) + 1,
                "chiffre_affaires": round(10.5 * ((i % 7) + 1), 2),
            }
        )
    return buffer.getvalue().encode("utf-8")


@pytest.fixture()
def registry(tmp_path: Path) -> DatasetRegistry:
    return DatasetRegistry(
        db_path=tmp_path / "dunia.db", datasets_dir=tmp_path / "datasets"
    )


@pytest.fixture()
def sales_dataset(registry: DatasetRegistry):
    meta = registry.import_csv(
        name="Ventes", data=build_sales_csv(), filename="ventes.csv", sync_interval_seconds=None
    )
    return meta
