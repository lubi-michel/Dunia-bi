"""Tests du module IA — 100 % hors réseau : fournisseur factice injecté."""

from __future__ import annotations

import json

import pytest

from dunia_engine.ai_service.providers import LLMProvider
from dunia_engine.ai_service.service import (
    AIService,
    PlanGenerationError,
    extract_json,
)
from dunia_engine.contracts import (
    ExplainRequest,
    PlanGenerationRequest,
)
from dunia_engine.data_service.registry import DatasetRegistry


class FakeProvider(LLMProvider):
    name = "fake"
    model = "fake-1"

    def __init__(self, responses: list[str]):
        self.responses = list(responses)
        self.calls: list[list[dict[str, str]]] = []

    def chat(self, messages, json_mode: bool = False) -> str:
        self.calls.append(messages)
        return self.responses.pop(0)


def make_service(registry: DatasetRegistry, provider: LLMProvider) -> AIService:
    service = AIService(registry)
    service._provider = lambda: provider  # type: ignore[method-assign]
    service.active_provider_name = lambda: provider.name  # type: ignore[method-assign]
    return service


# -- extract_json ------------------------------------------------------------

def test_extract_json_handles_fences_and_prose():
    raw = '```json\n{"operation": "kpi"}\n```'
    assert extract_json(raw) == {"operation": "kpi"}
    assert extract_json('Voici le plan : {"operation": "kpi"} merci') == {"operation": "kpi"}
    with pytest.raises(json.JSONDecodeError):
        extract_json("pas du tout du json")


# -- génération de plan -------------------------------------------------------

def test_generate_plan_returns_validated_plan(registry: DatasetRegistry, sales_dataset):
    plan_json = json.dumps(
        {
            "operation": "group_aggregate",
            "dataset": "sera_ignoré",
            "group_by": ["region"],
            "metrics": [{"column": "chiffre_affaires", "function": "sum", "alias": "ca"}],
            "rationale": "Comparaison des régions",
        }
    )
    provider = FakeProvider([plan_json])
    service = make_service(registry, provider)

    response = service.generate_plan(
        PlanGenerationRequest(question="Quel CA par région ?", dataset_id=sales_dataset.dataset_id)
    )
    assert response.plan.dataset == sales_dataset.dataset_id  # forcé par le moteur
    assert response.rationale == "Comparaison des régions"
    assert response.provider == "fake"
    # L'aperçu Pandas et la visualisation conseillée accompagnent le plan
    assert response.pandas and 'df.groupby("region"' in response.pandas
    assert ".agg(ca=(\"chiffre_affaires\", \"sum\"))" in response.pandas
    assert response.chart_type == "bar"
    # Le contexte envoyé contient bien le schéma et le catalogue
    user_msg = provider.calls[0][-1]["content"]
    assert "chiffre_affaires" in user_msg and "group_aggregate" in user_msg


def test_invalid_plan_triggers_single_repair_call(registry: DatasetRegistry, sales_dataset):
    bad = json.dumps(
        {"operation": "group_aggregate", "group_by": ["region"], "metrics": []}  # métriques manquantes
    )
    good = json.dumps(
        {
            "operation": "group_aggregate",
            "group_by": ["region"],
            "metrics": [{"column": "quantite", "function": "sum"}],
        }
    )
    provider = FakeProvider([bad, good])
    service = make_service(registry, provider)

    response = service.generate_plan(
        PlanGenerationRequest(question="Somme des quantités par région", dataset_id=sales_dataset.dataset_id)
    )
    assert response.plan.metrics[0].column == "quantite"
    assert len(provider.calls) == 2  # appel initial + une seule réparation
    repair_msg = provider.calls[1][-1]["content"]
    assert "refusé" in repair_msg.lower() or "Erreurs" in repair_msg


def test_unrepairable_plan_raises(registry: DatasetRegistry, sales_dataset):
    provider = FakeProvider(["totalement invalide", "toujours invalide"])
    service = make_service(registry, provider)
    with pytest.raises(PlanGenerationError):
        service.generate_plan(
            PlanGenerationRequest(question="?", dataset_id=sales_dataset.dataset_id)
        )


# -- explication ---------------------------------------------------------------

def test_explain_returns_text(registry: DatasetRegistry, sales_dataset):
    provider = FakeProvider(["Les ventes du Nord dépassent celles du Sud de 12 %."])
    service = make_service(registry, provider)
    plan = PlanGenerationRequest(question="x", dataset_id=sales_dataset.dataset_id)
    del plan
    from dunia_engine.contracts import AnalysisPlan

    response = service.explain(
        ExplainRequest(
            question="Quelle région domine ?",
            plan=AnalysisPlan(operation="kpi", dataset=sales_dataset.dataset_id),
            result_summary={"rows": [{"region": "Nord", "ca": 1234}]},
        )
    )
    assert "Nord" in response.explanation
    assert response.provider == "fake"
