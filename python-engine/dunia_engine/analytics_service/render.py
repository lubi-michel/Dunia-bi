"""Aperçu lisible d'un plan analytique (affichage uniquement).

Deux sorties, toutes deux purement informatives :

- ``plan_to_pandas`` : l'équivalent Pandas idiomatique du plan déclaratif,
  affiché dans l'interface pour rendre visible ce que le moteur exécute.
  Ces chaînes ne sont JAMAIS exécutées : le moteur n'appelle que les
  opérations du catalogue (``execute.py``).
- ``suggest_chart_type`` : le type de visualisation le mieux adapté au
  résultat attendu, utilisé comme valeur par défaut à l'ajout au dashboard.

Ces fonctions ne dépendent que du plan (et du schéma du dataset quand il est
fourni) : elles ne lisent jamais les données.
"""

from __future__ import annotations

import json
from keyword import iskeyword

from ..contracts import AnalysisPlan, DatasetMeta, FilterCondition, WidgetType
from .catalog import PERIOD_FREQ, PANDAS_FUNCS
from .validate import metric_alias

__all__ = ["plan_to_pandas", "suggest_chart_type"]


# --------------------------------------------------------------------------
# Littéraux Python
# --------------------------------------------------------------------------

def _col(name) -> str:
    """Littéral Python pour un nom de colonne : guillemets doubles, échappés."""
    return json.dumps(str(name), ensure_ascii=False)


def _lit(value) -> str:
    """Littéral Python pour une valeur de filtre (représentation lisible)."""
    if value is None:
        return "None"
    if isinstance(value, bool):
        return "True" if value else "False"
    if isinstance(value, str):
        return json.dumps(value, ensure_ascii=False)
    if isinstance(value, (list, tuple)):
        return "[" + ", ".join(_lit(v) for v in value) + "]"
    if isinstance(value, dict):
        return json.dumps(value, ensure_ascii=False)
    return repr(value)


def _dict_of(named: list[tuple[str, str]]) -> str:
    """{alias: expression} — clés toujours entre guillemets : syntaxe sûre."""
    pairs = ", ".join(f"{json.dumps(a, ensure_ascii=False)}: {e}" for a, e in named)
    return "{" + pairs + "}"


def _agg_call(named: list[tuple[str, str]]) -> str:
    """Appel `.agg(...)` : forme mot-clé si les alias sont des identifiants,
    sinon la forme `**{...}` — exactement celle exécutée par le moteur."""
    if all(alias.isidentifier() and not iskeyword(alias) for alias, _ in named):
        return ".agg(" + ", ".join(f"{alias}={expr}" for alias, expr in named) + ")"
    return ".agg(**" + _dict_of(named) + ")"


# --------------------------------------------------------------------------
# Plan -> Pandas
# --------------------------------------------------------------------------

def _condition(f: FilterCondition) -> str:
    """Traduit un filtre du plan en expression booléenne Pandas."""
    col, op = _col(f.column), f.operator
    if op in ("==", "!=", ">", ">=", "<", "<="):
        return f"df[{col}] {op} {_lit(f.value)}"
    if op == "in":
        return f"df[{col}].isin({_lit(f.value)})"
    if op == "not_in":
        return f"~df[{col}].isin({_lit(f.value)})"
    if op == "contains":
        return f"df[{col}].str.contains({_lit(str(f.value))}, case=False, na=False)"
    if op == "between":
        bounds = list(f.value) if isinstance(f.value, (list, tuple)) else [f.value]
        first = _lit(bounds[0]) if bounds else "None"
        second = _lit(bounds[1]) if len(bounds) > 1 else "None"
        return f"df[{col}].between({first}, {second})"
    if op == "is_null":
        return f"df[{col}].isna()"
    if op == "is_not_null":
        return f"df[{col}].notna()"
    return f"df[{col}]  # opérateur {op}"


def _metrics(plan: AnalysisPlan) -> list[tuple[str, str]]:
    """(alias, expression scalaire) — usage : résultats à une ligne (KPI)."""
    return [
        (
            metric_alias(m),
            f"df[{_col(m.column)}].{PANDAS_FUNCS.get(m.function, m.function)}()",
        )
        for m in plan.metrics
    ]


def _agg_metrics(plan: AnalysisPlan) -> list[tuple[str, str]]:
    """(alias, expression tuple (colonne, fonction)) — usage : `.agg(...)`."""
    return [
        (
            metric_alias(m),
            f"({_col(m.column)}, {json.dumps(PANDAS_FUNCS.get(m.function, m.function))})",
        )
        for m in plan.metrics
    ]


