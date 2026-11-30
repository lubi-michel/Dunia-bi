"""Exécution déterministe des plans analytiques avec Pandas/NumPy.

Chaque opération du catalogue a une implémentation dédiée. Les gardes
(groupes max, lignes max) protègent l'application des calculs démesurés.
"""

from __future__ import annotations

import time
from datetime import datetime, timezone

import pandas as pd

from ..config import MAX_GROUPS, MAX_RESULT_ROWS
from ..contracts import (
    AnalysisPlan,
    AnalysisResult,
    DatasetMeta,
    FilterCondition,
    ResultMeta,
)
from ..data_service import storage
from .validate import metric_alias

# Codes de fréquence attendus par Series.dt.to_period (Period, pas offset)
_PERIOD_FREQ = {"day": "D", "week": "W", "month": "M", "quarter": "Q", "year": "Y"}

# Noms de fonctions attendus par Pandas (notre catalogue reste métier)
_PANDAS_FUNCS = {"avg": "mean", "count_distinct": "nunique"}


class ExecutionError(RuntimeError):
    pass


# ---------------------------------------------------------------------------
# Filtres
# ---------------------------------------------------------------------------

def apply_filters(df: pd.DataFrame, filters: list[FilterCondition]) -> pd.DataFrame:
    out = df
    for f in filters:
        s = out[f.column]
        op, value = f.operator, f.value
        # Colonnes datetime : les bornes ISO fournies par le LLM sont converties
        if pd.api.types.is_datetime64_any_dtype(s):
            try:
                if isinstance(value, str):
                    value = pd.to_datetime(value)
                elif isinstance(value, list):
                    value = [pd.to_datetime(v) for v in value]
            except (ValueError, TypeError):
                pass
        if op == "==":
            out = out[s == value]
        elif op == "!=":
            out = out[s != value]
        elif op == ">":
            out = out[s > value]
        elif op == ">=":
            out = out[s >= value]
        elif op == "<":
            out = out[s < value]
        elif op == "<=":
            out = out[s <= value]
        elif op == "in":
            out = out[s.isin(value)]
        elif op == "not_in":
            out = out[~s.isin(value)]
        elif op == "contains":
            out = out[s.astype(str).str.contains(str(value), case=False, na=False)]
        elif op == "between":
            out = out[s >= value[0]]
            out = out[out[f.column] <= value[1]]
        elif op == "is_null":
            out = out[s.isna()]
        elif op == "is_not_null":
            out = out[s.notna()]
        else:  # la validation doit bloquer avant
            raise ExecutionError(f"Opérateur non supporté : {op}")
    return out


def _sort(df: pd.DataFrame, plan: AnalysisPlan) -> pd.DataFrame:
    if not plan.order_by:
        return df
    by = [o.column for o in plan.order_by]
    ascending = [o.direction != "desc" for o in plan.order_by]
    existing = [b for b in by if b in df.columns]
    if not existing:
        return df
    return df.sort_values(by=existing, ascending=ascending, kind="mergesort")


def _aggregate(df: pd.DataFrame, group_by: list[str], metrics) -> pd.DataFrame:
    grouped = df.groupby(group_by, dropna=False, observed=True) if group_by else df
    if group_by:
        sizes = grouped.size()
        if len(sizes) > MAX_GROUPS:
            raise ExecutionError(
                f"Le groupement produirait {len(sizes)} lignes (max {MAX_GROUPS}). "
                "Ajoutez des filtres ou changez de dimension."
            )
        agg_map = {}
        for m in metrics:
            alias = metric_alias(m)
            agg_map[alias] = (m.column, _PANDAS_FUNCS.get(m.function, m.function))
        result = grouped.agg(**agg_map).reset_index()
    else:
        row = {}
        for m in metrics:
            alias = metric_alias(m)
            row[alias] = _scalar_agg(df[m.column], m.function)
        result = pd.DataFrame([row])
    return result


def _scalar_agg(s: pd.Series, function: str):
    if function == "sum":
        return s.sum()
    if function == "avg":
        return s.mean()
    if function == "min":
        return s.min()
    if function == "max":
        return s.max()
    if function == "count":
        return int(s.count())
    if function == "count_distinct":
        return int(s.nunique(dropna=True))
    if function == "median":
        return s.median()
    if function == "std":
        return s.std()
    raise ExecutionError(f"Fonction non supportée : {function}")


# ---------------------------------------------------------------------------
# Opérations
# ---------------------------------------------------------------------------

