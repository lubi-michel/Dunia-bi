"""Tests du Data Service : import CSV, inférence, preview, cycle de sync."""

from __future__ import annotations

import pytest

from dunia_engine.data_service.registry import DatasetRegistry

from .conftest import build_sales_csv


def test_import_detects_schema_and_types(registry: DatasetRegistry):
    meta = registry.import_csv(name="Ventes", data=build_sales_csv(), filename="ventes.csv")

    dtypes = {c.name: c.dtype for c in meta.columns}
    assert dtypes["date"] == "datetime"
    assert dtypes["region"] == "category" or dtypes["region"] == "string"
    assert dtypes["quantite"] == "integer"
    assert dtypes["chiffre_affaires"] in ("number", "integer")
    assert meta.row_count == 120
    assert meta.status == "available"
    assert meta.dataset_version == 1
    assert meta.last_successful_sync is not None


def test_preview_returns_json_safe_rows(registry: DatasetRegistry, sales_dataset):
    preview = registry.preview(sales_dataset.dataset_id, limit=10)
    assert preview.row_count == 120
    assert len(preview.rows) == 10
    assert preview.column_types["date"] == "datetime"
    # Les dates sont sérialisées en ISO, jamais en Timestamp brut
    assert preview.rows[0]["date"].startswith("2025-")


def test_reimport_bumps_version(registry: DatasetRegistry, sales_dataset):
    updated = registry.import_csv(
        name="Ventes", data=build_sales_csv(rows=150), dataset_id=sales_dataset.dataset_id
    )
    assert updated.dataset_version == 2
    assert updated.row_count == 150


def test_sync_succeeds_and_bumps_version(registry: DatasetRegistry, sales_dataset):
    synced = registry.sync(sales_dataset.dataset_id)
    assert synced.status == "available"
    assert synced.dataset_version == 2


def test_sync_failure_keeps_last_valid_version(registry: DatasetRegistry, sales_dataset):
    source = registry.dataset_dir(sales_dataset.dataset_id) / "source.csv"
    source.write_bytes(b"")  # fichier vide : la lecture lève une erreur
    with pytest.raises(Exception):
        registry.sync(sales_dataset.dataset_id)
    meta = registry.get_dataset(sales_dataset.dataset_id)
    # La dernière version valide est conservée et l'erreur journalisée
    assert meta.status == "error"
    assert meta.error
    assert meta.row_count == 120
    df = registry.load_dataframe(sales_dataset.dataset_id)
    assert len(df) == 120


def test_delete_removes_metadata_and_files(registry: DatasetRegistry, sales_dataset):
    directory = registry.dataset_dir(sales_dataset.dataset_id)
    assert directory.exists()
    registry.delete(sales_dataset.dataset_id)
    assert not directory.exists()
    with pytest.raises(KeyError):
        registry.get_dataset(sales_dataset.dataset_id)


def test_semicolon_csv_is_supported(registry: DatasetRegistry):
    data = b"a;b;c\n1;x;2024-01-01\n2;y;2024-02-01\n"
    meta = registry.import_csv(name="Semi", data=data)
    assert [c.name for c in meta.columns] == ["a", "b", "c"]
