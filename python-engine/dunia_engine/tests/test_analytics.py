"""Tests du moteur analytique : validation stricte + exécution déterministe."""

from __future__ import annotations

import pytest

from dunia_engine.analytics_service.execute import execute_plan
from dunia_engine.analytics_service.validate import PlanValidationError, validate_plan
from dunia_engine.contracts import AnalysisPlan, FilterCondition, MetricSpec, OrderSpec
from dunia_engine.data_service.registry import DatasetRegistry


def run(registry: DatasetRegistry, dataset_id: str, plan: AnalysisPlan):
    meta = registry.get_dataset(dataset_id)
    validate_plan(plan, meta)
    df = registry.load_dataframe(dataset_id)
    return execute_plan(plan, df, meta)


# -- validation -------------------------------------------------------------

def test_unknown_column_is_rejected(registry: DatasetRegistry, sales_dataset):
    plan = AnalysisPlan(
        operation="group_aggregate",
        dataset=sales_dataset.dataset_id,
        group_by=["inconnue"],
        metrics=[MetricSpec(column="quantite", function="sum")],
    )
    with pytest.raises(PlanValidationError) as exc:
        validate_plan(plan, sales_dataset)
    assert any("inconnue" in i.message for i in exc.value.issues)


def test_sum_on_string_column_is_rejected(registry: DatasetRegistry, sales_dataset):
    plan = AnalysisPlan(
        operation="group_aggregate",
        dataset=sales_dataset.dataset_id,
        group_by=["region"],
        metrics=[MetricSpec(column="region", function="sum")],
    )
    with pytest.raises(PlanValidationError):
        validate_plan(plan, sales_dataset)


def test_unknown_operator_is_rejected(sales_dataset):
    # Le Literal Pydantic bloque déjà l'opérateur inconnu à la construction
    from pydantic import ValidationError

    with pytest.raises(ValidationError):
        AnalysisPlan(
            operation="filter",
            dataset=sales_dataset.dataset_id,
            filters=[FilterCondition(column="quantite", operator="regex", value="x")],  # type: ignore[arg-type]
        )
    # Et le validateur le refuse aussi si le plan est cadré autrement
    plan = AnalysisPlan.model_construct(
        operation="filter",
        dataset=sales_dataset.dataset_id,
        filters=[FilterCondition.model_construct(column="quantite", operator="regex", value="x")],
    )
    with pytest.raises(PlanValidationError):
        validate_plan(plan, sales_dataset)


def test_excessive_limit_is_rejected(sales_dataset):
    plan = AnalysisPlan(
        operation="filter",
        dataset=sales_dataset.dataset_id,
        filters=[FilterCondition(column="quantite", operator=">", value=1)],
        limit=999_999,
    )
    with pytest.raises(PlanValidationError):
        validate_plan(plan, sales_dataset)


# -- exécution ---------------------------------------------------------------

def test_group_aggregate_sums_per_region_and_product(registry: DatasetRegistry, sales_dataset):
    plan = AnalysisPlan(
        operation="group_aggregate",
        dataset=sales_dataset.dataset_id,
        group_by=["region"],
        metrics=[
            MetricSpec(column="chiffre_affaires", function="sum", alias="total_ca"),
            MetricSpec(column="quantite", function="avg", alias="panier_moyen"),
        ],
        order_by=[OrderSpec(column="total_ca", direction="desc")],
    )
    result = run(registry, sales_dataset.dataset_id, plan)
    assert result.columns == ["region", "total_ca", "panier_moyen"]
    total = sum(row["total_ca"] for row in result.rows)
    expected = registry.load_dataframe(sales_dataset.dataset_id)["chiffre_affaires"].sum()
    assert total == pytest.approx(expected, rel=1e-9)
    # tri décroissant appliqué
    assert result.rows[0]["total_ca"] >= result.rows[-1]["total_ca"]


def test_kpi_returns_single_row(registry: DatasetRegistry, sales_dataset):
    plan = AnalysisPlan(
        operation="kpi",
        dataset=sales_dataset.dataset_id,
        metrics=[
            MetricSpec(column="chiffre_affaires", function="sum", alias="ca_total"),
            MetricSpec(column="quantite", function="max", alias="max_qte"),
        ],
    )
    result = run(registry, sales_dataset.dataset_id, plan)
    assert result.rows[0]["ca_total"] == pytest.approx(10.5 * sum((i % 7) + 1 for i in range(120)))


def test_filter_with_in_operator(registry: DatasetRegistry, sales_dataset):
    plan = AnalysisPlan(
        operation="filter",
        dataset=sales_dataset.dataset_id,
        filters=[FilterCondition(column="region", operator="in", value=["Nord"])],
    )
    result = run(registry, sales_dataset.dataset_id, plan)
    assert {row["region"] for row in result.rows} == {"Nord"}
    assert result.meta.row_count == 60


def test_trend_builds_periods_and_growth(registry: DatasetRegistry, sales_dataset):
    plan = AnalysisPlan(
        operation="trend",
        dataset=sales_dataset.dataset_id,
        date_column="date",
        grain="month",
        metrics=[MetricSpec(column="chiffre_affaires", function="sum", alias="ca_mensuel")],
    )
    result = run(registry, sales_dataset.dataset_id, plan)
    assert "period" in result.columns and "ca_mensuel_growth_pct" in result.columns
    # périodes ordonnées chronologiquement
    assert result.rows == sorted(result.rows, key=lambda r: r["period"])
    # la première période n'a pas de croissance
    assert result.rows[0]["ca_mensuel_growth_pct"] is None


def test_corr_produces_numeric_matrix(registry: DatasetRegistry, sales_dataset):
    plan = AnalysisPlan(
        operation="corr",
        dataset=sales_dataset.dataset_id,
        columns=["quantite", "chiffre_affaires"],
    )
    result = run(registry, sales_dataset.dataset_id, plan)
    assert result.rows[0]["quantite"] == pytest.approx(1.0)
    assert abs(result.rows[0]["chiffre_affaires"] - 1.0) < 1e-9


def test_describe_reports_missing_and_stats(registry: DatasetRegistry, sales_dataset):
    plan = AnalysisPlan(operation="describe", dataset=sales_dataset.dataset_id)
    result = run(registry, sales_dataset.dataset_id, plan)
    rows = {r["column"]: r for r in result.rows}
    assert rows["quantite"]["dtype"] == "integer"
    assert rows["quantite"]["missing"] == 0
    assert rows["quantite"]["mean"] is not None