def _op_describe(df: pd.DataFrame, plan: AnalysisPlan) -> pd.DataFrame:
    columns = plan.columns or [str(c) for c in df.columns]
    rows = []
    for name in columns:
        s = df[name]
        dtype = storage.logical_dtype(s)
        row = {
            "column": name,
            "dtype": dtype,
            "count": int(s.count()),
            "missing": int(s.isna().sum()),
            "unique": int(s.nunique(dropna=True)),
            "mean": None,
            "std": None,
            "min": None,
            "p25": None,
            "median": None,
            "p75": None,
            "max": None,
        }
        if dtype in ("number", "integer"):
            desc = s.describe()
            for key, target in (
                ("mean", "mean"), ("std", "std"), ("min", "min"),
                ("25%", "p25"), ("50%", "median"), ("75%", "p75"), ("max", "max"),
            ):
                value = desc.get(key)
                row[target] = float(value) if pd.notna(value) else None
        rows.append(row)
    return pd.DataFrame(rows)


def _op_filter(df: pd.DataFrame, plan: AnalysisPlan) -> pd.DataFrame:
    out = apply_filters(df, plan.filters)
    out = _sort(out, plan)
    return out.head(plan.limit)


def _op_group_aggregate(df: pd.DataFrame, plan: AnalysisPlan) -> pd.DataFrame:
    out = apply_filters(df, plan.filters)
    result = _aggregate(out, plan.group_by, plan.metrics)
    result = _sort(result, plan)
    return result.head(plan.limit)


def _op_kpi(df: pd.DataFrame, plan: AnalysisPlan) -> pd.DataFrame:
    out = apply_filters(df, plan.filters)
    return _aggregate(out, [], plan.metrics)


def _op_corr(df: pd.DataFrame, plan: AnalysisPlan) -> pd.DataFrame:
    numeric = [c for c in df.columns if storage.logical_dtype(df[c]) in ("number", "integer")]
    columns = plan.columns or numeric
    out = df[columns].apply(pd.to_numeric, errors="coerce")
    corr = out.corr(method="pearson")
    corr = corr.reset_index().rename(columns={corr.index.name or "index": "column"})
    if "column" not in corr.columns:
        corr = corr.rename(columns={corr.columns[0]: "column"})
    return corr.head(plan.limit)


def _op_trend(df: pd.DataFrame, plan: AnalysisPlan) -> pd.DataFrame:
    out = apply_filters(df, plan.filters)
    dates = pd.to_datetime(out[plan.date_column], errors="coerce")
    out = out.assign(_period=dates.dt.to_period(_PERIOD_FREQ[plan.grain]))
    out = out[out["_period"].notna()]
    grouped = out.groupby("_period", dropna=True, observed=True)
    if len(grouped) > MAX_GROUPS:
        raise ExecutionError(f"Trop de périodes ({len(grouped)} > {MAX_GROUPS}) : réduisez la granularité.")
    agg_map = {metric_alias(m): (m.column, _PANDAS_FUNCS.get(m.function, m.function)) for m in plan.metrics}
    result = grouped.agg(**agg_map).reset_index()
    result["period"] = result["_period"].astype(str)
    result = result.drop(columns=["_period"]).sort_values("period")
    # Croissance par rapport à la période précédente
    for m in plan.metrics:
        alias = metric_alias(m)
        growth = f"{alias}_growth_pct"
        result[growth] = result[alias].pct_change() * 100
        result[growth] = result[growth].round(2)
    result = result.reset_index(drop=True)
    return result.head(plan.limit)


_OPERATORS = {
    "describe": _op_describe,
    "filter": _op_filter,
    "group_aggregate": _op_group_aggregate,
    "kpi": _op_kpi,
    "corr": _op_corr,
    "trend": _op_trend,
}


def execute_plan(plan: AnalysisPlan, df: pd.DataFrame, meta: DatasetMeta) -> AnalysisResult:
    """Exécute un plan déjà validé et renvoie un résultat JSON-sûr."""
    handler = _OPERATORS.get(plan.operation)
    if handler is None:
        raise ExecutionError(f"Opération inconnue : {plan.operation}")
    start = time.perf_counter()
    result_df = handler(df, plan)
    duration_ms = int((time.perf_counter() - start) * 1000)

    truncated = len(result_df) >= plan.limit and plan.operation not in ("kpi", "corr")
    result_df = result_df.head(MAX_RESULT_ROWS)
    column_types = {str(c): storage.logical_dtype(result_df[c]) for c in result_df.columns}
    rows = storage.dataframe_to_json_rows(result_df)
    return AnalysisResult(
        columns=[str(c) for c in result_df.columns],
        column_types=column_types,
        rows=rows,
        meta=ResultMeta(
            dataset_id=meta.dataset_id,
            dataset_version=meta.dataset_version,
            plan=plan,
            executed_at=datetime.now(timezone.utc).isoformat(),
            duration_ms=duration_ms,
            row_count=len(rows),
            truncated=truncated,
        ),
    )