def _sort_lines(target: str, plan: AnalysisPlan) -> list[str]:
    if not plan.order_by:
        return []
    by = ", ".join(_col(o.column) for o in plan.order_by)
    ascending = ", ".join(
        "False" if o.direction == "desc" else "True" for o in plan.order_by
    )
    return [f"{target} = {target}.sort_values([{by}], ascending=[{ascending}])"]


def _numeric_columns(meta: DatasetMeta | None) -> list[str]:
    if meta is None:
        return []
    return [c.name for c in meta.columns if c.dtype in ("number", "integer")]


def plan_to_pandas(plan: AnalysisPlan, meta: DatasetMeta | None = None) -> str:
    """Rend le plan en code Pandas équivalent, dans l'ordre d'exécution.

    Étapes identiques à ``execute.py`` : filtres, opération, tri, limite.
    """
    lines: list[str] = [f"# {plan.operation} — équivalent Pandas du plan"]

    for condition in plan.filters:
        lines.append(f"df = df[{_condition(condition)}]")

    operation = plan.operation

    if operation == "describe":
        columns = plan.columns or _numeric_columns(meta)
        selector = f"[[{', '.join(_col(c) for c in columns)}]]" if columns else ""
        lines.append(f'result = df{selector}.describe(include="all")')

    elif operation == "filter":
        lines.append("result = df")
        lines.extend(_sort_lines("result", plan))
        lines.append(f"result = result.head({plan.limit})")

    elif operation == "kpi":
        lines.append(f"result = pd.DataFrame([{_dict_of(_metrics(plan))}])")

    elif operation == "group_aggregate":
        if plan.group_by:
            keys = (
                _col(plan.group_by[0])
                if len(plan.group_by) == 1
                else "[" + ", ".join(_col(c) for c in plan.group_by) + "]"
            )
            lines.extend(
                [
                    "result = (",
                    f"    df.groupby({keys}, dropna=False, observed=True)",
                    f"      {_agg_call(_agg_metrics(plan))}",
                    "      .reset_index()",
                    ")",
                ]
            )
            lines.extend(_sort_lines("result", plan))
            lines.append(f"result = result.head({plan.limit})")
        else:
            lines.append(f"result = pd.DataFrame([{_dict_of(_metrics(plan))}])")

    elif operation == "corr":
        columns = plan.columns or _numeric_columns(meta)
        selector = f"[[{', '.join(_col(c) for c in columns)}]]" if columns else ""
        lines.append(f'result = df{selector}.corr(method="pearson")')

    elif operation == "trend":
        date_column = plan.date_column or "date"
        freq = PERIOD_FREQ.get(plan.grain or "month", "M")
        lines.extend(
            [
                f'period = pd.to_datetime(df[{_col(date_column)}], errors="coerce")'
                f'.dt.to_period({json.dumps(freq)})',
                "df = df.assign(_period=period)",
                'df = df[df["_period"].notna()]',
                "result = (",
                '    df.groupby("_period", dropna=True, observed=True)',
                f"      {_agg_call(_agg_metrics(plan))}",
                "      .reset_index()",
                ")",
                'result["period"] = result["_period"].astype(str)',
                'result = result.drop(columns=["_period"]).sort_values("period")',
            ]
        )
        for alias, _ in _metrics(plan):
            growth = json.dumps(f"{alias}_growth_pct")
            lines.append(
                f"result[{growth}] = ("
                f"result[{json.dumps(alias)}].pct_change() * 100).round(2)"
            )
        lines.append(f"result = result.head({plan.limit})")

    else:
        lines.append(f"# opération inconnue : {operation}")

    return "\n".join(lines)


# --------------------------------------------------------------------------
# Type de visualisation conseillé
# --------------------------------------------------------------------------

def _is_datetime_column(name: str, meta: DatasetMeta | None) -> bool:
    if meta is None:
        return False
    return any(c.name == name and c.dtype == "datetime" for c in meta.columns)


def suggest_chart_type(
    plan: AnalysisPlan, meta: DatasetMeta | None = None
) -> WidgetType:
    """Type de widget le plus adapté au résultat produit par ce plan."""
    operation = plan.operation
    if operation == "kpi":
        return "kpi"
    if operation == "trend":
        return "line"
    if operation == "corr":
        return "heatmap"
    if operation in ("describe", "filter"):
        return "table"
    # group_aggregate
    if not plan.group_by:
        return "kpi" if plan.metrics else "table"
    if plan.grain:
        return "line"
    if len(plan.group_by) == 1 and _is_datetime_column(plan.group_by[0], meta):
        return "line"
    return "bar"
