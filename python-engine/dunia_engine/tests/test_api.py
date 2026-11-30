"""Tests d'intégration de l'API locale (FastAPI TestClient, aucun serveur requis)."""

from __future__ import annotations

import base64

import pytest
from fastapi.testclient import TestClient

from dunia_engine.ai_service.service import AIService
from dunia_engine.contracts import AnalysisPlan, MetricSpec
from dunia_engine.data_service.registry import DatasetRegistry
from dunia_engine.server.app import create_app
from dunia_engine.workspace_service.store import WorkspaceStore

from .conftest import build_sales_csv


@pytest.fixture()
def client(registry: DatasetRegistry) -> TestClient:
    app = create_app(
        registry=registry,
        workspace=WorkspaceStore(registry.db_path),
        ai=AIService(registry),
        token=None,
    )
    with TestClient(app) as test_client:
        yield test_client


def test_health(client: TestClient):
    response = client.get("/api/v1/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_dataset_flow_import_preview_execute(client: TestClient):
    # import
    response = client.post(
        "/api/v1/datasets/import",
        json={
            "name": "Ventes",
            "filename": "ventes.csv",
            "csv_base64": base64.b64encode(build_sales_csv()).decode(),
        },
    )
    assert response.status_code == 200, response.text
    dataset_id = response.json()["dataset_id"]

    # preview
    preview = client.get(f"/api/v1/datasets/{dataset_id}/preview").json()
    assert preview["row_count"] == 120

    # exécution d'un plan
    plan = {
        "operation": "kpi",
        "dataset": dataset_id,
        "metrics": [{"column": "chiffre_affaires", "function": "sum", "alias": "ca"}],
    }
    result = client.post("/api/v1/analyze/execute", json={"plan": plan})
    assert result.status_code == 200, result.text
    body = result.json()
    assert body["rows"][0]["ca"] > 0
    # Le résultat expose l'aperçu Pandas et le type de graphique conseillé
    assert body["meta"]["chart_type"] == "kpi"
    assert 'pd.DataFrame([{"ca":' in body["meta"]["pandas"]


def test_invalid_plan_returns_422_with_issues(client: TestClient):
    dataset_id = client.post(
        "/api/v1/datasets/import",
        json={"name": "Ventes", "csv_base64": base64.b64encode(build_sales_csv()).decode()},
    ).json()["dataset_id"]
    plan = {
        "operation": "group_aggregate",
        "dataset": dataset_id,
        "group_by": ["colonne_inexistante"],
        "metrics": [{"column": "quantite", "function": "sum"}],
    }
    response = client.post("/api/v1/analyze/execute", json={"plan": plan})
    assert response.status_code == 422
    assert response.json()["detail"]["issues"]


def test_unknown_dataset_returns_404(client: TestClient):
    plan = AnalysisPlan(
        operation="kpi", dataset="ds_absent", metrics=[MetricSpec(column="x", function="sum")]
    )
    response = client.post("/api/v1/analyze/execute", json={"plan": plan.model_dump()})
    assert response.status_code == 404


def test_token_enforcement():
    registry = DatasetRegistry()
    app = create_app(registry=registry, token="secret-token")
    with TestClient(app) as client:
        assert client.get("/api/v1/datasets").status_code == 401
        assert (
            client.get("/api/v1/datasets", headers={"X-Dunia-Token": "secret-token"}).status_code
            == 200
        )
        # la santé reste publique pour le diagnostic
        assert client.get("/api/v1/health").status_code == 200


def test_dashboard_crud(client: TestClient):
    widget = {
        "widget_id": "w1",
        "title": "CA par région",
        "type": "bar",
        "dataset_id": "ds_x",
        "query": {
            "operation": "group_aggregate",
            "group_by": ["region"],
            "metrics": [{"column": "chiffre_affaires", "function": "sum"}],
        },
        "appearance": {"palette": ["#6478F9"], "show_legend": True},
        "layout": {"x": 0, "y": 0, "w": 6, "h": 4},
    }
    created = client.post("/api/v1/workspaces", json={"name": "Ventes 2025", "widgets": [widget]})
    assert created.status_code == 200, created.text
    dashboard_id = created.json()["dashboard_id"]

    fetched = client.get(f"/api/v1/workspaces/{dashboard_id}").json()
    assert fetched["widgets"][0]["title"] == "CA par région"
    assert fetched["widgets"][0]["appearance"]["palette"] == ["#6478F9"]

    # remplacement atomique
    updated = client.put(
        f"/api/v1/workspaces/{dashboard_id}",
        json={"name": "Renommé", "widgets": [widget, {**widget, "widget_id": "w2"}]},
    ).json()
    assert updated["name"] == "Renommé"
    assert len(updated["widgets"]) == 2

    listing = client.get("/api/v1/workspaces").json()
    assert listing[0]["widget_count"] == 2

    assert client.delete(f"/api/v1/workspaces/{dashboard_id}").status_code == 200
    assert client.get(f"/api/v1/workspaces/{dashboard_id}").status_code == 404
