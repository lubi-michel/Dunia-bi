"""Tests de l'affichage des plans : aperçu Pandas + visualisation conseillée.

Ces fonctions ne font qu'illustrer le plan (jamais exécuté) : on vérifie la
syntaxe générée, l'alignement avec l'exécution, et le type de widget proposé.
"""

from __future__ import annotations

from dunia_engine.analytics_service.render import plan_to_pandas, suggest_chart_type
from dunia_engine.contracts import (
    AnalysisPlan,
    ColumnSchema,
    DatasetMeta,
    FilterCondition,
    MetricSpec,
    OrderSpec,
)


def make_meta(*columns: tuple[str, str]) -> DatasetMeta:
    return DatasetMeta(
        dataset_id="ds",
        name="Ventes",
        columns=[ColumnSchema(name=name, dtype=dtype) for name, dtype in columns],
    )


# -- plan_to_pandas ----------------------------------------------------------

def test_group_aggregate_snippet_matches_execution_order():
    plan = AnalysisPlan(
        operation="group_aggregate",
        dataset="ds",
        group_by=["region"],
        metrics=[MetricSpec(column="chiffre_affaires", function="sum", alias="ca")],
        order_by=[OrderSpec(column="ca", direction="desc")],
        limit=10,
    )
    code = plan_to_pandas(plan)

    assert 'df.groupby("region", dropna=False, observed=True)' in code
    assert '.agg(ca=("chiffre_affaires", "sum"))' in code
    assert ".reset_index()" in code
    assert 'result = result.sort_values(["ca"], ascending=[False])' in code
    assert "result = result.head(10)" in code


def test_avg_and_count_distinct_use_pandas_names():
    plan = AnalysisPlan(
        operation="group_aggregate",
        dataset="ds",
        group_by=["region"],
        metrics=[
            MetricSpec(column="quantite", function="avg", alias="moy"),
            MetricSpec(column="produit", function="count_distinct", alias="refs"),
        ],
    )
    code = plan_to_pandas(plan)

    assert '("quantite", "mean")' in code
    assert '("produit", "nunique")' in code


def test_non_identifier_alias_falls_back_to_starred_agg():
    plan = AnalysisPlan(
        operation="group_aggregate",
        dataset="ds",
        group_by=["region"],
        metrics=[MetricSpec(column="chiffre_affaires", function="sum", alias="ca total")],
    )
    code = plan_to_pandas(plan)

    assert '.agg(**{"ca total": ("chiffre_affaires", "sum")})' in code


def test_filters_render_as_pandas_conditions():
    plan = AnalysisPlan(
        operation="filter",
        dataset="ds",
        filters=[
            FilterCondition(column="region", operator="in", value=["Nord", "Sud"]),
            FilterCondition(column="chiffre_affaires", operator=">=", value=100),
            FilterCondition(column="produit", operator="is_null"),
        ],
    )
    code = plan_to_pandas(plan)

    assert 'df = df[df["region"].isin(["Nord", "Sud"])]' in code
    assert 'df = df[df["chiffre_affaires"] >= 100]' in code
    assert 'df = df[df["produit"].isna()]' in code


def test_kpi_snippet_is_a_single_row_dataframe():
    plan = AnalysisPlan(
        operation="kpi",
        dataset="ds",
        metrics=[
            MetricSpec(column="chiffre_affaires", function="sum", alias="ca"),
            MetricSpec(column="quantite", function="avg", alias="moy_qte"),
        ],
    )
    code = plan_to_pandas(plan)

    assert 'result = pd.DataFrame([{"ca": df["chiffre_affaires"].sum(),' in code
    assert '"moy_qte": df["quantite"].mean()' in code


def test_trend_snippet_groups_by_period_and_grows():
    plan = AnalysisPlan(
        operation="trend",
        dataset="ds",
        date_column="date",
        grain="month",
        metrics=[MetricSpec(column="chiffre_affaires", function="sum", alias="ca")],
    )
    code = plan_to_pandas(plan)

    assert 'pd.to_datetime(df["date"], errors="coerce").dt.to_period("M")' in code
    assert 'df.groupby("_period", dropna=True, observed=True)' in code
    assert 'result["ca_growth_pct"] = (result["ca"].pct_change() * 100).round(2)' in code


def test_corr_and_describe_snippets_reference_columns():
    corr = AnalysisPlan(
        operation="corr",
        dataset="ds",
        columns=["quantite", "chiffre_affaires"],
    )
    assert 'df["quantite", "chiffre_affaires"]' not in plan_to_pandas(corr)
    assert 'df[["quantite", "chiffre_affaires"]].corr(method="pearson")' in plan_to_pandas(corr)

    describe = AnalysisPlan(operation="describe", dataset="ds", columns=["quantite"])
    assert '.describe(include="all")' in plan_to_pandas(describe)


# -- suggest_chart_type ------------------------------------------------------

def _plan(operation: str, **kwargs) -> AnalysisPlan:
    return AnalysisPlan(operation=operation, dataset="ds", **kwargs)


def test_chart_type_by_operation():
    kpi = _plan("kpi", metrics=[MetricSpec(column="chiffre_affaires", function="sum")])
    trend = _plan(
        "trend",
        date_column="date",
        grain="month",
        metrics=[MetricSpec(column="chiffre_affaires", function="sum")],
    )
    corr = _plan("corr", columns=["quantite", "chiffre_affaires"])
    describe = _plan("describe", columns=["quantite"])
    table = _plan("filter")

    assert suggest_chart_type(kpi) == "kpi"
    assert suggest_chart_type(trend) == "line"
    assert suggest_chart_type(corr) == "heatmap"
    assert suggest_chart_type(describe) == "table"
    assert suggest_chart_type(table) == "table"


def test_chart_type_for_grouped_aggregate():
    meta = make_meta(("region", "string"), ("date", "datetime"), ("chiffre_affaires", "number"))
    grouped = _plan(
        "group_aggregate",
        group_by=["region"],
        metrics=[MetricSpec(column="chiffre_affaires", function="sum")],
    )
    ungrouped = _plan(
        "group_aggregate",
        metrics=[MetricSpec(column="chiffre_affaires", function="sum")],
    )
    over_date = _plan(
        "group_aggregate",
        group_by=["date"],
        metrics=[MetricSpec(column="chiffre_affaires", function="sum")],
    )

    assert suggest_chart_type(grouped, meta) == "bar"
    assert suggest_chart_type(ungrouped, meta) == "kpi"  # un seul chiffre
    assert suggest_chart_type(over_date, meta) == "line"  # axe temporel
